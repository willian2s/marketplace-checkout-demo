"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useRef, useState } from "react";
import {
  ASAAS_SANDBOX_TEST_CARDS,
  FAKE_TEST_CARDS,
} from "@checkout-demo/shared";
import type { FormEvent } from "react";
import { api, ApiError, newIdempotencyKey } from "@/lib/api";
import type { PaymentMethod, ShippingService } from "@/lib/api";
import {
  CardValidationError,
  encryptingCardTokenizer,
  fakeCardTokenizer,
} from "@/lib/card-tokenizer";
import type { CardData } from "@/lib/card-tokenizer";
import { cart, useCart } from "@/lib/cart-store";
import { formatMoney, SHIPPING_LABELS } from "@/lib/format";
import { orderHistory } from "@/lib/order-history";
import { useCatalog } from "@/lib/use-catalog";
import { useQuote } from "@/lib/use-quote";
import {
  DEMO_ADDRESSES,
  formatZipCode,
  normalizeZipCode,
  SUGGESTED_ZIP_CODE,
} from "@/lib/zip-codes";
import { sellerLook } from "@/lib/catalog-look";
import { ArrowRightIcon, CartIcon, ShieldIcon } from "../icons";
import { ProductArt } from "../product-art";
import {
  Alert,
  Button,
  buttonClass,
  Card,
  displayClass,
  Field,
  inputClass,
} from "../ui";
import { useCheckoutConfig } from "@/lib/use-checkout-config";
import { CardFields } from "./card-fields";
import type { CardErrors } from "./card-fields";
import { OrderSummary } from "./order-summary";

const SUGGESTED_EMAIL = "comprador@example.com";
const EMPTY_CARD: CardData = { number: "", holder: "", expiry: "", cvv: "" };

/**
 * Checkout em uma página: e-mail, CEP e endereço, frete por vendedor, cupom,
 * resumo com a divisão por vendedor e pagamento com cartão ou Pix.
 */
