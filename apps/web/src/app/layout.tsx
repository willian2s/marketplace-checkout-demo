import type { Metadata } from "next";
import { Fraunces, Geist, Geist_Mono } from "next/font/google";
import { DemoBanner } from "@/components/demo-banner";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

/** Títulos da loja: serifada, para o clima de feira artesanal. */
const fraunces = Fraunces({
  variable: "--font-fraunces",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: {
    default: "Checkout de marketplace (demonstração)",
    template: "%s · Checkout de marketplace (demonstração)",
  },
  description:
    "Checkout de marketplace com split de pagamentos, captura após aceite do vendedor e webhooks idempotentes.",
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="pt-BR"
      className={`${geistSans.variable} ${geistMono.variable} ${fraunces.variable} h-full antialiased`}
    >
      <body className="flex min-h-full flex-col font-sans">
        <a
          href="#conteudo"
          className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-12 focus:z-30 focus:rounded-md focus:bg-(--surface) focus:px-3 focus:py-2"
        >
          Pular para o conteúdo
        </a>
        <DemoBanner />
        <SiteHeader />
        <main
          id="conteudo"
          className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:py-8"
        >
          {children}
        </main>
        <SiteFooter />
      </body>
    </html>
  );
}
