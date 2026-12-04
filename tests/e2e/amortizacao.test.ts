import { beforeAll, describe, expect, it } from "vitest";
import { createClient } from "@supabase/supabase-js";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;
const service = process.env.SUPABASE_SERVICE_ROLE_KEY;
const describeIf = service ? describe : describe.skip;
const ADMIN = "11111111-1111-4111-8111-111111111111";

/**
 * Amortização no banco. O cálculo tem teste próprio em tests/amortize.test.ts;
 * aqui o que importa é a gravação: saldo, parcelas futuras trocadas, calendário
 * preservado e passado intacto.
 */
describeIf("amortização de principal no contrato", () => {
  const db = createClient(url, service ?? anon, { auth: { persistSession: false } });
  const suffix = Date.now().toString(36);
  let contractId: string;
  let parcelas: { id: string; number: number; due_date: string }[] = [];
  let svc: typeof import("@/lib/services/amortization");

  /** Contrato R$ 5.000 em 10x a 15% a.m., com as 3 primeiras já pagas. */
  beforeAll(async () => {
    svc = await import("@/lib/services/amortization");
    const { buildSchedule } = await import("@/lib/finance/price");
    const s = buildSchedule({ principalCents: 500000, monthlyRate: "0.15", termMonths: 10 });

    const { data: lender } = await db.from("lenders").select("id").eq("active", true).limit(1).single();
    const { data: cu } = await db.from("customers").insert({
      full_name: `Amortiza E2E ${suffix}`, origin: "sistema",
    }).select("id").single();
    const { data: ct } = await db.from("contracts").insert({
      number: `AM-${suffix}`, customer_id: cu!.id, lender_id: lender!.id, status: "active",
      kind: "parcela", origin: "sistema", conditions: {},
      principal_cents: 500000, net_cents: 500000, total_cents: s.total_cents, term_months: 10,
      monthly_rate: 0.15, annual_rate: 4.35, cet_monthly: 0.15, cet_annual: 4.35,
      outstanding_cents: s.installments[2].balance_after_cents, // saldo depois de 3 pagas
      accepted_at: new Date().toISOString(), activated_at: new Date().toISOString(),
    }).select("id").single();
    contractId = ct!.id;

    const linhas = s.installments.map((p, k) => ({
      contract_id: contractId, number: p.number,
      due_date: `2026-${String(k + 1).padStart(2, "0")}-10`,
      amount_cents: p.amount_cents, principal_cents: p.principal_cents, interest_cents: p.interest_cents,
      status: k < 3 ? "paid" : "open",
      paid_cents: k < 3 ? p.amount_cents : 0,
    }));
    await db.from("installments").insert(linhas);
    const { data } = await db.from("installments").select("id, number, due_date")
      .eq("contract_id", contractId).order("number");
    parcelas = data as typeof parcelas;
  });

  it("mostra os dois planos, e encurtar economiza mais que reduzir", async () => {
    const quarta = parcelas[3];
    const p = await svc.previewExcedente(quarta.id, 200000);
    expect(p!.impedimento).toBeNull();
    expect(p!.contexto.prazoRestante).toBe(6); // da 5ª à 10ª
    expect(p!.planos!.encurtar.prazo_restante).toBeLessThan(p!.planos!.reduzir.prazo_restante);
    expect(p!.planos!.encurtar.economia_cents).toBeGreaterThan(p!.planos!.reduzir.economia_cents);
  });

  it("recusa excedente acima do saldo devedor", async () => {
    const p = await svc.previewExcedente(parcelas[3].id, 99_000_00);
    expect(p!.impedimento).toMatch(/passa do saldo devedor/);
    await expect(svc.aplicarAmortizacao(parcelas[3].id, 99_000_00, "encurtar", "2026-12-01", "x", ADMIN))
      .rejects.toThrow(/passa do saldo/);
  });

  it("encurtar: abate o saldo, troca o futuro e mantém o passado e o calendário", async () => {
    const quarta = parcelas[3];
    const datasFuturas = parcelas.filter((p) => p.number > 4).map((p) => p.due_date);
    const { data: antes } = await db.from("contracts").select("outstanding_cents").eq("id", contractId).single();

    const r = await svc.aplicarAmortizacao(quarta.id, 200000, "encurtar", "2026-12-01", "adiantamento", ADMIN);
    expect(r.outcome).toBe("amortized");
    expect(Number(r.saldo_cents)).toBe(Number(antes!.outstanding_cents) - 200000);
    expect(r.parcelas_removidas).toBe(6);
    expect(r.parcelas_novas).toBeLessThan(6);

    const { data: todas } = await db.from("installments")
      .select("number, due_date, amount_cents, status, paid_cents").eq("contract_id", contractId).order("number");

    // o passado não se reescreve
    const pagas = todas!.filter((i) => i.status === "paid");
    expect(pagas.length).toBe(3);
    expect(pagas.every((i) => i.number <= 3)).toBe(true);

    // a 4ª continua aberta: quem a baixa é a ação, não a amortização
    expect(todas!.find((i) => i.number === 4)!.status).toBe("open");

    // as refeitas herdam as datas que já existiam
    const novas = todas!.filter((i) => i.number > 4);
    expect(novas.map((i) => i.due_date)).toEqual(datasFuturas.slice(0, novas.length));

    // e o contrato passa a somar o que de fato será cobrado
    const { data: c } = await db.from("contracts").select("term_months, total_cents").eq("id", contractId).single();
    expect(c!.term_months).toBe(4 + novas.length);
    expect(c!.total_cents).toBe(todas!.reduce((s, i) => s + Number(i.amount_cents), 0));
  });

  it("registra o pagamento de amortização separado do da parcela", async () => {
    const { data: pags } = await db.from("payments").select("reference, amount_cents, installment_id")
      .like("reference", "AMORT-%").order("created_at", { ascending: false }).limit(5);
    const minha = (pags ?? []).find((p) => p.amount_cents === 200000 && p.installment_id === null);
    expect(minha).toBeTruthy(); // sem parcela: é abatimento de principal, não quitação
  });

  it("deixa rastro na auditoria com saldo antes e depois", async () => {
    const { data: log } = await db.from("audit_log").select("after")
      .eq("action", "contract.amortize").eq("entity_id", contractId).limit(1).single();
    const a = log!.after as { mode: string; saldo_antes: number; saldo_depois: number };
    expect(a.mode).toBe("encurtar");
    expect(a.saldo_antes - a.saldo_depois).toBe(200000);
  });
});
