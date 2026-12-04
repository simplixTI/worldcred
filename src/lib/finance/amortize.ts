import Decimal from "decimal.js";
import { buildSchedule, pricePayment, type ScheduleInstallment } from "./price";

/**
 * Amortização de principal com o excedente de um pagamento.
 *
 * O cliente pagou mais do que a parcela: a sobra abate o saldo devedor e o que
 * ainda não venceu é refeito com juros sobre um saldo menor. Duas formas de
 * "refazer para baixo", e elas dão resultados bem diferentes:
 *
 *   encurtar  mantém a parcela e tira meses do fim. É a que mais reduz juros.
 *   reduzir   mantém os meses e baixa a parcela. Alivia o fluxo do cliente.
 *
 * Quem decide é o admin na hora da baixa, caso a caso.
 */
export type AmortizeMode = "encurtar" | "reduzir";

export interface AmortizePlan {
  mode: AmortizeMode;
  /** Saldo devedor depois de abater o excedente. */
  novo_saldo_cents: number;
  /** Parcelas que passam a valer, numeradas a partir de `primeiro_numero`. */
  installments: ScheduleInstallment[];
  parcela_cents: number;
  ultima_parcela_cents: number;
  prazo_restante: number;
  juros_restante_cents: number;
  /** Quanto de juros o cliente deixa de pagar em relação a não amortizar. */
  economia_cents: number;
}

export interface AmortizeInput {
  /** Saldo devedor de principal antes de amortizar. */
  saldoCents: number;
  /** Excedente que vai abater o principal. */
  excedenteCents: number;
  monthlyRate: string;
  /** Quantas parcelas ainda faltam, se nada mudasse. */
  prazoRestante: number;
  /** Valor da parcela de hoje, usado como teto no modo encurtar. */
  parcelaAtualCents: number;
}

/** Juros total de um cronograma Price, sem amortização extra. */
function jurosDe(principalCents: number, rate: string, n: number): number {
  if (principalCents <= 0 || n <= 0) return 0;
  return buildSchedule({ principalCents, monthlyRate: rate, termMonths: n }).total_interest_cents;
}

/**
 * Menor prazo em que a parcela não passa da atual. É o "encurtar": o cliente
 * continua pagando o mesmo por mês e o contrato acaba antes.
 */
function menorPrazo(saldoCents: number, rate: string, tetoCents: number, maxN: number): number {
  const i = new Decimal(rate);
  const saldo = new Decimal(saldoCents).div(100);
  const teto = new Decimal(tetoCents).div(100);
  for (let n = 1; n <= maxN; n++) {
    if (pricePayment(saldo, i, n).lessThanOrEqualTo(teto)) return n;
  }
  return maxN;
}

export function planAmortization(input: AmortizeInput, mode: AmortizeMode): AmortizePlan {
  const { saldoCents, excedenteCents, monthlyRate, prazoRestante, parcelaAtualCents } = input;
  const novoSaldo = Math.max(0, saldoCents - excedenteCents);
  const jurosSemAmortizar = jurosDe(saldoCents, monthlyRate, prazoRestante);

  // Quitou tudo: não sobra parcela nenhuma.
  if (novoSaldo === 0) {
    return {
      mode, novo_saldo_cents: 0, installments: [],
      parcela_cents: 0, ultima_parcela_cents: 0, prazo_restante: 0,
      juros_restante_cents: 0, economia_cents: jurosSemAmortizar,
    };
  }

  const n = mode === "reduzir"
    ? prazoRestante
    : menorPrazo(novoSaldo, monthlyRate, parcelaAtualCents, prazoRestante);

  const s = buildSchedule({ principalCents: novoSaldo, monthlyRate, termMonths: n });
  return {
    mode,
    novo_saldo_cents: novoSaldo,
    installments: s.installments,
    parcela_cents: s.regular_installment_cents,
    ultima_parcela_cents: s.last_installment_cents,
    prazo_restante: n,
    juros_restante_cents: s.total_interest_cents,
    economia_cents: jurosSemAmortizar - s.total_interest_cents,
  };
}

/** Os dois planos lado a lado, que é o que a tela da baixa mostra. */
export function planBoth(input: AmortizeInput): Record<AmortizeMode, AmortizePlan> {
  return {
    encurtar: planAmortization(input, "encurtar"),
    reduzir: planAmortization(input, "reduzir"),
  };
}
