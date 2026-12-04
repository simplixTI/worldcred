import { beforeAll, describe, expect, it } from "vitest";
import { createClient } from "@supabase/supabase-js";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;
const service = process.env.SUPABASE_SERVICE_ROLE_KEY;
const describeIf = service ? describe : describe.skip;
const ADMIN = "11111111-1111-4111-8111-111111111111";

/** CPF válido a partir de uma semente, para não colidir entre execuções. */
function genCpf(seed: string): string {
  let h = 0;
  for (const ch of seed) h = (h * 31 + ch.charCodeAt(0)) % 1_000_000_000;
  const base = String(h).padStart(9, "0").slice(0, 9);
  const dv = (len: number) => {
    let soma = 0;
    for (let i = 0; i < len; i++) soma += Number((base + "00")[i]) * (len + 1 - i);
    const r = (soma * 10) % 11;
    return r === 10 ? 0 : r;
  };
  const d1 = dv(9);
  const comD1 = base + d1;
  let soma = 0;
  for (let i = 0; i < 10; i++) soma += Number(comD1[i]) * (11 - i);
  const r = (soma * 10) % 11;
  return comD1 + (r === 10 ? 0 : r);
}

describeIf("cadastro de clientes no admin", () => {
  const db = createClient(url, service ?? anon, { auth: { persistSession: false } });
  const suffix = Date.now().toString(36);
  const cpf = genCpf(`cli${suffix}`);
  let id: string;
  let svc: typeof import("@/lib/services/clients");

  beforeAll(async () => {
    svc = await import("@/lib/services/clients");
  });

  it("valida o CPF pelos dígitos verificadores", () => {
    expect(svc.isValidCPF(cpf)).toBe(true);
    expect(svc.isValidCPF("111.111.111-11")).toBe(false);
    expect(svc.isValidCPF("123.456.789-00")).toBe(false);
    expect(svc.isValidCPF("")).toBe(false);
  });

  it("normaliza o telefone solto da planilha para E.164", () => {
    expect(svc.normalizePhone("99007-6995")).toBe("+5521990076995");   // sem DDD assume a praça
    expect(svc.normalizePhone("24 99243-0447")).toBe("+5524992430447");
    expect(svc.normalizePhone("(21) 98212-2874")).toBe("+5521982122874");
    expect(svc.normalizePhone("+5521982122874")).toBe("+5521982122874");
    expect(svc.normalizePhone("")).toBeNull();
  });

  it("cadastra o cliente e guarda o CPF só em dígitos", async () => {
    id = await svc.saveClient({
      nickname: `TESTE CAD ${suffix}`,
      full_name: `Cliente Cadastro ${suffix}`,
      cpf: cpf.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, "$1.$2.$3-$4"),
      phone: "98212-2874",
      address: "Rua de Teste, 1",
    }, ADMIN);
    const { data } = await db.from("customers").select("*").eq("id", id).single();
    expect(data!.cpf).toBe(cpf);
    expect(data!.cpf_hash).toBeTruthy();
    expect(data!.phone).toBe("+5521982122874");
    expect(data!.origin).toBe("sistema");
  });

  it("recusa CPF inválido e CPF já usado por outro cliente", async () => {
    await expect(svc.saveClient({ full_name: "X", cpf: "123.456.789-00" }, ADMIN))
      .rejects.toThrow(/CPF inválido/);
    await expect(svc.saveClient({ full_name: "Outro", cpf }, ADMIN))
      .rejects.toThrow(/já é de/);
    await expect(svc.saveClient({ full_name: "  " }, ADMIN)).rejects.toThrow(/nome é obrigatório/);
  });

  it("atualiza o cadastro e registra na auditoria só o que mudou", async () => {
    const antes = Date.now();
    await svc.saveClient({ id, full_name: `Cliente Renomeado ${suffix}`, cpf, phone: "98212-2874" }, ADMIN);
    const { data } = await db.from("customers").select("full_name, address").eq("id", id).single();
    expect(data!.full_name).toBe(`Cliente Renomeado ${suffix}`);
    expect(data!.address).toBeNull(); // campo não enviado é limpo, não mantido às escondidas

    const { data: log } = await db.from("audit_log").select("action, meta")
      .eq("entity_id", id).eq("action", "customer.update")
      .gte("created_at", new Date(antes - 5000).toISOString()).order("created_at", { ascending: false }).limit(1);
    const mudou = (log?.[0]?.meta as { mudou?: Record<string, unknown> })?.mudou ?? {};
    expect(Object.keys(mudou)).toContain("full_name");
    expect(Object.keys(mudou)).not.toContain("cpf"); // não mudou, não entra no log
  });

  it("mantém o mesmo CPF no próprio cliente sem acusar duplicidade", async () => {
    await expect(svc.saveClient({ id, full_name: `Cliente Mesmo CPF ${suffix}`, cpf }, ADMIN)).resolves.toBe(id);
  });

  it("valida o CNPJ da fonte pagadora e guarda a renda", async () => {
    const { isValidCNPJ } = await import("@/lib/utils/mask");
    expect(isValidCNPJ("11.222.333/0001-81")).toBe(true);
    expect(isValidCNPJ("11.222.333/0001-80")).toBe(false);
    expect(isValidCNPJ("11111111111111")).toBe(false);

    await expect(svc.saveClient({ id, full_name: `X ${suffix}`, income_cnpj: "11.222.333/0001-80" }, ADMIN))
      .rejects.toThrow(/CNPJ inválido/);
    await expect(svc.saveClient({ id, full_name: `X ${suffix}`, employment_months: 2000 }, ADMIN))
      .rejects.toThrow(/fora do razoável/);

    await svc.saveClient({
      id, full_name: `Cliente Renda ${suffix}`, cpf,
      income_source: "pj", income_cnpj: "11.222.333/0001-81", income_company: "Empresa Teste ME",
      employment_months: 30, gross_income_cents: 850000,
    }, ADMIN);
    const { data } = await db.from("customers")
      .select("income_source, income_cnpj, income_company, employment_months, gross_income_cents, income_updated_at")
      .eq("id", id).single();
    expect(data!.income_source).toBe("pj");
    expect(data!.income_cnpj).toBe("11222333000181"); // só dígitos
    expect(data!.gross_income_cents).toBe(850000);
    expect(data!.employment_months).toBe(30);
    expect(data!.income_updated_at).toBeTruthy();
  });

  it("conta quem está sem renda declarada", async () => {
    const saude = await svc.clientsHealth();
    expect(saude.sem_renda).toBeGreaterThan(0); // a carteira importada não tem renda
    const semRenda = await svc.listClients({ pendencia: "renda" });
    expect(semRenda.some((r) => r.id === id)).toBe(false); // este já declarou
  });

  it("aponta o agente responsável quando o cliente não veio pelo link", async () => {
    const agentes = await svc.activeAgents();
    expect(agentes.length).toBeGreaterThan(0);
    const a1 = agentes[0];

    expect(await svc.clientAgent(id)).toBeNull();
    await svc.saveClient({ id, full_name: `Cliente Agente ${suffix}`, cpf, agent_id: a1.id }, ADMIN);
    const vinc = await svc.clientAgent(id);
    expect(vinc!.agent_id).toBe(a1.id);
    expect(vinc!.full_name).toBe(a1.full_name);

    // trocar não pode deixar duas linhas para o mesmo cliente
    const a2 = agentes[1] ?? a1;
    await svc.saveClient({ id, full_name: `Cliente Agente ${suffix}`, cpf, agent_id: a2.id }, ADMIN);
    const { data: linhas } = await db.from("agent_customers").select("agent_id").eq("customer_id", id);
    expect(linhas!.length).toBe(1);
    expect(linhas![0].agent_id).toBe(a2.id);

    // e dá para desvincular
    await svc.saveClient({ id, full_name: `Cliente Agente ${suffix}`, cpf, agent_id: null }, ADMIN);
    expect(await svc.clientAgent(id)).toBeNull();
  });

  it("não mexe na indicação quando o campo nem vem no formulário", async () => {
    const agentes = await svc.activeAgents();
    await svc.saveClient({ id, full_name: `Cliente X ${suffix}`, cpf, agent_id: agentes[0].id }, ADMIN);
    await svc.saveClient({ id, full_name: `Cliente Y ${suffix}`, cpf }, ADMIN); // sem agent_id
    expect((await svc.clientAgent(id))?.agent_id).toBe(agentes[0].id);
    await svc.saveClient({ id, full_name: `Cliente Z ${suffix}`, cpf, agent_id: null }, ADMIN);
  });

  it("lista o cliente com o que falta no cadastro", async () => {
    const rows = await svc.listClients({ busca: suffix });
    const meu = rows.find((r) => r.id === id);
    expect(meu).toBeTruthy();
    expect(meu!.faltando).toContain("endereço");
    expect(meu!.faltando).not.toContain("CPF");
    expect(meu!.situacao).toBe("sem contrato");
  });

  it("o filtro por pendência devolve só quem tem aquela falta", async () => {
    const semEndereco = await svc.listClients({ pendencia: "endereco" });
    expect(semEndereco.some((r) => r.id === id)).toBe(true);
    const semCpf = await svc.listClients({ pendencia: "cpf" });
    expect(semCpf.some((r) => r.id === id)).toBe(false);
  });
});