export function Checkout() {
  const router = useRouter();
  const items = useCart();
  const { sellers } = useCatalog();
  const config = useCheckoutConfig();
  /** Asaas: sem captura adiada, cartão cifrado com a chave da API. */
  const asaasKey = config?.cardEncryptionKey ?? null;
  const tokenizer = useMemo(
    () => (asaasKey ? encryptingCardTokenizer(asaasKey) : fakeCardTokenizer),
    [asaasKey],
  );

  const [email, setEmail] = useState("");
  const [zipInput, setZipInput] = useState("");
  const [number, setNumber] = useState("");
  const [services, setServices] = useState<Record<string, ShippingService>>({});
  const [couponInput, setCouponInput] = useState("");
  const [couponCode, setCouponCode] = useState<string | null>(null);
  const [method, setMethod] = useState<PaymentMethod>("credit_card");
  const [card, setCard] = useState<CardData>(EMPTY_CARD);
  const [cardErrors, setCardErrors] = useState<CardErrors>({});
  const [emailError, setEmailError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  /**
   * Mesma chave enquanto o comprador tenta de novo depois de uma falha de
   * rede: se o primeiro envio chegou, a API devolve o pedido já criado.
   */
  const idempotencyKey = useRef<string | null>(null);

  const zipCode = normalizeZipCode(zipInput);
  const address = zipCode ? DEMO_ADDRESSES[zipCode] : undefined;
  const { quote, loading, error, couponError } = useQuote({
    items,
    zipCode,
    services,
    couponCode,
  });

  const pixAvailable = quote ? quote.paymentMethods.includes("pix") : true;
  const effectiveMethod: PaymentMethod = pixAvailable ? method : "credit_card";
  const products = useMemo(
    () =>
      new Map(
        (sellers ?? []).flatMap((seller) =>
          seller.products.map((product) => [
            product.id,
            { ...product, sellerId: seller.id, sellerName: seller.name },
          ]),
        ),
      ),
    [sellers],
  );

  if (items.length === 0) {
    return (
      <div className="mx-auto flex max-w-md flex-col items-center gap-4 py-12 text-center">
        <span className="flex size-16 items-center justify-center rounded-full bg-(--accent-soft) text-(--accent)">
          <CartIcon className="size-8" />
        </span>
        <h1 className={`${displayClass} text-3xl font-semibold`}>
          Carrinho vazio
        </h1>
        <p className="text-(--text-muted)">
          Escolha produtos de uma ou mais lojas para continuar.
        </p>
        <Link href="/" className={buttonClass("primary")}>
          Ver produtos
          <ArrowRightIcon className="size-4" />
        </Link>
      </div>
    );
  }

  async function submit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setSubmitError(null);
    setEmailError(null);
    setCardErrors({});

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setEmailError("Informe um e-mail válido (pode ser o de exemplo)");
      document.getElementById("email")?.focus();
      return;
    }
    if (!quote || !zipCode) {
      setSubmitError("Informe um CEP atendido para calcular o frete.");
      return;
    }

    let cardToken: string | undefined;
    if (effectiveMethod === "credit_card") {
      try {
        cardToken = (await tokenizer.tokenize(card)).token;
      } catch (err) {
        if (err instanceof CardValidationError) {
          setCardErrors({ [err.field]: err.message });
          document.getElementById(`card-${err.field}`)?.focus();
          return;
        }
        throw err;
      }
    }

    setSubmitting(true);
    idempotencyKey.current ??= newIdempotencyKey("checkout");
    try {
      const order = await api.createOrder(
        {
          items,
          shipping: { zipCode, services, quoteId: quote.quote.id },
          ...(quote.coupon ? { couponCode: quote.coupon.code } : {}),
          paymentMethod: effectiveMethod,
          ...(cardToken ? { cardToken } : {}),
          buyerEmail: email.trim(),
        },
        idempotencyKey.current,
      );
      idempotencyKey.current = null;
      if (order.status === "payment_failed") {
        setSubmitError(
          "O pagamento foi recusado pelo emissor do cartão. Tente outro cartão de teste.",
        );
        setSubmitting(false);
        return;
      }
      cart.clear();
      orderHistory.add(order.id);
      router.push(`/pedidos/${order.id}`);
    } catch (err) {
      const apiError = err instanceof ApiError ? err : null;
      // Erro de rede: mantém a chave para a nova tentativa não duplicar.
      if (apiError?.code !== "network") idempotencyKey.current = null;
      setSubmitError(
        apiError?.message ?? "Não foi possível concluir o pedido.",
      );
      setSubmitting(false);
    }
  }

  return (
    <form
      onSubmit={submit}
      noValidate
      className="grid gap-8 lg:grid-cols-[1fr_24rem]"
      aria-labelledby="checkout-title"
    >
      <div className="flex flex-col gap-6">
        <div className="flex flex-col gap-1">
          <h1
            id="checkout-title"
            className={`${displayClass} text-3xl font-semibold sm:text-4xl`}
          >
            Checkout
          </h1>
          <p className="text-sm text-(--text-muted)">
            Um pagamento só, dividido entre as lojas do carrinho.
          </p>
        </div>

        <Card className="flex flex-col gap-3">
          <StepTitle step={1}>Itens</StepTitle>
          <ul className="flex flex-col gap-3">
            {items.map((item) => {
              const product = products.get(item.productId);
              return (
                <li
                  key={item.productId}
                  className="flex flex-wrap items-center gap-3 border-b border-(--border) pb-3 last:border-b-0 last:pb-0"
                >
                  {product ? (
                    <ProductArt
                      productId={product.id}
                      color={sellerLook(product.sellerId).color}
                      soft={sellerLook(product.sellerId).soft}
                      className="size-16 shrink-0 rounded-xl"
                    />
                  ) : null}
                  <span className="min-w-0 flex-1">
                    <span className="font-medium">
                      {product?.name ?? item.productId}
                    </span>
                    {product ? (
                      <span className="block text-sm text-(--text-muted)">
                        {product.sellerName} · {formatMoney(product.priceCents)}
                      </span>
                    ) : null}
                  </span>
                  <span className="flex items-center gap-2">
                    <label
                      htmlFor={`qty-${item.productId}`}
                      className="sr-only text-sm text-(--text-muted) sm:not-sr-only"
                    >
                      Qtd.
                    </label>
                    <select
                      id={`qty-${item.productId}`}
                      className={`${inputClass} w-20`}
                      value={item.quantity}
                      onChange={(event) =>
                        cart.setQuantity(
                          item.productId,
                          Number(event.target.value),
                        )
                      }
                    >
                      {Array.from({ length: 11 }, (_, quantity) => (
                        <option key={quantity} value={quantity}>
                          {quantity === 0 ? "Remover" : quantity}
                        </option>
                      ))}
                    </select>
                  </span>
                </li>
              );
            })}
          </ul>
        </Card>

        <Card className="flex flex-col gap-4">
          <StepTitle step={2}>Contato e entrega</StepTitle>
          <p className="text-sm text-(--text-muted)">
            Use os dados de exemplo: nada aqui é guardado como dado pessoal.
          </p>
          <Field
            id="email"
            label="E-mail"
            hint={`Exemplo: ${SUGGESTED_EMAIL}`}
            error={emailError}
          >
            <div className="flex gap-2">
              <input
                id="email"
                type="email"
                className={inputClass}
                autoComplete="off"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                aria-invalid={emailError ? true : undefined}
                aria-describedby={emailError ? "email-error" : "email-hint"}
              />
              <Button
                variant="secondary"
                onClick={() => setEmail(SUGGESTED_EMAIL)}
              >
                Usar exemplo
              </Button>
            </div>
          </Field>
          <Field
            id="zip"
            label="CEP"
            hint={`CEPs de exemplo: ${Object.keys(DEMO_ADDRESSES).map(formatZipCode).join(", ")}`}
            error={error}
          >
            <div className="flex gap-2">
              <input
                id="zip"
                className={inputClass}
                inputMode="numeric"
                autoComplete="off"
                value={zipInput}
                onChange={(event) => setZipInput(event.target.value)}
                aria-invalid={error ? true : undefined}
                aria-describedby={error ? "zip-error" : "zip-hint"}
              />
              <Button
                variant="secondary"
                onClick={() => setZipInput(SUGGESTED_ZIP_CODE)}
              >
                Usar exemplo
              </Button>
            </div>
          </Field>
          {zipCode ? (
            address ? (
              <div className="grid gap-4 sm:grid-cols-[1fr_8rem]">
                <p className="text-sm">
                  {address.street}, {address.district}
                  <br />
                  {address.city} – {address.state}
                </p>
                <Field id="address-number" label="Número">
                  <input
                    id="address-number"
                    className={inputClass}
                    autoComplete="off"
                    value={number}
                    onChange={(event) => setNumber(event.target.value)}
                  />
                </Field>
              </div>
            ) : (
              <p className="text-sm text-(--text-muted)">
                CEP fora da tabela de exemplo: o frete é calculado pela faixa de
                CEP, sem preencher o endereço.
              </p>
            )
          ) : null}
        </Card>

        {quote ? (
          <Card className="flex flex-col gap-4">
            <StepTitle step={3}>Frete por vendedor</StepTitle>
            <p className="text-sm text-(--text-muted)">
              Cada loja envia o próprio pacote.
            </p>
            {quote.packages.map((pkg) => (
              <fieldset key={pkg.sellerId} className="flex flex-col gap-2">
                <legend className="mb-2 flex items-center gap-2 font-semibold">
                  <span
                    aria-hidden="true"
                    className="size-2.5 rounded-full"
                    style={{ background: sellerLook(pkg.sellerId).color }}
                  />
                  {pkg.sellerName}
                </legend>
                {pkg.shippingOptions.map((option) => {
                  const id = `ship-${pkg.sellerId}-${option.service}`;
                  return (
                    <label
                      key={option.service}
                      htmlFor={id}
                      className="flex min-h-14 items-center gap-3 rounded-xl border border-(--border-strong) px-4 py-2 transition-colors hover:bg-(--surface-muted) has-checked:border-(--accent) has-checked:bg-(--accent-soft)"
                    >
                      <input
                        id={id}
                        type="radio"
                        name={`shipping-${pkg.sellerId}`}
                        checked={
                          (services[pkg.sellerId] ?? pkg.shippingService) ===
                          option.service
                        }
                        onChange={() =>
                          setServices((previous) => ({
                            ...previous,
                            [pkg.sellerId]: option.service,
                          }))
                        }
                      />
                      <span className="flex-1">
                        {SHIPPING_LABELS[option.service] ?? option.service}
                        <span className="block text-xs text-(--text-muted)">
                          até {option.deliveryDays} dias úteis
                        </span>
                      </span>
                      <span className="font-semibold tabular-nums">
                        {option.free
                          ? "Grátis"
                          : formatMoney(option.priceCents)}
                      </span>
                    </label>
                  );
                })}
              </fieldset>
            ))}
          </Card>
        ) : null}

        {quote ? (
          <Card className="flex flex-col gap-3">
            <StepTitle step={4}>Cupom</StepTitle>
            <p className="text-sm text-(--text-muted)">
              Experimente BEMVINDO10 (plataforma), AURORA15 (só Ateliê Aurora)
              ou FRETEIPE (frete grátis na Casa Ipê).
            </p>
            <Field id="coupon" label="Código do cupom" error={couponError}>
              <div className="flex gap-2">
                <input
                  id="coupon"
                  className={`${inputClass} uppercase`}
                  autoComplete="off"
                  value={couponInput}
                  onChange={(event) => setCouponInput(event.target.value)}
                  aria-invalid={couponError ? true : undefined}
                  aria-describedby={couponError ? "coupon-error" : undefined}
                />
                <Button
                  variant="secondary"
                  onClick={() =>
                    setCouponCode(
                      couponInput.trim() ? couponInput.trim() : null,
                    )
                  }
                >
                  Aplicar
                </Button>
              </div>
            </Field>
            {quote.coupon ? (
              <Alert tone="success">
                Cupom {quote.coupon.code} aplicado:{" "}
                {formatMoney(quote.discountCents)} de desconto (
                {quote.coupon.sponsor === "platform"
                  ? "bancado pela plataforma"
                  : "bancado pela loja"}
                ).
              </Alert>
            ) : null}
          </Card>
        ) : null}

        {quote ? (
          <Card className="flex flex-col gap-4">
            <fieldset className="flex flex-col gap-2">
              <legend className="mb-3">
                <StepTitle step={5} as="span">
                  Pagamento
                </StepTitle>
              </legend>
              {(["credit_card", "pix"] as const).map((option) => {
                const disabled = option === "pix" && !pixAvailable;
                return (
                  <label
                    key={option}
                    htmlFor={`pay-${option}`}
                    className={`flex min-h-14 items-center gap-3 rounded-xl border border-(--border-strong) px-4 py-2 font-medium transition-colors has-checked:border-(--accent) has-checked:bg-(--accent-soft) ${disabled ? "opacity-60" : "hover:bg-(--surface-muted)"}`}
                  >
                    <input
                      id={`pay-${option}`}
                      type="radio"
                      name="payment-method"
                      checked={effectiveMethod === option}
                      disabled={disabled}
                      onChange={() => setMethod(option)}
                      aria-describedby={
                        disabled ? "pix-unavailable" : undefined
                      }
                    />
                    {option === "credit_card" ? "Cartão de crédito" : "Pix"}
                  </label>
                );
              })}
              {!pixAvailable ? (
                <p id="pix-unavailable" className="text-sm text-(--text-muted)">
                  Pix indisponível:{" "}
                  {quote.packages
                    .filter((pkg) => !pkg.acceptsPix)
                    .map((pkg) => pkg.sellerName)
                    .join(", ")}{" "}
                  só aceita cartão.
                </p>
              ) : null}
            </fieldset>

            {effectiveMethod === "credit_card" ? (
              <>
                <CardFields
                  card={card}
                  errors={cardErrors}
                  onChange={setCard}
                  testCards={
                    asaasKey ? ASAAS_SANDBOX_TEST_CARDS : FAKE_TEST_CARDS
                  }
                />
                <p className="text-xs text-(--text-muted)">
                  {asaasKey
                    ? "No sandbox do Asaas, o valor é cobrado na hora; se um vendedor recusar, a parte dele é estornada."
                    : "O valor fica reservado no cartão e só é cobrado depois que cada vendedor aceita o pedido."}
                </p>
              </>
            ) : (
              <p className="text-sm text-(--text-muted)">
                Depois de confirmar, mostramos o QR Code e o código copia e
                cola.{" "}
                {asaasKey
                  ? "No sandbox do Asaas, um botão confirma o pagamento lá, e a confirmação chega pelo webhook."
                  : "Na demonstração, um botão simula o pagamento."}
              </p>
            )}
          </Card>
        ) : null}
      </div>

      <div className="flex flex-col gap-4 lg:sticky lg:top-16 lg:self-start">
        {quote ? (
          <OrderSummary quote={quote} />
        ) : (
          <Card>
            <p className="text-sm text-(--text-muted)" role="status">
              {loading
                ? "Calculando frete e total…"
                : "Informe o CEP para calcular o frete e o total."}
            </p>
          </Card>
        )}
        {submitError ? <Alert tone="danger">{submitError}</Alert> : null}
        <Button
          type="submit"
          disabled={!quote || loading || submitting}
          className="min-h-13 w-full text-base"
        >
          {submitting
            ? "Enviando…"
            : quote
              ? `${effectiveMethod === "pix" ? "Gerar Pix" : "Pagar"} ${formatMoney(quote.totalCents)}`
              : "Pagar"}
        </Button>
        <p className="flex items-start gap-2 text-xs text-(--text-muted)">
          <ShieldIcon className="mt-0.5 size-4 shrink-0 text-(--success)" />
          Pagamento de demonstração: nenhum valor é cobrado de verdade. Use só
          os cartões de teste.
        </p>
      </div>
    </form>
  );
}

/** Título de etapa do checkout, com o número em destaque. */
function StepTitle({
  step,
  children,
  as: Tag = "h2",
}: {
  step: number;
  children: string;
  as?: "h2" | "span";
}) {
  return (
    <Tag className="flex items-center gap-3 text-lg font-semibold">
      <span
        aria-hidden="true"
        className="flex size-7 shrink-0 items-center justify-center rounded-full bg-(--text) text-sm text-(--bg)"
      >
        {step}
      </span>
      {children}
    </Tag>
  );
}
