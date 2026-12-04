import { beforeAll, describe, expect, it } from "vitest";
import { createClient } from "@supabase/supabase-js";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;
const service = process.env.SUPABASE_SERVICE_ROLE_KEY;
const describeIf = service ? describe : describe.skip;
const ADMIN = "11111111-1111-4111-8111-111111111111";

/**
 * Ciclo combinado: o admin emite o QR por um valor maior que a parcela e, quando
 * o Pix cai, o excedente abate o principal sozinho — sem parar numa fila
 * esperando alguém decidir algo que já foi decidido ao emitir a cobrança.
 */
describeIf("cobrança com valor combinado", () => {
  const db = createClient(url, service ?? anon, { auth: { persistSession: false } });
  const suffix = Date.now().toString(36);
  let contractId: string;
  let instId: string;
  let saldoInicial: number;
  let charges: typeof import("@/lib/services/charges");
  let mock: typeof import("@/lib/pix/mock").MockPixProvider.prototype;
  let processPixWebhook: typeof import("@/lib/services/webhook").processPixWebhook;

  beforeAll(async () => {
    process.env.PIX_PROVIDER = "mock";
    charges = await import("@/lib/services/charges");
    ({ processPixWebhook } = await import("@/lib/services/webhook"));
    const { MockPixProvider } = await import("@/lib/pix/mock");
    mock = new MockPixProvider();

    const { buildSchedule } = await import("@/lib/finance/price");
    const s = buildSchedule({ principalCents: 500000, monthlyRate: "0.15", termMonths: 10 });
    saldoInicial = s.installments[0].balance_after_cents;

    const { data: lender } = await db.from("lenders").select("id").eq("active", true).limit(1).single();
    const { data: cu } = await db.from("customers").insert({
      full_name: `Cobranca E2E ${suffix}`, origin: "sistema", phone: "+5521988884444",
    }).select("id").single();
    const { data: ct } = await db.from("contracts").insert({
      number: `CB${suffix}`, customer_id: cu!.id, lender_id: lender!.id, status: "active",
      kind: "parcela", origin: "sistema", conditions: {},
      principal_cents: 500000, net_cents: 500000, total_cents: s.total_cents, term_months: 10,
      monthly_rate: 0.15, annual_rate: 4.35, cet_monthly: 0.15, cet_annual: 4.35,
      outstanding_cents: saldoInicial,
      accepted_at: new Date().toISOString(), activated_at: new Date().toISOString(),
    }).select("id").single();
    contractId = ct!.id;

    await db.from("installments").insert(s.installments.map((p, k) => ({
      contract_id: contractId, number: p.number,
      due_date: `2026-${String(k + 2).padStart(2, "0")}-10`,
      amount_cents: p.amount_cents, principal_cents: p.principal_cents, interest_cents: p.interest_cents,
      status: k === 0 ? "paid" : "open", paid_cents: k === 0 ? p.amount_cents : 0,
    })));
    const { data: i } = await db.from("installments").select("id")
      .eq("contract_id", contractId).eq("number", 2).single();
    instId = i!.id;
  });

  it("recusa cobrança sem valor e destino de excedente sem excedente", async () => {
    await expect(charges.getOrCreateCharge(instId, ADMIN, { amountCents: 0 }))
      .rejects.toThrow(/valor da cobrança inválido/i);
    await expect(charges.getOrCreateCharge(instId, ADMIN, { amountCents: 1000, excessMode: "encurtar" }))
      .rejects.toThrow(/passa do saldo/i);
  });

  it("emite o QR no valor combinado e guarda o destino do excedente", async () => {
    const { data: inst } = await db.from("installments").select("amount_cents").eq("id", instId).single();
    const combinado = Number(inst!.amount_cents) + 150000;
    const c = await charges.getOrCreateCharge(instId, ADMIN, { amountCents: combinado, excessMode: "encurtar" });
    expect(c.amount_cents).toBe(combinado);
    expect(c.qr_payload.startsWith("000201")).toBe(true);

    const { data: salva } = await db.from("pix_charges").select("excess_mode, created_by, status")
      .eq("reference", c.reference).single();
    expect(salva!.excess_mode).toBe("encurtar");
    expect(salva!.created_by).toBe(ADMIN);
  });

  it("a régua não passa por cima do valor combinado", async () => {
    // chamada sem valor: tem de devolver a mesma cobrança, não reemitir pelo saldo
    const antes = await db.from("pix_charges").select("reference, amount_cents")
      .eq("installment_id", instId).eq("status", "active").single();
    const c = await charges.getOrCreateCharge(instId);
    expect(c.reference).toBe(antes.data!.reference);
    expect(c.amount_cents).toBe(Number(antes.data!.amount_cents));
  });

  it("pago o Pix, o excedente abate o principal sem passar pela conciliação", async () => {
    const { data: ch } = await db.from("pix_charges").select("reference, amount_cents")
      .eq("installment_id", instId).eq("status", "active").single();
    const { data: inst } = await db.from("installments").select("amount_cents").eq("id", instId).single();
    const excedente = Number(ch!.amount_cents) - Number(inst!.amount_cents);

    const e = await mock.simulatePayment(ch!.reference, Number(ch!.amount_cents));
    const out = await processPixWebhook(e.raw, { "x-wc-signature": e.signature });
    expect(out.status).toBe(200);
    const body = out.body as Record<string, unknown>;
    expect(body.outcome).toBe("applied_with_excess");
    expect(body.excedente_amortizado).toBe(excedente);
    expect(body.modo).toBe("encurtar");

    // parcela quitada e saldo abatido
    const { data: i2 } = await db.from("installments").select("status").eq("id", instId).single();
    expect(i2!.status).toBe("paid");
    const { data: c2 } = await db.from("contracts").select("outstanding_cents").eq("id", contractId).single();
    expect(Number(c2!.outstanding_cents)).toBe(saldoInicial - excedente);

    // e o contrato encurtou de verdade
    const { data: abertas } = await db.from("installments").select("id")
      .eq("contract_id", contractId).eq("status", "open");
    expect(abertas!.length).toBeLessThan(8);
  });

  it("fecha o item de conciliação do excedente em vez de deixá-lo aberto", async () => {
    const { data: itens } = await db.from("reconciliation_items")
      .select("status, note, installment_id").eq("installment_id", instId).eq("reason", "overpayment");
    expect(itens!.length).toBeGreaterThan(0);
    expect(itens!.every((x) => x.status === "resolved")).toBe(true);
    expect(itens![0].note).toMatch(/amortizado/);
  });
});
