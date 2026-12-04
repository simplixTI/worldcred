import { CheckCircle2, AlertTriangle, CircleDollarSign, MinusCircle, Clock } from "lucide-react";

/**
 * Semáforo da carteira: verde em dia, amarelo a vencer, vermelho atrasado.
 * O amarelo é o que torna o painel útil — é o único estado em que ainda dá para
 * agir antes de virar vermelho. Cor nunca vem sozinha: sempre com ícone e
 * palavra, para ler impresso e sem depender de distinguir verde de vermelho.
 *
 * Fica fora do módulo "use client" de propósito: um Server Component que importa
 * de um módulo de cliente recebe uma referência, não o objeto, e a busca por
 * chave devolve undefined. A tela do contrato quebrava exatamente por isso.
 */
export const TONE = {
  "em dia": {
    label: "Em dia",
    Icon: CheckCircle2,
    ring: "ring-green/30",
    band: "bg-green-soft text-green",
    bar: "bg-green",
    chip: "bg-green-soft text-green",
    valor: "text-navy",
  },
  "a vencer": {
    label: "A vencer",
    Icon: Clock,
    ring: "ring-warn/40",
    band: "bg-warn-soft text-warn",
    bar: "bg-warn",
    chip: "bg-warn-soft text-warn",
    valor: "text-navy",
  },
  atrasado: {
    label: "Atrasado",
    Icon: AlertTriangle,
    ring: "ring-danger/40",
    band: "bg-danger-soft text-danger",
    bar: "bg-danger",
    chip: "bg-danger-soft text-danger",
    valor: "text-danger",
  },
  quitado: {
    label: "Quitado",
    Icon: CircleDollarSign,
    ring: "ring-navy/15",
    band: "bg-navy/8 text-navy",
    bar: "bg-navy",
    chip: "bg-navy/10 text-navy",
    valor: "text-navy",
  },
  "sem cobranca": {
    label: "Sem cobrança",
    Icon: MinusCircle,
    ring: "ring-line",
    band: "bg-bg text-muted",
    bar: "bg-muted/50",
    chip: "bg-bg text-muted",
    valor: "text-muted",
  },
} as const;

export type Situacao = keyof typeof TONE;

/** Rótulo compartilhado dos títulos de campo, para a tipografia não divergir. */
export const ROTULO = "text-[11px] font-semibold uppercase tracking-[0.1em]";
