import { ImageResponse } from "next/og";

export const alt = "Modelagem & Pricing de Cartão — cockpit de anuidade";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function OpengraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          background: "#f4f4f4",
          color: "#252525",
          padding: "64px 72px",
          fontFamily: "Arial, Helvetica, sans-serif",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 18 }}>
          <div
            style={{
              width: 56,
              height: 56,
              borderRadius: 12,
              background: "#cc092f",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              color: "#ffffff",
              fontSize: 30,
              fontWeight: 700,
            }}
          >
            R$
          </div>
          <div style={{ fontSize: 30, fontWeight: 600, letterSpacing: -0.5 }}>
            Modelagem & Pricing de Cartão
          </div>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
          <div style={{ fontSize: 64, fontWeight: 700, lineHeight: 1.05, letterSpacing: -2, display: "flex", flexDirection: "column" }}>
            Anuidade, churn e CLV
            <br />
            em um cockpit interativo
          </div>
          <div style={{ fontSize: 28, color: "#6d7178", maxWidth: 900 }}>
            Base sintética de 40 mil cartões · 12 células · políticas, guardrail de churn e bootstrap
          </div>
        </div>
        <div style={{ display: "flex", justifyContent: "space-between", fontSize: 22, color: "#6d7178" }}>
          <span>Laboratório de método e cenários — não é recomendação comercial</span>
          <span style={{ color: "#cc092f", fontWeight: 700 }}>modelagem-pricing-cartao.vercel.app</span>
        </div>
      </div>
    ),
    { ...size },
  );
}
