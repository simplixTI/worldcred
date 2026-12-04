import "server-only";
import { adminClient, rpc } from "@/lib/supabase/admin";
import { cpfHash } from "./customers";
import { isValidCNPJ } from "@/lib/utils/mask";
import type { IncomeSource } from "./clients.types";

export { INCOME_SOURCE, SOURCES_COM_CNPJ, type IncomeSource } from "./clients.types";

/** Campos do cadastro que o admin mantém. O resto do cliente é consequência. */
export interface ClientFields {
  nickname: string | null;
  full_name: string;
  cpf: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  document_rg: string | null;
  income_source: IncomeSource | null;
  income_cnpj: string | null;
  income_company: string | null;
  employment_months: number | null;
  gross_income_cents: number | null;
}

export interface ClientRow extends ClientFields {
  id: string;
  origin: string;
  user_id: string | null;
  created_at: string;
  contratos: number;
  saldo_devedor_cents: number;
  atraso_cents: number;
  atrasados: number;
  recebido_cents: number;
  responsaveis: string[];
  situacao: "atrasado" | "em dia" | "quitado" | "sem contrato";
  /** Campos do cadastro que ainda faltam — é o que a operação precisa correr atrás. */
  faltando: string[];
}

const digits = (s: string | null | undefined) => (s ?? "").replace(/\D/g, "");

/** Telefone solto da planilha vira E.164; sem DDD assume 21, que é a praça da operação. */
export function normalizePhone(raw: string | null | undefined): string | null {
  const d = digits(raw);
  if (!d) return null;
  if (d.length >= 12) return `+${d}`;
  if (d.length === 10 || d.length === 11) return `+55${d}`;
  if (d.length === 8 || d.length === 9) return `+5521${d}`;
  return null;
}

/** Validação de CPF pelos dois dígitos verificadores. */
export function isValidCPF(raw: string): boolean {
  const c = digits(raw);
  if (c.length !== 11 || /^(\d)\1{10}$/.test(c)) return false;
  const dv = (len: number) => {
    let soma = 0;
    for (let i = 0; i < len; i++) soma += Number(c[i]) * (len + 1 - i);
    const r = (soma * 10) % 11;
    return r === 10 ? 0 : r;
  };
  return dv(9) === Number(c[9]) && dv(10) === Number(c[10]);
}

function faltas(c: ClientFields): string[] {
  const f: string[] = [];
  if (!c.cpf) f.push("CPF");
  if (!c.phone) f.push("telefone");
  if (!c.full_name || c.full_name === c.nickname) f.push("nome completo");
  if (!c.address) f.push("endereço");
  if (!c.income_source || !c.gross_income_cents) f.push("renda");
  return f;
}

export interface ClientFilters {
  busca?: string;
  pendencia?: "cpf" | "telefone" | "nome" | "endereco" | "renda" | "qualquer";
  situacao?: string;
  responsavel?: string;
}

/** Lista de clientes com o que eles devem e o que falta no cadastro. */
export async function listClients(f: ClientFilters = {}): Promise<ClientRow[]> {
  const db = adminClient();
  let q = db.from("customers")
    .select("id, nickname, full_name, cpf, phone, email, address, document_rg, origin, user_id, created_at, income_source, income_cnpj, income_company, employment_months, gross_income_cents")
    .order("nickname", { nullsFirst: false });
  if (f.busca) {
    const t = f.busca.trim();
    const d = digits(t);
    const ors = [`nickname.ilike.%${t}%`, `full_name.ilike.%${t}%`];
    if (d) ors.push(`cpf.ilike.%${d}%`, `phone.ilike.%${d}%`);
    q = q.or(ors.join(","));
  }
  const { data, error } = await q;
  if (error) throw new Error(error.message);

  const { data: carteira } = await db.from("portfolio_overview")
    .select("customer_id, saldo_devedor_cents, atraso_cents, recebido_cents, situacao, responsible_name");

  const porCliente = new Map<string, typeof carteira>();
  for (const c of carteira ?? []) {
    const arr = porCliente.get(c.customer_id) ?? [];
    arr.push(c);
    porCliente.set(c.customer_id, arr as typeof carteira);
  }

  let rows: ClientRow[] = (data ?? []).map((c) => {
    const ctr = porCliente.get(c.id) ?? [];
    const atrasados = ctr.filter((x) => x.situacao === "atrasado").length;
    const abertos = ctr.filter((x) => x.situacao !== "quitado").length;
    return {
      ...(c as ClientFields),
      id: c.id,
      origin: c.origin,
      user_id: c.user_id,
      created_at: c.created_at,
      contratos: ctr.length,
      saldo_devedor_cents: ctr.reduce((s, x) => s + Number(x.saldo_devedor_cents), 0),
      atraso_cents: ctr.reduce((s, x) => s + Number(x.atraso_cents), 0),
      atrasados,
      recebido_cents: ctr.reduce((s, x) => s + Number(x.recebido_cents), 0),
      responsaveis: [...new Set(ctr.map((x) => x.responsible_name).filter(Boolean) as string[])],
      situacao: ctr.length === 0 ? "sem contrato" : atrasados > 0 ? "atrasado" : abertos > 0 ? "em dia" : "quitado",
      faltando: faltas(c as ClientFields),
    };
  });

  if (f.situacao) rows = rows.filter((r) => r.situacao === f.situacao);
  if (f.responsavel) rows = rows.filter((r) => r.responsaveis.includes(f.responsavel!));
  if (f.pendencia) {
    const alvo: Record<string, string> = {
      cpf: "CPF", telefone: "telefone", nome: "nome completo", endereco: "endereço", renda: "renda",
    };
    const campo = alvo[f.pendencia];
    rows = rows.filter((r) => (campo ? r.faltando.includes(campo) : r.faltando.length > 0));
  }
  return rows.sort((a, b) => b.saldo_devedor_cents - a.saldo_devedor_cents);
}

