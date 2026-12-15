import type { ReactNode } from "react";

/**
 * Ilustração de cada produto do seed, em SVG, nas cores da loja. Decorativa:
 * o nome do produto está sempre ao lado.
 */
const PAPER = "#fffaf2";

function Art({ children }: { children: ReactNode }) {
  return (
    <svg
      viewBox="0 0 240 180"
      aria-hidden="true"
      className="h-full w-full"
      fill="none"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <ellipse
        cx="120"
        cy="158"
        rx="70"
        ry="8"
        fill="currentColor"
        opacity="0.12"
      />
      {children}
    </svg>
  );
}

const ART: Record<string, (color: string) => ReactNode> = {
  "prod-camiseta": (c) => (
    <Art>
      <path
        d="M92 34 70 44 52 74l20 10 8-12v76h80V72l8 12 20-10-18-30-22-10c-4 10-14 16-28 16S96 44 92 34Z"
        fill={PAPER}
        stroke={c}
        strokeWidth="4"
      />
      <path
        d="M120 90c-8 0-14 7-14 15 8 0 14-6 14-15Zm0 0c8 0 14 7 14 15-8 0-14-6-14-15Z"
        fill={c}
      />
      <path d="M120 90v26" stroke={c} strokeWidth="3" />
    </Art>
  ),
  "prod-ecobag": (c) => (
    <Art>
      <path
        d="M96 62c0-22 10-34 24-34s24 12 24 34"
        stroke={c}
        strokeWidth="5"
      />
      <path d="M66 60h108l-8 92H74Z" fill={c} />
      <circle cx="120" cy="106" r="22" fill={PAPER} />
      <path d="M108 110c6-12 18-12 24-4-8 2-14 8-24 4Z" fill={c} />
    </Art>
  ),
  "prod-caneca": (c) => (
    <Art>
      <path d="M152 76h10a18 18 0 0 1 0 36h-10" stroke={c} strokeWidth="7" />
      <path
        d="M72 54h82v84a12 12 0 0 1-12 12H84a12 12 0 0 1-12-12Z"
        fill={PAPER}
        stroke={c}
        strokeWidth="4"
      />
      <path d="M72 84h82v18H72Z" fill={c} />
      <path
        d="M98 40c-4-6 4-10 0-16M114 40c-4-6 4-10 0-16M130 40c-4-6 4-10 0-16"
        stroke={c}
        strokeWidth="3"
        opacity="0.6"
      />
    </Art>
  ),
  "prod-luminaria": (c) => (
    <Art>
      <ellipse cx="96" cy="148" rx="30" ry="7" fill={c} />
      <path d="M96 146 118 92l36-34" stroke={c} strokeWidth="6" />
      <circle cx="118" cy="92" r="6" fill={PAPER} stroke={c} strokeWidth="4" />
      <path d="m140 40 36 8-12 40-38-14Z" fill={c} />
      <path
        d="m152 86 14 30M134 82l-2 32"
        stroke={c}
        strokeWidth="3"
        opacity="0.35"
      />
    </Art>
  ),
  "prod-livro": (c) => (
    <Art>
      <rect
        x="62"
        y="118"
        width="116"
        height="26"
        rx="4"
        fill={PAPER}
        stroke={c}
        strokeWidth="4"
      />
      <path
        d="M70 126h100M70 134h100"
        stroke={c}
        strokeWidth="2"
        opacity="0.4"
      />
      <rect x="72" y="88" width="100" height="30" rx="4" fill={c} />
      <path d="M86 98h40" stroke={PAPER} strokeWidth="3" />
      <rect
        x="80"
        y="40"
        width="80"
        height="48"
        rx="4"
        fill={PAPER}
        stroke={c}
        strokeWidth="4"
      />
      <path d="M92 54h56M92 64h40" stroke={c} strokeWidth="3" />
    </Art>
  ),
  "prod-marcador": (c) => (
    <Art>
      <path d="M70 36h30v104l-15-12-15 12Z" fill={c} />
      <path
        d="M106 30h30v112l-15-12-15 12Z"
        fill={PAPER}
        stroke={c}
        strokeWidth="4"
      />
      <path d="M142 40h30v100l-15-12-15 12Z" fill={c} opacity="0.75" />
      <circle cx="121" cy="48" r="5" stroke={c} strokeWidth="3" />
      <path d="M121 53c-6 14-2 24 6 30" stroke={c} strokeWidth="2.5" />
    </Art>
  ),
};

function DefaultArt(c: string) {
  return (
    <Art>
      <rect
        x="76"
        y="52"
        width="88"
        height="88"
        rx="12"
        fill={PAPER}
        stroke={c}
        strokeWidth="4"
      />
      <path d="M76 82h88M120 52v30" stroke={c} strokeWidth="4" />
    </Art>
  );
}

/** Ilustração do produto sobre o fundo suave da loja. */
export function ProductArt({
  productId,
  color,
  soft,
  className = "",
}: {
  productId: string;
  color: string;
  soft: string;
  className?: string;
}) {
  const draw = ART[productId] ?? DefaultArt;
  return (
    <div
      className={`flex items-center justify-center overflow-hidden ${className}`}
      style={{ background: soft, color }}
    >
      {draw(color)}
    </div>
  );
}
