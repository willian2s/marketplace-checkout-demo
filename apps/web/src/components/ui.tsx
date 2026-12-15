import type { ButtonHTMLAttributes, ReactNode } from "react";

/** Peças de interface pequenas, com os tokens de `globals.css`. */

type ButtonVariant = "primary" | "secondary" | "danger";

const BUTTON_STYLES: Record<ButtonVariant, string> = {
  primary:
    "bg-(--accent) text-(--accent-text) hover:bg-(--accent-hover) border-transparent shadow-sm",
  secondary:
    "bg-(--surface) text-(--text) border-(--border-strong) hover:bg-(--surface-muted)",
  danger:
    "bg-(--surface) text-(--danger) border-(--danger) hover:bg-(--danger-bg)",
};

/** Classes do botão, também para um link com cara de botão. */
export function buttonClass(variant: ButtonVariant = "primary"): string {
  return `inline-flex min-h-11 items-center justify-center gap-2 whitespace-nowrap rounded-full border px-5 py-2 text-sm font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-60 ${BUTTON_STYLES[variant]}`;
}

export function Button({
  variant = "primary",
  className = "",
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: ButtonVariant }) {
  return (
    <button
      type="button"
      {...props}
      className={`${buttonClass(variant)} ${className}`}
    />
  );
}

export function Card({
  children,
  className = "",
  as: Tag = "section",
  ...props
}: {
  children: ReactNode;
  className?: string;
  as?: "section" | "article" | "div" | "aside";
} & Record<`aria-${string}`, string | undefined>) {
  return (
    <Tag
      {...props}
      className={`rounded-2xl border border-(--border) bg-(--surface) p-4 shadow-(--shadow) sm:p-6 ${className}`}
    >
      {children}
    </Tag>
  );
}

type AlertTone = "info" | "success" | "danger" | "warning";

const ALERT_STYLES: Record<AlertTone, string> = {
  info: "bg-(--surface-muted) text-(--text) border-(--border)",
  success: "bg-(--success-bg) text-(--success) border-(--success)",
  danger: "bg-(--danger-bg) text-(--danger) border-(--danger)",
  warning: "bg-(--warning-bg) text-(--warning) border-(--warning)",
};

/** Mensagem anunciada por leitores de tela (erros com `role="alert"`). */
export function Alert({
  tone = "info",
  children,
}: {
  tone?: AlertTone;
  children: ReactNode;
}) {
  return (
    <div
      role={tone === "danger" ? "alert" : "status"}
      className={`rounded-xl border px-4 py-3 text-sm ${ALERT_STYLES[tone]}`}
    >
      {children}
    </div>
  );
}

export function Badge({
  tone = "info",
  children,
}: {
  tone?: AlertTone;
  children: ReactNode;
}) {
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-medium ${ALERT_STYLES[tone]}`}
    >
      {children}
    </span>
  );
}

export const inputClass =
  "min-h-11 w-full rounded-xl border border-(--border-strong) bg-(--surface) px-3 py-2 text-base text-(--text) placeholder:text-(--text-muted) aria-invalid:border-(--danger)";

/** Título de seção no estilo da loja (serifado). */
export const displayClass = "font-display tracking-tight";

export function Field({
  id,
  label,
  hint,
  error,
  children,
}: {
  id: string;
  label: string;
  hint?: string;
  error?: string | null;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="text-sm font-medium">
        {label}
      </label>
      {children}
      {hint && !error ? (
        <p id={`${id}-hint`} className="text-xs text-(--text-muted)">
          {hint}
        </p>
      ) : null}
      {error ? (
        <p id={`${id}-error`} className="text-sm text-(--danger)">
          {error}
        </p>
      ) : null}
    </div>
  );
}

/** Linha "rótulo ... valor" dos resumos de valores. */
export function AmountRow({
  label,
  value,
  strong = false,
  muted = false,
}: {
  label: ReactNode;
  value: ReactNode;
  strong?: boolean;
  muted?: boolean;
}) {
  return (
    <div
      className={`flex items-baseline justify-between gap-4 ${strong ? "text-base font-semibold" : "text-sm"} ${muted ? "text-(--text-muted)" : ""}`}
    >
      <dt>{label}</dt>
      <dd className="tabular-nums">{value}</dd>
    </div>
  );
}
