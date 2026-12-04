import "server-only";
import { adminClient, rpc } from "@/lib/supabase/admin";
import { planBoth, planAmortization, type AmortizeMode, type AmortizePlan } from "@/lib/finance/amortize";

export type { AmortizeMode, AmortizePlan };

export interface ExcedenteContexto {
  contractId: string;
  kind: string;
  monthlyRate: string;
  saldoCents: number;
  /** Parcelas que ainda faltam depois desta, se nada mudasse. */
  prazoRestante: number;
  parcelaAtualCents: number;
  /** Número da parcela que originou o pagamento; ela não é tocada pela troca. */
  numero: number;
  /** Vencimentos das parcelas futuras, na ordem. O calendário não muda ao amortizar. */
  vencimentosFuturos: string[];
  /** Rolagem de juros não tem cronograma a refazer; o modo não se aplica. */
  semCronograma: boolean;
}

/**
 * Lê o contrato para saber o que fazer com um excedente: saldo de hoje, quantas
 * parcelas sobram depois da que está sendo baixada e qual é a parcela corrente.
 */
export async function contextoDoExcedente(installmentId: string): Promise<ExcedenteContexto | null> {
  const db = adminClient();
  const { data: i } = await db.from("installments")
    .select("id, number, amount_cents, due_date, contract_id, contracts(id, kind, monthly_rate, outstanding_cents)")
    .eq("id", installmentId).maybeSingle();
  if (!i) return null;
  const c = i.contracts as unknown as {
    id: string; kind: string; monthly_rate: string; outstanding_cents: number | null;
  };

  // futuras = abertas depois desta; são elas que o novo cronograma substitui
  const { data: futuras } = await db.from("installments")
    .select("number, due_date")
    .eq("contract_id", c.id).in("status", ["open", "partial"]).gt("number", i.number)
    .order("number");

  return {
    contractId: c.id,
    kind: c.kind,
    monthlyRate: String(c.monthly_rate),
    saldoCents: Number(c.outstanding_cents ?? 0),
    prazoRestante: (futuras ?? []).length,
    parcelaAtualCents: Number(i.amount_cents),
    numero: Number(i.number),
    vencimentosFuturos: (futuras ?? []).map((f) => f.due_date as string),
    semCronograma: c.kind === "juros",
  };
}

export interface PreviewExcedente {
  contexto: ExcedenteContexto;
  /** Quanto do pagamento sobra depois de quitar a parcela. */
  excedente_cents: number;
  planos: Record<AmortizeMode, AmortizePlan> | null;
  /** Por que não dá para amortizar, quando for o caso. */
  impedimento: string | null;
}

export async function previewExcedente(installmentId: string, excedenteCents: number): Promise<PreviewExcedente | null> {
  const contexto = await contextoDoExcedente(installmentId);
  if (!contexto) return null;

  if (excedenteCents <= 0) return { contexto, excedente_cents: 0, planos: null, impedimento: null };
  if (contexto.saldoCents <= 0) {
    return { contexto, excedente_cents: excedenteCents, planos: null, impedimento: "Este contrato não tem saldo devedor registrado." };
  }
  if (excedenteCents > contexto.saldoCents) {
    return {
      contexto, excedente_cents: excedenteCents, planos: null,
      impedimento: `O excedente passa do saldo devedor de ${(contexto.saldoCents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}.`,
    };
  }
  if (contexto.semCronograma) {
    // rolagem: abate o principal e a próxima cobrança de juros já sai menor
    return { contexto, excedente_cents: excedenteCents, planos: null, impedimento: null };
  }
  if (contexto.prazoRestante === 0) {
    return { contexto, excedente_cents: excedenteCents, planos: null, impedimento: "Não há parcelas futuras para refazer." };
  }

  return {
    contexto,
    excedente_cents: excedenteCents,
    planos: planBoth({
      saldoCents: contexto.saldoCents,
      excedenteCents,
      monthlyRate: contexto.monthlyRate,
      prazoRestante: contexto.prazoRestante,
      parcelaAtualCents: contexto.parcelaAtualCents,
    }),
    impedimento: null,
  };
}

/**
 * Aplica o excedente: abate o principal e regrava as parcelas futuras.
 * A parcela que originou o pagamento é baixada antes, por wc_manual_settle.
 */
export async function aplicarAmortizacao(
  installmentId: string,
  excedenteCents: number,
  mode: AmortizeMode,
  paidAt: string,
  note: string,
  actor: string,
) {
  const ctx = await contextoDoExcedente(installmentId);
  if (!ctx) throw new Error("Parcela não encontrada.");
  if (excedenteCents <= 0) throw new Error("Nada a amortizar.");
  if (excedenteCents > ctx.saldoCents) throw new Error("O excedente passa do saldo devedor.");

  let rows: { due_date: string; amount_cents: number; principal_cents: number; interest_cents: number }[] = [];

  if (!ctx.semCronograma && ctx.prazoRestante > 0) {
    const plano = planAmortization({
      saldoCents: ctx.saldoCents,
      excedenteCents,
      monthlyRate: ctx.monthlyRate,
      prazoRestante: ctx.prazoRestante,
      parcelaAtualCents: ctx.parcelaAtualCents,
    }, mode);
    // O calendário não muda: as parcelas refeitas herdam as datas que já existiam.
    // Como encurtar e reduzir nunca geram mais parcelas do que havia, sobra data.
    rows = plano.installments.map((p, k) => ({
      due_date: ctx.vencimentosFuturos[k],
      amount_cents: p.amount_cents,
      principal_cents: p.principal_cents,
      interest_cents: p.interest_cents,
    }));
  }

  return rpc<{ outcome: string; saldo_cents: number; parcelas_novas: number; parcelas_removidas: number }>(
    "wc_amortize_contract",
    {
      p_contract: ctx.contractId,
      p_amount_cents: excedenteCents,
      p_mode: mode,
      p_rows: rows,
      p_from_number: ctx.numero,
      p_actor: actor,
      p_note: note || "amortização de principal",
      p_paid_at: `${paidAt}T12:00:00-03:00`,
    },
  );
}
