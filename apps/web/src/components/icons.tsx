import type { SVGProps } from "react";

/** Ícones de traço, decorativos (o texto ao lado diz o que são). */
function Icon({ children, ...props }: SVGProps<SVGSVGElement>) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      width="1em"
      height="1em"
      {...props}
    >
      {children}
    </svg>
  );
}

export const CartIcon = (props: SVGProps<SVGSVGElement>) => (
  <Icon {...props}>
    <path d="M3 4h2l2.2 10.2a1.5 1.5 0 0 0 1.5 1.2h8.6a1.5 1.5 0 0 0 1.5-1.1L21 8H6.2" />
    <circle cx="9.5" cy="19.5" r="1.3" />
    <circle cx="17" cy="19.5" r="1.3" />
  </Icon>
);

export const BagIcon = (props: SVGProps<SVGSVGElement>) => (
  <Icon {...props}>
    <path d="M5 8h14l-1 12a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1L5 8Z" />
    <path d="M9 8V6a3 3 0 0 1 6 0v2" />
  </Icon>
);

export const StoreIcon = (props: SVGProps<SVGSVGElement>) => (
  <Icon {...props}>
    <path d="M4 10v9a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-9" />
    <path d="M3 6.5 5 3h14l2 3.5a3 3 0 0 1-5.5 1.7 3 3 0 0 1-5 0A3 3 0 0 1 3 6.5Z" />
    <path d="M10 20v-5h4v5" />
  </Icon>
);

export const TruckIcon = (props: SVGProps<SVGSVGElement>) => (
  <Icon {...props}>
    <path d="M3 6h11v10H3z" />
    <path d="M14 9h4l3 3v4h-7" />
    <circle cx="7" cy="17.5" r="1.7" />
    <circle cx="17.5" cy="17.5" r="1.7" />
  </Icon>
);

export const ShieldIcon = (props: SVGProps<SVGSVGElement>) => (
  <Icon {...props}>
    <path d="M12 3 5 6v5c0 4.5 3 8 7 10 4-2 7-5.5 7-10V6z" />
    <path d="m9 12 2 2 4-4" />
  </Icon>
);

export const SplitIcon = (props: SVGProps<SVGSVGElement>) => (
  <Icon {...props}>
    <path d="M12 21v-7" />
    <path d="M12 14 6 8V4" />
    <path d="m12 14 6-6V4" />
    <path d="m4 6 2-2 2 2" />
    <path d="m16 6 2-2 2 2" />
  </Icon>
);

export const CheckIcon = (props: SVGProps<SVGSVGElement>) => (
  <Icon {...props}>
    <path d="m5 12.5 4.5 4.5L19 7.5" />
  </Icon>
);

export const PlusIcon = (props: SVGProps<SVGSVGElement>) => (
  <Icon {...props}>
    <path d="M12 5v14M5 12h14" />
  </Icon>
);

export const ArrowRightIcon = (props: SVGProps<SVGSVGElement>) => (
  <Icon {...props}>
    <path d="M5 12h14M13 6l6 6-6 6" />
  </Icon>
);

export const PinIcon = (props: SVGProps<SVGSVGElement>) => (
  <Icon {...props}>
    <path d="M12 21s-6-5.3-6-11a6 6 0 0 1 12 0c0 5.7-6 11-6 11Z" />
    <circle cx="12" cy="10" r="2.2" />
  </Icon>
);

export const ClockIcon = (props: SVGProps<SVGSVGElement>) => (
  <Icon {...props}>
    <circle cx="12" cy="12" r="8.5" />
    <path d="M12 7.5V12l3 2" />
  </Icon>
);

/** Marca da Feira Colaborativa: uma cesta com folha. */
export const BrandMark = (props: SVGProps<SVGSVGElement>) => (
  <svg
    viewBox="0 0 32 32"
    aria-hidden="true"
    width="1em"
    height="1em"
    {...props}
  >
    <rect width="32" height="32" rx="9" fill="var(--accent)" />
    <path
      d="M8 14h16l-1.8 8.2A2 2 0 0 1 20.2 24h-8.4a2 2 0 0 1-2-1.8Z"
      fill="var(--accent-text)"
    />
    <path
      d="M11 14c0-3 2.2-5.5 5-5.5s5 2.5 5 5.5"
      fill="none"
      stroke="var(--accent-text)"
      strokeWidth="1.8"
      strokeLinecap="round"
    />
    <path
      d="M16 8.5c1-2.3 3-3.3 5-3-0.2 2.3-2.2 3.6-5 3Z"
      fill="var(--accent-text)"
    />
  </svg>
);
