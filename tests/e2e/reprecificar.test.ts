import { beforeAll, describe, expect, it } from "vitest";
import { createClient } from "@supabase/supabase-js";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;
const service = process.env.SUPABASE_SERVICE_ROLE_KEY;
const describeIf = service ? describe : describe.skip;
const ADMIN = "11111111-1111-4111-8111-111111111111";

/**
 * Ajuste de taxa e prazo na análise. O que precisa ficar de pé: o cronograma
 * novo é o da Price com a taxa nova, e um aceite que já existia deixa de valer.
 */
describeIf("reprecificar proposta", () => {
  const db = createClient(url, service ?? anon, { auth: { persistSession: false } });
  const suffix = Date.now().toString(36);
  let propostaId: string;
  let rpc: typeof import("@/lib/supabase/admin").rpc;
  let buildSchedule: typeof import("@/lib/finance/price").buildSchedule;

  beforeAll(async () => {
    ({ rpc } = await import("@/lib/supabase/admin"));
    ({ buildSchedule } = await import("@/lib/finance/price"));
    const { data: lender } = await db.from("lenders").select("id").eq("active", true).limit(1).single();
    const { data: cu } = await db.from("customers").insert({
      full_name: `Reprice E2E ${suffix}`, origin: "sistema", phone: "+5521988885555",
    }).select("id").single();
    const s = buildSchedule({ principalCents: 300000, monthlyRate: "0.15", termMonths: 10 });
    const { data: p } = await db.from("proposals").insert({
      customer_id: cu!.id, lender_id: lender!.id, principal_cents: 300000, term_months: 10,
      monthly_rate: 0.15, schedule_snapshot: s, status: "accepted",
      accepted_at: new Date().toISOString(),
      acceptance_evidence: { ip: "203.0.113.9", ua: "teste" },
      sent_at: new Date().toISOString(),
    }).select("id").single();
    propostaId = p!.id;
  });

  async function reprecificar(rate: number, prazo: number, nota = "negociado por telefone") {
    const snap = buildSchedule({ principalCents: 300000, monthlyRate: String(rate), termMonths: prazo });
    return rpc<{ outcome: string; aceite_invalidado: boolean }>("wc_reprice_proposal", {
      p_proposal: propostaId, p_monthly_rate: rate, p_term_months: prazo,
      p_snapshot: snap, p_actor: ADMIN, p_note: nota,
    });
  }

  it("baixar a taxa derruba o aceite e devolve a proposta para o cliente", async () => {
    const r = await reprecificar(0.08, 10);
    expect(r.aceite_invalidado).toBe(true);

    const { data } = await db.from("proposals")
      .select("status, monthly_rate, term_months, accepted_at, acceptance_evidence, schedule_snapshot, expires_at")
      .eq("id", propostaId).single();
    expect(data!.status).toBe("sent");
    expect(data!.accepted_at).toBeNull();
    expect(data!.acceptance_evidence).toBeNull();
    expect(Number(data!.monthly_rate)).toBeCloseTo(0.08, 8);
    expect(new Date(data!.expires_at).getTime()).toBeGreaterThan(Date.now());

    // cronograma é o da Price com a taxa nova, não o antigo
    const esperado = buildSchedule({ principalCents: 300000, monthlyRate: "0.08", termMonths: 10 });
    const s = data!.schedule_snapshot as typeof esperado;
    expect(s.regular_installment_cents).toBe(esperado.regular_installment_cents);
    expect(s.total_cents).toBe(esperado.total_cents);
    expect(s.total_cents).toBeLessThan(buildSchedule({ principalCents: 300000, monthlyRate: "0.15", termMonths: 10 }).total_cents);
  });

  it("guarda o aceite antigo na auditoria em vez de apagá-lo em silêncio", async () => {
    const { data: log } = await db.from("audit_log").select("before, after")
      .eq("action", "proposal.reprice").eq("entity_id", propostaId)
      .order("created_at", { ascending: false }).limit(1).single();
    const antes = log!.before as { monthly_rate: number; accepted_at: string | null; acceptance_evidence: { ip?: string } | null };
    expect(Number(antes.monthly_rate)).toBeCloseTo(0.15, 8);
    expect(antes.accepted_at).toBeTruthy();
    expect(antes.acceptance_evidence?.ip).toBe("203.0.113.9");
    expect((log!.after as { aceite_invalidado: boolean }).aceite_invalidado).toBe(true);
  });

  it("mexer numa proposta já sem aceite não inventa invalidação", async () => {
    const r = await reprecificar(0.09, 12);
    expect(r.aceite_invalidado).toBe(false);
    const { data } = await db.from("proposals").select("term_months").eq("id", propostaId).single();
    expect(data!.term_months).toBe(12);
  });

  it("recusa taxa e prazo fora do razoável", async () => {
    // o prazo zero nem chega ao banco: o motor Price barra antes
    await expect(reprecificar(0.08, 0)).rejects.toThrow(/prazo inválido/i);

    // e o banco tem a sua própria barreira, para quem chamar o RPC direto
    const snap = buildSchedule({ principalCents: 300000, monthlyRate: "0.08", termMonths: 10 });
    const direto = (rate: number, prazo: number) => rpc("wc_reprice_proposal", {
      p_proposal: propostaId, p_monthly_rate: rate, p_term_months: prazo,
      p_snapshot: snap, p_actor: ADMIN, p_note: "limite",
    });
    await expect(direto(1.5, 10)).rejects.toThrow(/taxa fora do intervalo/i);
    await expect(direto(0.08, 0)).rejects.toThrow(/prazo fora do intervalo/i);
    await expect(direto(0.08, 500)).rejects.toThrow(/prazo fora do intervalo/i);
  });

  it("não reprecifica proposta já contratada", async () => {
    await db.from("proposals").update({ status: "contracted" }).eq("id", propostaId);
    await expect(reprecificar(0.05, 10)).rejects.toThrow(/não pode ser reprecificada/i);
    await db.from("proposals").update({ status: "sent" }).eq("id", propostaId);
  });
});
