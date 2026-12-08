import fs from "node:fs";
import path from "node:path";
import Link from "next/link";
import type { Metadata } from "next";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

export const metadata: Metadata = {
  title: "Manual — Modelagem & Pricing de Cartão",
  description:
    "Manual das variáveis do laboratório de pricing de cartão e de como um data scientist o usa para modelar.",
};

export default function ManualPage() {
  const markdown = fs.readFileSync(path.join(process.cwd(), "MANUAL.md"), "utf8");
  return (
    <main className="wrap manual">
      <div className="manual-top">
        <Link href="/" className="btn">
          ← Voltar ao laboratório
        </Link>
      </div>
      <article className="manual-body">
        <ReactMarkdown remarkPlugins={[remarkGfm]}>{markdown}</ReactMarkdown>
      </article>
    </main>
  );
}
