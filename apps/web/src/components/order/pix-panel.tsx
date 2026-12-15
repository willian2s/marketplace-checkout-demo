"use client";

import QRCode from "qrcode";
import { useEffect, useState } from "react";
import { formatDateTime } from "@/lib/format";
import { Alert, Button, Card, displayClass } from "../ui";

/**
 * QR Code e copia e cola do Pix. Na demonstração, um botão faz o papel do
 * banco do comprador (no gateway falso e no sandbox do Asaas); a confirmação
 * do pedido vem só pelo webhook.
 */
export function PixPanel({
  qrCode,
  expiresAt,
  gateway,
  onSimulatePayment,
  paying,
}: {
  qrCode: string;
  expiresAt: string;
  gateway: string;
  onSimulatePayment: () => void;
  paying: boolean;
}) {
  const [image, setImage] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let cancelled = false;
    QRCode.toDataURL(qrCode, { margin: 1, width: 224 })
      .then((url) => {
        if (!cancelled) setImage(url);
      })
      .catch(() => {
        if (!cancelled) setImage(null);
      });
    return () => {
      cancelled = true;
    };
  }, [qrCode]);

  async function copy(): Promise<void> {
    try {
      await navigator.clipboard.writeText(qrCode);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  return (
    <Card className="flex flex-col gap-4">
      <h2 className={`${displayClass} text-2xl font-semibold`}>
        Pague com Pix
      </h2>
      <div className="flex flex-col items-center gap-4 sm:flex-row sm:items-start">
        {image ? (
          // QR gerado no navegador a partir do código copia e cola.
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={image}
            width={224}
            height={224}
            alt="QR Code do Pix de demonstração"
            className="rounded-2xl border border-(--border) bg-white p-3"
          />
        ) : null}
        <div className="flex w-full min-w-0 flex-1 flex-col gap-3">
          <label htmlFor="pix-code" className="text-sm font-medium">
            Pix copia e cola
          </label>
          <textarea
            id="pix-code"
            readOnly
            rows={3}
            value={qrCode}
            className="w-full resize-none rounded-xl border border-(--border) bg-(--surface-muted) p-3 font-mono text-xs break-all"
          />
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" onClick={copy}>
              {copied ? "Código copiado" : "Copiar código"}
            </Button>
            <Button onClick={onSimulatePayment} disabled={paying}>
              {paying ? "Pagando…" : "Simular pagamento"}
            </Button>
          </div>
          <p className="text-xs text-(--text-muted)">
            Válido até {formatDateTime(expiresAt)}. A página atualiza sozinha
            quando o pagamento é confirmado.
          </p>
        </div>
      </div>
      <Alert>
        {gateway === "asaas" ? (
          <>
            Pix do sandbox do Asaas: nenhum valor é cobrado. &quot;Simular
            pagamento&quot; confirma o Pix no sandbox, e o pedido muda quando o
            webhook do Asaas chega.
          </>
        ) : (
          <>
            Na demonstração, &quot;Simular pagamento&quot; faz o papel do banco
            do comprador. A confirmação chega por webhook, como num provedor
            real.
          </>
        )}
      </Alert>
    </Card>
  );
}
