import { beforeAll, describe, expect, it } from "vitest";
import { createClient } from "@supabase/supabase-js";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;
const service = process.env.SUPABASE_SERVICE_ROLE_KEY;
const describeIf = service ? describe : describe.skip;
const ADMIN = "11111111-1111-4111-8111-111111111111";

/**
 * Baixa manual pelo admin: é por aqui que o pagamento entra enquanto não há
 * conciliação automática, então precisa aguentar parcial, data retroativa e
 * repetição sem duplicar crédito.
 */
describeIf("baixa manual de parcela", () => {
  const db = createClient(url, service ?? anon, { auth: { persistSession: false } });
  const suffix = Date.now().toString(36);
  let instId: string;
  let rpc: typeof import("@/lib/supabase/admin").rpc;

  beforeAll(async () => {
    ({ rpc } = await import("@/lib/supabase/admin"));
    const { data: lender } = await db.from("lenders").select("id").eq("active", true).limit(1).single();
    const { data: cu } = await db.from("customers").insert({
      full_name: `Baixa E2E ${suffix}`, origin: "sistema", phone: "+5521988887777",
    }).select("id").single();
    const { data: ct } = await db.from("contracts").insert({
      number: `BX-${suffix}`, customer_id: cu!.id, lender_id: lender!.id, status: "active",
      kind: "parcela", origin: "sistema", conditions: {},
      principal_cents: 100000, net_cents: 100000, total_cents: 120000, term_months: 10,
      monthly_rate: 0.08, annual_rate: 1.5, cet_monthly: 0.08, cet_annual: 1.5,
      accepted_at: new Date().toISOString(), activated_at: new Date().toISOString(),
    }).select("id").single();
    const { data: i } = await db.from("installments").insert({
      contract_id: ct!.id, number: 1, due_date: "2026-11-10",
      amount_cents: 50000, principal_cents: 20000, interest_cents: 30000, status: "open",
    }).select("id").single();
    instId = i!.id;
  });

  it("recebimento parcial deixa a parcela aberta pelo que falta", async () => {
    const r = await rpc<{ outcome: string; remaining_cents: number }>("wc_manual_settle", {
      p_installment: instId, p_amount_cents: 20000, p_actor: ADMIN,
      p_note: "entrada em dinheiro", p_paid_at: "2026-11-12T12:00:00-03:00",
    });
    expect(r.outcome).toBe("settled");
    expect(Number(r.remaining_cents)).toBe(30000);
    const { data } = await db.from("installments").select("status, paid_cents").eq("id", instId).single();
    expect(data!.status).toBe("partial");
    expect(data!.paid_cents).toBe(20000);
  });

  it("recusa valor acima do que falta, em vez de gerar crédito do nada", async () => {
    await expect(rpc("wc_manual_settle", {
      p_installment: instId, p_amount_cents: 40000, p_actor: ADMIN, p_note: "x",
    })).rejects.toThrow(/valor inválido/i);
    await expect(rpc("wc_manual_settle", {
      p_installment: instId, p_amount_cents: 0, p_actor: ADMIN, p_note: "x",
    })).rejects.toThrow(/valor inválido/i);
  });

  it("o resto quita a parcela e guarda a data informada, não a de hoje", async () => {
    const r = await rpc<{ outcome: string; remaining_cents: number }>("wc_manual_settle", {
      p_installment: instId, p_amount_cents: 30000, p_actor: ADMIN,
      p_note: "Pix na conta", p_paid_at: "2026-11-20T12:00:00-03:00",
    });
    expect(Number(r.remaining_cents)).toBe(0);
    const { data } = await db.from("installments").select("status, paid_cents, paid_at").eq("id", instId).single();
    expect(data!.status).toBe("paid");
    expect(data!.paid_cents).toBe(50000);

    const { data: pags } = await db.from("payments").select("amount_cents, paid_at, provider, note")
      .eq("installment_id", instId).order("paid_at");
    expect(pags!.length).toBe(2);
    expect(pags!.every((p) => p.provider === "manual")).toBe(true);
    expect(pags![1].paid_at.slice(0, 10)).toBe("2026-11-20"); // data do extrato, não a de hoje
  });

  it("não baixa duas vezes a mesma parcela", async () => {
    const r = await rpc<{ outcome: string }>("wc_manual_settle", {
      p_installment: instId, p_amount_cents: 100, p_actor: ADMIN, p_note: "repetido",
    });
    expect(r.outcome).toBe("already_paid");
    const { data } = await db.from("installments").select("paid_cents").eq("id", instId).single();
    expect(data!.paid_cents).toBe(50000);
  });

  it("registra cada baixa na auditoria", async () => {
    // wc_manual_settle passa o detalhe como 5º posicional, que é "after", não "meta"
    const { data: log } = await db.from("audit_log").select("action, after, actor_id")
      .eq("action", "payment.manual_settle").order("created_at", { ascending: false }).limit(20);
    const minhas = (log ?? []).filter((l) => (l.after as { installment_id?: string })?.installment_id === instId);
    expect(minhas.length).toBe(2);
    expect(minhas.every((l) => l.actor_id === ADMIN)).toBe(true);
    expect((minhas[0].after as { note?: string }).note).toBeTruthy();
  });
});
