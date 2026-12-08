import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./globals.css";

export const metadata: Metadata = {
  title: "Modelagem & Pricing de Cartão",
  description:
    "Laboratório interativo de pricing de anuidade de cartões sobre base sintética: parâmetros econômicos, políticas, churn e CLV.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="pt-BR">
      <body>{children}</body>
    </html>
  );
}
