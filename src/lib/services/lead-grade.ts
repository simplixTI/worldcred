import type { IncomeSource } from "./clients.types";

/**
 * Leitura do lead em quatro faixas.
 *
 * Verde e azul medem previsibilidade da renda: CLT com tempo de casa é o que
 * menos surpreende. Vermelho não mede qualidade — mede falta de agente, que é
 * trabalho nosso parado. Por isso o cartão vermelho também mostra a faixa que o
 * lead teria depois de atribuído: dá para ver a urgência e a qualidade juntas,
 * sem confundir "lead ruim" com "lead sem dono".
 */
export type LeadGrade = "verde" | "azul" | "amarelo" | "vermelho";

export interface GradeInput {
  income_source: IncomeSource | string | null;
  employment_months: number | null;
  agent_id: string | null;
}

export interface GradeResult {
  grade: LeadGrade;
  /** Faixa pela renda, ignorando o agente. É o que o vermelho vira ao ser atribuído. */
  qualidade: Exclude<LeadGrade, "vermelho">;
  motivo: string;
}

const anos = (meses: number) => {
  const a = Math.floor(meses / 12);
  return a >= 1 ? `${a} ano${a > 1 ? "s" : ""}` : `${meses} ${meses === 1 ? "mês" : "meses"}`;
};

/** Faixa pela renda apenas. CLT com menos de um ano cai em amarelo junto com os demais. */
export function qualidadeDaRenda(e: Pick<GradeInput, "income_source" | "employment_months">): {
  faixa: Exclude<LeadGrade, "vermelho">;
  motivo: string;
} {
  const clt = e.income_source === "clt";
  const meses = e.employment_months ?? 0;
  if (!e.income_source) return { faixa: "amarelo", motivo: "renda não informada" };
  if (clt && meses >= 24) return { faixa: "verde", motivo: `CLT há ${anos(meses)}` };
  if (clt && meses >= 12) return { faixa: "azul", motivo: `CLT há ${anos(meses)}` };
  if (clt) return { faixa: "amarelo", motivo: `CLT há ${anos(meses)}, menos de 1 ano` };
  return { faixa: "amarelo", motivo: "renda fora de CLT" };
}

export function gradeLead(e: GradeInput): GradeResult {
  const { faixa, motivo } = qualidadeDaRenda(e);
  if (!e.agent_id) {
    return { grade: "vermelho", qualidade: faixa, motivo: "sem agente apontado" };
  }
  return { grade: faixa, qualidade: faixa, motivo };
}

export const GRADE_LABEL: Record<LeadGrade, string> = {
  verde: "CLT com 2 anos ou mais",
  azul: "CLT com 1 ano ou mais",
  amarelo: "Fora de CLT ou recém-admitido",
  vermelho: "Sem agente apontado",
};

export const GRADE_ORDEM: LeadGrade[] = ["vermelho", "verde", "azul", "amarelo"];
