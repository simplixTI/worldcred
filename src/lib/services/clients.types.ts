/**
 * Tipos e rótulos do cadastro de clientes, compartilhados entre servidor e tela.
 * Fica fora de clients.ts porque aquele módulo é "server-only" e o formulário é
 * um Client Component — importar de lá levaria o cliente do Supabase para o
 * navegador.
 */
export type IncomeSource = "clt" | "pj" | "autonomo" | "empresario" | "aposentado" | "outro";

/** De onde vem o dinheiro do cliente. PJ vem primeiro porque é o foco do produto. */
export const INCOME_SOURCE: Record<IncomeSource, string> = {
  pj: "PJ · presta serviço por CNPJ",
  empresario: "Empresário · sócio de empresa",
  clt: "CLT · carteira assinada",
  autonomo: "Autônomo · sem vínculo",
  aposentado: "Aposentado ou pensionista",
  outro: "Outra fonte",
};

/** Fontes em que o CNPJ da empresa é o dado central da análise. */
export const SOURCES_COM_CNPJ: IncomeSource[] = ["pj", "empresario", "clt"];
