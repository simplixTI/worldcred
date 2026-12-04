import { describe, expect, it } from "vitest";
import { planAmortization, planBoth } from "@/lib/finance/amortize";
import { buildSchedule } from "@/lib/finance/price";

/**
 * Caso de referência, conferido à mão: R$ 5.000 em 10x a 15% a.m. dá parcela de
 * R$ 996,26 e saldo de R$ 4.144,86 depois de três parcelas. O cliente paga
 * R$ 2.000 a mais, sobrando saldo de R$ 2.144,86 e sete meses pela frente.
 */
const BASE = {
  saldoCents: 414486,
  excedenteCents: 200000,
  monthlyRate: "0.15",
  prazoRestante: 7,
  parcelaAtualCents: 99626,
};

describe("amortização de principal", () => {
  it("o saldo cai exatamente pelo excedente", () => {
    for (const modo of ["encurtar", "reduzir"] as const) {
      expect(planAmortization(BASE, modo).novo_saldo_cents).toBe(214486);
    }
  });

  it("reduzir mantém o prazo e baixa a parcela", () => {
    const p = planAmortization(BASE, "reduzir");
    expect(p.prazo_restante).toBe(7);
    expect(p.parcela_cents).toBeLessThan(BASE.parcelaAtualCents);
    expect(p.installments.length).toBe(7);
  });

  it("encurtar mantém a parcela dentro do teto e tira meses do fim", () => {
    const p = planAmortization(BASE, "encurtar");
    expect(p.prazo_restante).toBeLessThan(7);
    expect(p.parcela_cents).toBeLessThanOrEqual(BASE.parcelaAtualCents);
  });

  it("encurtar cobra menos juros que reduzir — é o motivo de existirem as duas", () => {
    const { encurtar, reduzir } = planBoth(BASE);
    expect(encurtar.juros_restante_cents).toBeLessThan(reduzir.juros_restante_cents);
    expect(encurtar.economia_cents).toBeGreaterThan(reduzir.economia_cents);
  });

  it("as duas economizam juros em relação a não amortizar", () => {
    const semAmortizar = buildSchedule({
      principalCents: BASE.saldoCents, monthlyRate: BASE.monthlyRate, termMonths: BASE.prazoRestante,
    }).total_interest_cents;
    const { encurtar, reduzir } = planBoth(BASE);
    expect(encurtar.economia_cents).toBe(semAmortizar - encurtar.juros_restante_cents);
    expect(reduzir.economia_cents).toBe(semAmortizar - reduzir.juros_restante_cents);
    expect(reduzir.economia_cents).toBeGreaterThan(0);
  });

  it("o cronograma novo fecha: soma das amortizações = novo saldo", () => {
    for (const p of Object.values(planBoth(BASE))) {
      const soma = p.installments.reduce((s, i) => s + i.principal_cents, 0);
      expect(soma).toBe(p.novo_saldo_cents);
      expect(p.installments[p.installments.length - 1].balance_after_cents).toBe(0);
    }
  });

  it("excedente que cobre o saldo inteiro quita o contrato", () => {
    const p = planAmortization({ ...BASE, excedenteCents: BASE.saldoCents }, "encurtar");
    expect(p.novo_saldo_cents).toBe(0);
    expect(p.prazo_restante).toBe(0);
    expect(p.installments).toHaveLength(0);
    expect(p.juros_restante_cents).toBe(0);
  });

  it("excedente maior que o saldo não vira saldo negativo", () => {
    const p = planAmortization({ ...BASE, excedenteCents: 999999999 }, "reduzir");
    expect(p.novo_saldo_cents).toBe(0);
  });

  it("sem juros, encurtar é o saldo dividido pela parcela", () => {
    // acordo e reativação têm taxa zero: o excedente vira meses a menos, direto
    const p = planAmortization(
      { saldoCents: 500000, excedenteCents: 100000, monthlyRate: "0", prazoRestante: 10, parcelaAtualCents: 50000 },
      "encurtar",
    );
    expect(p.prazo_restante).toBe(8); // R$ 4.000 restantes em parcelas de R$ 500
    expect(p.juros_restante_cents).toBe(0);
  });
});
