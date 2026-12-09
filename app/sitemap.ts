import type { MetadataRoute } from "next";

const siteUrl = "https://modelagem-pricing-cartao.vercel.app";

export default function sitemap(): MetadataRoute.Sitemap {
  const lastModified = new Date("2026-12-08");
  return [
    { url: `${siteUrl}/`, lastModified, changeFrequency: "monthly", priority: 1 },
    { url: `${siteUrl}/manual`, lastModified, changeFrequency: "monthly", priority: 0.7 },
  ];
}
