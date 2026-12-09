const nf0 = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 0 });
const nf1 = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 1 });
const nf2 = new Intl.NumberFormat("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export const brl0 = (v: number) => "R$ " + nf0.format(v);
export const brl2 = (v: number) => "R$ " + nf2.format(v);

export const int = (v: number) => nf0.format(Math.round(v));

export const mi = (v: number) => "R$ " + nf2.format(v / 1e6) + " mi";
export const mi1 = (v: number) => "R$ " + nf1.format(v / 1e6) + " mi";

export const pct = (v: number, d = 2) =>
  (v * 100).toLocaleString("pt-BR", { minimumFractionDigits: d, maximumFractionDigits: d }) + "%";

export const pctValue = (v: number, d = 2) =>
  v.toLocaleString("pt-BR", { minimumFractionDigits: d, maximumFractionDigits: d }) + "%";

export const pctSigned = (v: number, d = 2) =>
  (v >= 0 ? "+" : "") +
  (v * 100).toLocaleString("pt-BR", { minimumFractionDigits: d, maximumFractionDigits: d }) +
  "%";

export const ppSigned = (v: number, d = 2) =>
  (v >= 0 ? "+" : "") +
  (v * 100).toLocaleString("pt-BR", { minimumFractionDigits: d, maximumFractionDigits: d }) +
  " pp";

export const num = (v: number, d = 2) =>
  v.toLocaleString("pt-BR", { minimumFractionDigits: d, maximumFractionDigits: d });

export const signed = (v: number, d = 2) =>
  (v >= 0 ? "+" : "") + num(v, d);

export const compactMi = (v: number) => nf1.format(v / 1e6);
