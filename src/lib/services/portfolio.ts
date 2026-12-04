import "server-only";
import { adminClient } from "@/lib/supabase/admin";
import { getSetting } from "./settings";

export type Situacao = "em dia" | "a vencer" | "atrasado" | "quitado" | "sem cobranca";
export type ContractKind = "parcela" | "juros" | "acordo" | "reativacao";

export const KIND_LABEL: Record<ContractKind, string> = {
  parcela: "Prestações",
  juros: "Rolagem de juros",
  acordo: "Acordo",
  reativacao: "Reativação",
};

/** O que cada modalidade significa na operação — vai no tooltip do painel. */
export const KIND_HINT: Record<ContractKind, string> = {
  parcela: "Tabela Price, parcela fixa com juros e amortização",
  juros: "Paga só o juros no mês; o principal fica em aberto sem prazo",
  acordo: "Abatimento fixo mensal, sem juros",
  reativacao: "Dívida renegociada em parcelas fixas, sem juros",
};

export interface PortfolioRow {
  id: string;
  number: string;
  kind: ContractKind;
  status: string;
  origin: string;
  responsible_name: string | null;
  partner_split: string | null;
  monthly_rate: string;
  principal_cents: number;
  saldo_devedor_cents: number;
  customer_id: string;
  cliente: string;
  phone: string | null;
  cpf: string | null;
  parcelas: number;
  pagas: number;
  atrasadas: number;
  atraso_cents: number;
  a_vencer: number;
  aberto_cents: number;
  recebido_cents: number;
  juros_recebido_cents: number;
  proximo_venc: string | null;
  dias_para_vencer: number | null;
  situacao: Situacao;
}

export interface PortfolioFilters {
  situacao?: string;
  kind?: string;
  responsavel?: string;
  origem?: string;
  busca?: string;
}

export async function listPortfolio(f: PortfolioFilters = {}) {
  let q = adminClient().from("portfolio_overview").select("*");
  if (f.situacao) q = q.eq("situacao", f.situacao);
  if (f.kind) q = q.eq("kind", f.kind);
  if (f.responsavel) q = q.eq("responsible_name", f.responsavel);
  if (f.origem) q = q.eq("origin", f.origem);
  if (f.busca) q = q.ilike("cliente", `%${f.busca}%`);
  const { data, error } = await q.order("saldo_devedor_cents", { ascending: false });
  if (error) throw new Error(error.message);
  return (data ?? []) as PortfolioRow[];
}

export interface PortfolioTotals {
  contratos: number;
  clientes: number;
  saldo_devedor_cents: number;
  aberto_cents: number;
  atraso_cents: number;
  recebido_cents: number;
  juros_recebido_cents: number;
  amortizado_cents: number;
  comissao_cents: number;
  comissao_rate: number;
  em_dia: number;
  a_vencer_alerta: number;
  atrasado: number;
  quitado: number;
  sem_cobranca: number;
}

/** Soma a carteira inteira; os filtros valem para as somas também. */
export async function portfolioTotals(f: PortfolioFilters = {}): Promise<PortfolioTotals> {
  const rows = await listPortfolio(f);
  const { rate_of_interest } = await getSetting<{ rate_of_interest: number }>("commission", { rate_of_interest: 0 });
  const t: PortfolioTotals = {
    contratos: rows.length,
    clientes: new Set(rows.map((r) => r.customer_id)).size,
    saldo_devedor_cents: 0,
    aberto_cents: 0,
    atraso_cents: 0,
    recebido_cents: 0,
    juros_recebido_cents: 0,
    amortizado_cents: 0,
    comissao_cents: 0,
    comissao_rate: Number(rate_of_interest) || 0,
    em_dia: 0,
    a_vencer_alerta: 0,
    atrasado: 0,
    quitado: 0,
    sem_cobranca: 0,
  };
  for (const r of rows) {
    t.saldo_devedor_cents += Number(r.saldo_devedor_cents);
    t.aberto_cents += Number(r.aberto_cents);
    t.atraso_cents += Number(r.atraso_cents);
    t.recebido_cents += Number(r.recebido_cents);
    t.juros_recebido_cents += Number(r.juros_recebido_cents);
    if (r.situacao === "em dia") t.em_dia++;
    else if (r.situacao === "a vencer") t.a_vencer_alerta++;
    else if (r.situacao === "atrasado") t.atrasado++;
    else if (r.situacao === "quitado") t.quitado++;
    else t.sem_cobranca++;
  }
  t.amortizado_cents = t.recebido_cents - t.juros_recebido_cents;
  t.comissao_cents = Math.floor(t.juros_recebido_cents * t.comissao_rate);
  return t;
}

export interface GroupRow {
  chave: string;
  contratos: number;
  saldo_devedor_cents: number;
  atraso_cents: number;
  juros_recebido_cents: number;
  atrasados: number;
}

/** Agrupa por responsável, modalidade ou rateio de sócios. */
export async function portfolioBy(
  campo: "responsible_name" | "kind" | "partner_split",
  f: PortfolioFilters = {},
): Promise<GroupRow[]> {
  const rows = await listPortfolio(f);
  const map = new Map<string, GroupRow>();
  for (const r of rows) {
    const chave = (r[campo] as string | null) || "(sem)";
    const g = map.get(chave) ?? {
      chave, contratos: 0, saldo_devedor_cents: 0, atraso_cents: 0, juros_recebido_cents: 0, atrasados: 0,
    };
    g.contratos++;
    g.saldo_devedor_cents += Number(r.saldo_devedor_cents);
    g.atraso_cents += Number(r.atraso_cents);
    g.juros_recebido_cents += Number(r.juros_recebido_cents);
    if (r.situacao === "atrasado") g.atrasados++;
    map.set(chave, g);
  }
  return [...map.values()].sort((a, b) => b.saldo_devedor_cents - a.saldo_devedor_cents);
}

export async function responsibleNames() {
  const { data } = await adminClient()
    .from("contracts")
    .select("responsible_name")
    .not("responsible_name", "is", null);
  return [...new Set((data ?? []).map((r) => r.responsible_name as string))].sort();
}
