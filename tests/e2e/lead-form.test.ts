import { afterAll, describe, expect, it } from "vitest";
import { createClient } from "@supabase/supabase-js";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;
const service = process.env.SUPABASE_SERVICE_ROLE_KEY;
const describeIf = service ? describe : describe.skip;

function genCpf(seed: string): string {
  let h = 0;
  for (const ch of seed) h = (h * 31 + ch.charCodeAt(0)) % 1_000_000_000;
  const base = String(h).padStart(9, "0").slice(0, 9);
  let soma = 0;
  for (let i = 0; i < 9; i++) soma += Number(base[i]) * (10 - i);
  let r = (soma * 10) % 11;
  const d1 = r === 10 ? 0 : r;
  const com = base + d1;
  soma = 0;
  for (let i = 0; i < 10; i++) soma += Number(com[i]) * (11 - i);
  r = (soma * 10) % 11;
  return com + (r === 10 ? 0 : r);
}

/** O formulário da landing é a porta de entrada do lead; a renda vai junto. */
describeIf("formulário de contato da landing", () => {
  const db = createClient(url, service ?? anon, { auth: { persistSession: false } });
  const suffix = Date.now().toString(36);
  const criados: string[] = [];

  // A action chama cookies(), que só existe dentro de uma requisição; aqui ela
  // serve para a validação, e a persistência é exercida direto no RPC, que é o
  // que ela chama por baixo com o cliente anônimo.
  async function validar(campos: Record<string, string>) {
    const { createLeadAction } = await import("@/app/landing-actions");
    const fd = new FormData();
    for (const [k, v] of Object.entries(campos)) fd.set(k, v);
    return createLeadAction(undefined, fd);
  }

  const publico = createClient(url, anon, { auth: { persistSession: false } });

  async function enviarRpc(c: { nome: string; cpf: string; fonte?: string; meses?: number; ref?: string }) {
    const { cpfHash } = await import("@/lib/services/customers");
    return publico.rpc("wc_create_lead", {
      p_full_name: c.nome, p_cpf: c.cpf, p_cpf_hash: cpfHash(c.cpf),
      p_phone: "+5521988887777", p_email: null, p_amount_cents: 300000, p_term_months: 12,
      p_ref: c.ref ?? null, p_income_source: c.fonte ?? null, p_employment_months: c.meses ?? null,
    });
  }

  afterAll(async () => {
    if (criados.length) await db.from("leads").delete().in("cpf_hash", criados);
  });

  it("grava o lead com a renda e sem agente, que é a faixa vermelha", async () => {
    const cpf = genCpf(`lead${suffix}`);
    const { error } = await enviarRpc({ nome: `Lead Landing ${suffix}`, cpf, fonte: "clt", meses: 24 });
    expect(error).toBeNull();

    const { cpfHash } = await import("@/lib/services/customers");
    const hash = cpfHash(cpf);
    criados.push(hash);
    const { data } = await db.from("leads")
      .select("income_source, employment_months, amount_cents, term_months, assigned_to, source_agent, status")
      .eq("cpf_hash", hash).single();
    expect(data!.income_source).toBe("clt");
    expect(data!.employment_months).toBe(24);
    expect(data!.amount_cents).toBe(300000);
    expect(data!.status).toBe("new");

    const { gradeLead } = await import("@/lib/services/lead-grade");
    const g = gradeLead({
      income_source: data!.income_source,
      employment_months: data!.employment_months,
      agent_id: data!.assigned_to ?? data!.source_agent,
    });
    expect(g.grade).toBe("vermelho");    // sem agente
    expect(g.qualidade).toBe("verde");   // mas CLT com 2 anos
  });

  it("recusa CPF inválido, sem consentimento e fonte de renda inventada", async () => {
    expect((await validar({ full_name: "Nome Teste", cpf: "12345678900", phone: "21988887777", consent: "on" }))?.error)
      .toMatch(/CPF/);
    expect((await validar({ full_name: "Nome Teste", cpf: genCpf(`x${suffix}`), phone: "21988887777" }))?.error)
      .toMatch(/consentimento/);
    expect((await validar({
      full_name: "Nome Teste", cpf: genCpf(`y${suffix}`), phone: "21988887777",
      consent: "on", income_source: "bitcoin",
    }))?.error).toMatch(/de onde vem sua renda/i);
  });

  it("o mesmo CPF não entope a fila: três pedidos por dia", async () => {
    const cpf = genCpf(`rep${suffix}`);
    const { cpfHash } = await import("@/lib/services/customers");
    criados.push(cpfHash(cpf));
    const base = { nome: `Lead Repetido ${suffix}`, cpf, fonte: "pj", meses: 60 };
    for (let i = 0; i < 3; i++) expect((await enviarRpc(base)).error).toBeNull();
    const quarto = await enviarRpc(base);
    expect(quarto.error?.message).toMatch(/já recebemos/i);
  });
});