export async function getClient(id: string) {
  const db = adminClient();
  const [{ data: c }, { data: contratos }, { data: brutos }] = await Promise.all([
    db.from("customers").select("*").eq("id", id).maybeSingle(),
    db.from("portfolio_overview").select("*").eq("customer_id", id).order("saldo_devedor_cents", { ascending: false }),
    db.from("contracts").select("accepted_at, conditions").eq("customer_id", id),
  ]);
  if (!c) return null;

  // "Cliente desde" é quando a relação começou, não quando a linha entrou no banco:
  // para quem veio da planilha isso é o primeiro movimento da ficha.
  let desde: string = c.created_at;
  for (const ct of brutos ?? []) {
    if (ct.accepted_at && ct.accepted_at < desde) desde = ct.accepted_at;
    const movs = ((ct.conditions ?? {}) as { movimentos?: { aquisicao: string | null }[] }).movimentos ?? [];
    for (const m of movs) {
      if (m.aquisicao && m.aquisicao < desde.slice(0, 10)) desde = m.aquisicao;
    }
  }

  const agente = await clientAgent(id);
  return { cliente: c, contratos: contratos ?? [], faltando: faltas(c as ClientFields), desde, agente };
}

export interface SaveClientInput extends Partial<ClientFields> {
  id?: string;
  /** Agente responsável. "" desvincula; undefined deixa como está. */
  agent_id?: string | null;
}

/** Agentes ativos, para escolher quem responde pelo cliente. */
export async function activeAgents() {
  const { data } = await adminClient().from("profiles")
    .select("id, full_name, referral_code")
    .eq("role", "agent").eq("active", true).order("full_name");
  return (data ?? []) as { id: string; full_name: string; referral_code: string | null }[];
}

/** Quem indicou este cliente, se alguém. */
export async function clientAgent(customerId: string) {
  const { data } = await adminClient().from("agent_customers")
    .select("agent_id, created_at, profiles:agent_id(full_name, referral_code)")
    .eq("customer_id", customerId).maybeSingle();
  if (!data) return null;
  const perfil = data.profiles as unknown as { full_name: string; referral_code: string | null } | null;
  return {
    agent_id: data.agent_id as string,
    full_name: perfil?.full_name ?? "—",
    referral_code: perfil?.referral_code ?? null,
    desde: data.created_at as string,
  };
}

/**
 * Vincula o cliente a um agente, ou desvincula com null. A tabela tem uma linha
 * por par, então trocar é apagar a anterior e inserir a nova.
 */
async function setAgent(customerId: string, agentId: string | null, actor: string) {
  const db = adminClient();
  const atual = await clientAgent(customerId);
  if ((atual?.agent_id ?? null) === agentId) return;
  await db.from("agent_customers").delete().eq("customer_id", customerId);
  if (agentId) {
    const { error } = await db.from("agent_customers").insert({ customer_id: customerId, agent_id: agentId });
    if (error) throw new Error(`Não foi possível vincular o agente: ${error.message}`);
  }
  await rpc("wc_audit", {
    p_action: "customer.agent", p_entity: "customers", p_entity_id: customerId,
    p_meta: { por: actor, de: atual?.agent_id ?? null, para: agentId },
  }).catch(() => {});
}

