import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./globals.css";

const siteUrl = "https://modelagem-pricing-cartao.vercel.app";

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: {
    default: "Modelagem & Pricing de Cartão",
    template: "%s · Modelagem & Pricing de Cartão",
  },
  description:
    "Laboratório interativo de pricing de anuidade de cartões sobre base sintética: parâmetros econômicos, políticas, churn e CLV.",
  applicationName: "Modelagem & Pricing de Cartão",
  authors: [{ name: "Motonaga-san", url: "https://github.com/Motonaga-san" }],
  keywords: [
    "pricing",
    "anuidade",
    "cartão de crédito",
    "churn",
    "CLV",
    "intercâmbio",
    "modelagem",
    "data science",
  ],
  alternates: { canonical: "/" },
  openGraph: {
    type: "website",
    locale: "pt_BR",
    url: siteUrl,
    siteName: "Modelagem & Pricing de Cartão",
    title: "Modelagem & Pricing de Cartão",
    description:
      "Cockpit interativo de pricing de anuidade com base sintética: políticas, churn, CLV e evidência estatística.",
  },
  twitter: {
    card: "summary_large_image",
    title: "Modelagem & Pricing de Cartão",
    description:
      "Cockpit interativo de pricing de anuidade com base sintética: políticas, churn, CLV e evidência estatística.",
  },
  robots: { index: true, follow: true },
  icons: { icon: "/icon.svg" },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="pt-BR">
      <body>{children}</body>
    </html>
  );
}
