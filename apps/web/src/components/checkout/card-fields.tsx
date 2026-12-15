"use client";

import type { CardData } from "@/lib/card-tokenizer";
import { Field, inputClass } from "../ui";

export type CardErrors = Partial<Record<keyof CardData, string>>;

/**
 * Campos do cartão. Ficam só no navegador: o envio do pedido leva o token do
 * tokenizador, nunca estes valores. Sem `name`, para não irem num form.
 */
export function CardFields({
  card,
  errors,
  onChange,
  testCards,
}: {
  card: CardData;
  errors: CardErrors;
  onChange: (card: CardData) => void;
  /** Cartões de teste do gateway dos pedidos novos. */
  testCards: readonly { number: string; label: string }[];
}) {
  const set = (field: keyof CardData) => (value: string) =>
    onChange({ ...card, [field]: value });

  return (
    <div className="flex flex-col gap-4">
      <div className="rounded-md bg-(--surface-muted) p-3 text-sm">
        <p className="font-medium">Cartões de teste (nenhum é real)</p>
        <ul className="mt-2 flex flex-col gap-1">
          {testCards.map((testCard) => (
            <li
              key={testCard.number}
              className="flex flex-wrap items-center gap-2"
            >
              <button
                type="button"
                className="min-h-11 rounded-md border border-(--border) bg-(--surface) px-2 font-mono text-xs hover:bg-(--surface) sm:min-h-8"
                onClick={() =>
                  onChange({
                    number: testCard.number.replace(/(\d{4})(?=\d)/g, "$1 "),
                    holder: card.holder || "Comprador Teste",
                    expiry: card.expiry || "12/30",
                    cvv: card.cvv || "123",
                  })
                }
                aria-label={`Usar cartão de teste: ${testCard.label}`}
              >
                {testCard.number.replace(/(\d{4})(?=\d)/g, "$1 ")}
              </button>
              <span>{testCard.label}</span>
            </li>
          ))}
        </ul>
      </div>

      <Field id="card-number" label="Número do cartão" error={errors.number}>
        <input
          id="card-number"
          className={inputClass}
          inputMode="numeric"
          autoComplete="off"
          value={card.number}
          onChange={(event) => set("number")(event.target.value)}
          aria-invalid={errors.number ? true : undefined}
          aria-describedby={errors.number ? "card-number-error" : undefined}
        />
      </Field>
      <Field
        id="card-holder"
        label="Nome impresso no cartão"
        error={errors.holder}
      >
        <input
          id="card-holder"
          className={inputClass}
          autoComplete="off"
          value={card.holder}
          onChange={(event) => set("holder")(event.target.value)}
          aria-invalid={errors.holder ? true : undefined}
          aria-describedby={errors.holder ? "card-holder-error" : undefined}
        />
      </Field>
      <div className="grid grid-cols-2 gap-4">
        <Field id="card-expiry" label="Validade (MM/AA)" error={errors.expiry}>
          <input
            id="card-expiry"
            className={inputClass}
            inputMode="numeric"
            autoComplete="off"
            placeholder="12/30"
            value={card.expiry}
            onChange={(event) => set("expiry")(event.target.value)}
            aria-invalid={errors.expiry ? true : undefined}
            aria-describedby={errors.expiry ? "card-expiry-error" : undefined}
          />
        </Field>
        <Field id="card-cvv" label="CVV" error={errors.cvv}>
          <input
            id="card-cvv"
            className={inputClass}
            inputMode="numeric"
            autoComplete="off"
            value={card.cvv}
            onChange={(event) => set("cvv")(event.target.value)}
            aria-invalid={errors.cvv ? true : undefined}
            aria-describedby={errors.cvv ? "card-cvv-error" : undefined}
          />
        </Field>
      </div>
    </div>
  );
}
