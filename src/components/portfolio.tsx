"use client";
import Link from "next/link";
import { motion, useReducedMotion } from "motion/react";
import { formatBRL } from "@/lib/finance/money";
import { formatDateBR } from "@/lib/finance/dates";
import { CountUp } from "./motion";
import { CheckCircle2, AlertTriangle, CircleDollarSign, MinusCircle, PhoneOff } from "lucide-react";

const EASE = [0.16, 1, 0.3, 1] as const;

/**
 * Semáforo da carteira. Verde = em dia, vermelho = atrasado; o gestor bate o olho
 * e sabe onde mexer. A cor vem numa faixa no topo do cartão, de largura inteira:
 * uma tarja lateral competia com o conteúdo e era o que cortava os valores.
 * Cor nunca vem sozinha — sempre com ícone e palavra, para ler impresso e sem
 * depender de distinguir verde de vermelho.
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

const ROTULO = "text-[11px] font-semibold uppercase tracking-[0.1em]";

/** Os três estados no topo: quantos estão bem, quantos estão ruins, quanto pesa cada um. */
export function SituacaoTiles({ tiles }: {
  tiles: { situacao: Situacao; contratos: number; cents: number; href: string; ativo: boolean; legenda: string }[];
}) {
  const reduce = useReducedMotion();
  return (
    <div className="grid gap-3 sm:grid-cols-3">
      {tiles.map((t, i) => {
        const tone = TONE[t.situacao];
        return (
          <motion.div
            key={t.situacao}
            initial={reduce ? false : { opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.35, ease: EASE, delay: i * 0.05 }}
          >
            <Link
              href={t.href}
              aria-current={t.ativo ? "true" : undefined}
              className={`card block overflow-hidden ring-1 transition-shadow hover:shadow-lg
                ${tone.ring} ${t.ativo ? "shadow-lg" : ""}`}
            >
              <div className={`flex items-center justify-between gap-2 px-4 py-2.5 ${tone.band}`}>
                <span className={`flex items-center gap-1.5 ${ROTULO}`}>
                  <tone.Icon size={14} />
                  {tone.label}
                </span>
                <span className="text-sm font-extrabold tabular-nums">
                  <CountUp value={t.contratos} duration={0.5} />
                  <span className="ml-1 text-[11px] font-semibold opacity-75">
                    {t.contratos === 1 ? "contrato" : "contratos"}
                  </span>
                </span>
              </div>
              <div className="@container px-4 py-4">
                <div className={`text-[clamp(1.375rem,11cqw,2.5rem)] font-extrabold leading-none tabular-nums ${tone.valor}`}>
                  {formatBRL(t.cents)}
                </div>
                <div className="mt-1.5 text-xs text-muted">{t.legenda}</div>
              </div>
            </Link>
          </motion.div>
        );
      })}
    </div>
  );
}

export interface CardRow {
  id: string;
  number: string;
  cliente: string;
  kind: string;
  kindLabel: string;
  situacao: Situacao;
  saldo_devedor_cents: number;
  atraso_cents: number;
  aberto_cents: number;
  atrasadas: number;
  pagas: number;
  parcelas: number;
  proximo_venc: string | null;
  diasAtraso: number;
  monthly_rate: string;
  responsible_name: string | null;
  phone: string | null;
  href: string;
}

/**
 * Cartão por contrato. Tudo empilhado em largura inteira: nome, saldo, atraso.
 * Nada de número ao lado de número disputando espaço — em R$ 150.000,00 x
 * R$ 100.000,00 um dos dois sempre perdia e era cortado pelo overflow do cartão.
 */
export function PortfolioCards({ rows }: { rows: CardRow[] }) {
  const reduce = useReducedMotion();
  return (
    <div className="grid gap-4 lg:grid-cols-2 2xl:grid-cols-3">
      {rows.map((r, i) => {
        const tone = TONE[r.situacao];
        const pct = r.parcelas > 0 ? Math.round((r.pagas / r.parcelas) * 100) : 0;
        return (
          <motion.div
            key={r.id}
            initial={reduce ? false : { opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.35, ease: EASE, delay: Math.min(i, 11) * 0.025 }}
          >
            <Link
              href={r.href}
              className={`card flex h-full flex-col overflow-hidden ring-1 ${tone.ring}
                transition-all hover:-translate-y-0.5 hover:shadow-xl`}
            >
              <div className={`flex items-center justify-between gap-2 px-4 py-2 ${tone.band}`}>
                <span className={`flex items-center gap-1.5 ${ROTULO}`}>
                  <tone.Icon size={13} />
                  {r.situacao === "atrasado" && r.diasAtraso > 0
                    ? `Atrasado ${r.diasAtraso} ${r.diasAtraso === 1 ? "dia" : "dias"}`
                    : tone.label}
                </span>
                <span className="font-mono text-[11px] opacity-70">{r.number}</span>
              </div>

              <div className="@container flex flex-1 flex-col gap-3.5 p-4">
                {/* O nome é o identificador da ficha: quebra em duas linhas em vez
                    de virar reticências, que apagavam quem é o cliente. */}
                <div>
                  <h3 className="text-pretty text-lg font-extrabold leading-tight text-navy 2xl:text-xl">
                    {r.cliente}
                  </h3>
                  <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted">
                    <span>{r.kindLabel}</span>
                    <span aria-hidden>·</span>
                    <span className="tabular-nums">{(Number(r.monthly_rate) * 100).toFixed(2).replace(".", ",")}% a.m.</span>
                    {!r.phone && (
                      <span className="inline-flex items-center gap-1 font-semibold text-danger">
                        <PhoneOff size={11} aria-hidden /> sem telefone
                      </span>
                    )}
                  </p>
                </div>

                <div>
                  <div className={`${ROTULO} text-muted`}>Saldo devedor</div>
                  <div className="mt-0.5 text-[clamp(1.25rem,12cqw,2.25rem)] font-extrabold leading-none tabular-nums text-navy">
                    {formatBRL(r.saldo_devedor_cents)}
                  </div>
                </div>

                {r.atraso_cents > 0 && (
                  <div className="rounded-xl bg-danger-soft px-3 py-2.5">
                    <div className={`${ROTULO} text-danger`}>Em atraso</div>
                    <div className="mt-0.5 text-[clamp(1.0625rem,9cqw,1.75rem)] font-extrabold leading-none tabular-nums text-danger">
                      {formatBRL(r.atraso_cents)}
                    </div>
                  </div>
                )}

                {r.parcelas > 0 && (
                  <div className="mt-auto">
                    <div className="flex justify-between text-xs text-muted">
                      <span><b className="font-bold text-navy tabular-nums">{r.pagas}</b> de {r.parcelas} parcelas</span>
                      <span className="tabular-nums">{pct}%</span>
                    </div>
                    <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-bg">
                      <motion.div
                        className={`h-full rounded-full ${tone.bar}`}
                        initial={reduce ? false : { width: 0 }}
                        animate={{ width: `${pct}%` }}
                        transition={{ duration: 0.6, ease: EASE, delay: 0.1 }}
                      />
                    </div>
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-t border-line pt-3 text-xs">
                  {r.proximo_venc ? (
                    <span className={r.situacao === "atrasado" ? "font-bold text-danger" : "text-muted"}>
                      vence {formatDateBR(r.proximo_venc)}
                    </span>
                  ) : <span className="text-muted">sem cobrança aberta</span>}
                  {r.responsible_name && (
                    <span className="font-semibold text-navy/70">{r.responsible_name}</span>
                  )}
                </div>
              </div>
            </Link>
          </motion.div>
        );
      })}
    </div>
  );
}