/**
 * Grava o cadastro. O CPF é o único campo que precisa bater: ele identifica a
 * pessoa e alimenta o cpf_hash, usado para não duplicar cliente.
 */
export async function saveClient(input: SaveClientInput, actor: string): Promise<string> {
  const db = adminClient();
  const nome = (input.full_name ?? "").trim();
  if (!nome) throw new Error("O nome é obrigatório.");

  const cpf = digits(input.cpf) || null;
  if (cpf && !isValidCPF(cpf)) throw new Error("CPF inválido: confira os dígitos.");

  if (cpf) {
    const { data: dono } = await db.from("customers").select("id, nickname, full_name")
      .eq("cpf_hash", cpfHash(cpf)).maybeSingle();
    if (dono && dono.id !== input.id) {
      throw new Error(`Este CPF já é de ${dono.nickname || dono.full_name}.`);
    }
  }

  const cnpj = digits(input.income_cnpj) || null;
  if (cnpj && !isValidCNPJ(cnpj)) throw new Error("CNPJ inválido: confira os dígitos.");
  const meses = input.employment_months ?? null;
  if (meses !== null && (meses < 0 || meses > 960)) throw new Error("Tempo de trabalho fora do razoável.");
  const renda = input.gross_income_cents ?? null;
  if (renda !== null && renda < 0) throw new Error("A renda não pode ser negativa.");

  const temRenda = Boolean(input.income_source || cnpj || meses !== null || renda !== null);
  const campos = {
    nickname: input.nickname?.trim() || null,
    full_name: nome,
    cpf,
    cpf_hash: cpf ? cpfHash(cpf) : null,
    phone: normalizePhone(input.phone),
    email: input.email?.trim() || null,
    address: input.address?.trim() || null,
    document_rg: input.document_rg?.trim() || null,
    income_source: input.income_source || null,
    income_cnpj: cnpj,
    income_company: input.income_company?.trim() || null,
    employment_months: meses,
    gross_income_cents: renda,
    // a data só avança quando a renda é informada: renda velha não decide crédito novo
    ...(temRenda ? { income_updated_at: new Date().toISOString() } : {}),
    updated_at: new Date().toISOString(),
  };

  if (input.id) {
    const { data: antes } = await db.from("customers").select("*").eq("id", input.id).maybeSingle();
    if (!antes) throw new Error("Cliente não encontrado.");
    const { error } = await db.from("customers").update(campos).eq("id", input.id);
    if (error) throw new Error(error.message);
    // guarda só o que mudou: o log de auditoria não é lugar de cópia do cadastro
    const mudou = Object.fromEntries(
      Object.entries(campos).filter(([k, v]) => k !== "updated_at" && antes[k] !== v)
        .map(([k, v]) => [k, { de: antes[k], para: v }]),
    );
    await rpc("wc_audit", {
      p_action: "customer.update", p_entity: "customers", p_entity_id: input.id,
      p_meta: { por: actor, mudou },
    }).catch(() => {});
    if (input.agent_id !== undefined) await setAgent(input.id, input.agent_id || null, actor);
    return input.id;
  }

  const { data, error } = await db.from("customers")
    .insert({ ...campos, origin: "sistema", created_by: actor })
    .select("id").single();
  if (error) throw new Error(error.message);
  await rpc("wc_audit", {
    p_action: "customer.create", p_entity: "customers", p_entity_id: data.id, p_meta: { por: actor },
  }).catch(() => {});
  if (input.agent_id) await setAgent(data.id, input.agent_id, actor);
  return data.id;
}

/** Quanto do cadastro está preenchido, para o painel mostrar o que falta correr atrás. */
export async function clientsHealth() {
  const rows = await listClients();
  const total = rows.length || 1;
  const conta = (campo: string) => rows.filter((r) => r.faltando.includes(campo)).length;
  return {
    total: rows.length,
    completos: rows.filter((r) => r.faltando.length === 0).length,
    sem_cpf: conta("CPF"),
    sem_telefone: conta("telefone"),
    sem_nome: conta("nome completo"),
    sem_endereco: conta("endereço"),
    sem_renda: conta("renda"),
    pct_completo: Math.round((rows.filter((r) => r.faltando.length === 0).length / total) * 100),
  };
}
