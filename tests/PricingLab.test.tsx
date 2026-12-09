// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import PricingLab from "../components/PricingLab";
import { buildLabDataset } from "../lib/labDataset";

const raw = JSON.parse(readFileSync(resolve(process.cwd(), "public/lab_data.json"), "utf8"));
const reference = JSON.parse(readFileSync(resolve(process.cwd(), "scripts/reference_numbers.json"), "utf8"));
const data = buildLabDataset(raw);

beforeEach(() => {
  window.history.replaceState(null, "", "/");
});

afterEach(() => {
  cleanup();
});

describe("PricingLab", () => {
  it("preserva o horizonte de CLV ao alternar abas", () => {
    render(<PricingLab data={data} />);

    fireEvent.click(screen.getByRole("tab", { name: /CLV de Longo Prazo/ }));
    const horizon = screen.getByLabelText("Horizonte de projeção em anos") as HTMLInputElement;
    fireEvent.change(horizon, { target: { value: "7" } });
    expect(horizon.value).toBe("7");

    fireEvent.click(screen.getByRole("tab", { name: /Simulador/ }));
    fireEvent.click(screen.getByRole("tab", { name: /CLV de Longo Prazo/ }));

    expect((screen.getByLabelText("Horizonte de projeção em anos") as HTMLInputElement).value).toBe("7");
  });

  it("volta o preset econômico para custom ao mover a sensibilidade", () => {
    render(<PricingLab data={data} />);

    const conservative = screen.getByRole("button", { name: "Conservador" });
    fireEvent.click(conservative);
    expect(conservative.className).toContain("is-active");

    fireEvent.change(screen.getByLabelText("Sensibilidade ao preço"), { target: { value: "1.5" } });
    expect(conservative.className).not.toContain("is-active");
  });

  it("navega abas com as setas do teclado", () => {
    render(<PricingLab data={data} />);

    const first = screen.getByRole("tab", { name: /Simulador/ });
    first.focus();
    fireEvent.keyDown(first, { key: "ArrowRight" });

    const clv = screen.getByRole("tab", { name: /CLV de Longo Prazo/ });
    expect(clv.getAttribute("aria-selected")).toBe("true");
    expect(document.activeElement?.id).toBe("tab-clv");
  });

  it("copia o cenário atual como JSON", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });

    render(<PricingLab data={data} />);
    fireEvent.click(screen.getByRole("button", { name: "Copiar cenário" }));

    await waitFor(() => expect(writeText).toHaveBeenCalledOnce());
    const payload = JSON.parse(writeText.mock.calls[0][0] as string);
    expect(payload.kind).toBe("pricing-scenario");
    expect(payload.policy).toBeTypeOf("object");
    expect(Object.keys(payload.policy)).toHaveLength(data.cells.length);
    expect(payload.summary.margin_12m).toBeCloseTo(reference.policies[0].profit, 2);
  });
});
