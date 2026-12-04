"use client";
import Link from "next/link";
import { motion, useReducedMotion } from "motion/react";
import { formatBRL } from "@/lib/finance/money";
import { CountUp } from "./motion";

const EASE = [0.16, 1, 0.3, 1] as const;

export interface Segment { key: string; label: string; cents: number; href: string; tone: "danger" | "green" | "navy" | "muted" | "soft"; }

const TONE: Record<Segment["tone"], string> = { danger: "bg-danger", green: "bg-green-bright", navy: "bg-navy", muted: "bg-navy/40", soft: "bg-navy/15" };
const DOT: Record<Segment["tone"], string> = { danger: "bg-danger", green: "bg-green-bright", navy: "bg-navy", muted: "bg-navy/40", soft: "bg-navy/15" };

/** Linha do tempo dos recebíveis: barra proporcional (vencido → 7 → 15 → 30 → depois), clicável por faixa. */
export function ReceivablesBar({ segments }: { segments: Segment[] }) {
  const total = Math.max(segments.reduce((a, s) => a + s.cents, 0), 1);
  const reduce = useReducedMotion();
  return (
    <div>
      <div className="flex h-4 w-full overflow-hidden rounded-full bg-bg ring-1 ring-line" role="img" aria-label="Distribuição dos recebíveis por faixa de vencimento">
        {segments.map((s, i) => (
          <motion.div key={s.key} className={`${TONE[s.tone]} h-full`} initial={reduce ? false : { width: 0 }} animate={{ width: `${(s.cents / total) * 100}%` }} transition={{ duration: 0.8, ease: EASE, delay: i * 0.06 }} title={`${s.label}: ${formatBRL(s.cents)}`} />
        ))}
      </div>
      {/* Uma linha por faixa, não cinco colunas magras: a R$ 107.765,00 em peso
          extrabold não cabe em 1/5 do card e colidia com a vizinha. Em linha, os
          valores alinham à direita numa coluna só — é o que se lê de longe. */}
      <ul className="mt-4 divide-y divide-line">
        {segments.map((s) => {
          const pct = total > 1 ? Math.round((s.cents / total) * 100) : 0;
          const alerta = s.tone === "danger" && s.cents > 0;
          return (
            <li key={s.key}>
              <Link
                href={s.href}
                className="group grid grid-cols-[auto_1fr_auto] items-center gap-x-3 gap-y-1 rounded-xl px-2 py-3 transition-colors hover:bg-bg"
              >
                <span className={`h-2.5 w-2.5 rounded-full ${DOT[s.tone]}`} aria-hidden />
                <span className="min-w-0">
                  <span className={`block text-sm font-bold ${alerta ? "text-danger" : "text-navy"}`}>{s.label}</span>
                  <span className="block text-xs text-muted">
                    {pct}% da carteira
                    <span className="ml-1 inline-block opacity-0 transition-all group-hover:translate-x-0.5 group-hover:opacity-100">ver lista →</span>
                  </span>
                </span>
                <span className={`justify-self-end text-xl 2xl:text-2xl font-extrabold tabular-nums whitespace-nowrap ${alerta ? "text-danger" : "text-navy"}`}>
                  <CountUp value={s.cents} kind="brl" />
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** Dois números grandes lado a lado com a proporção entre eles. */
export function CashPair({ outCents, inCents, outHref, inHref }: { outCents: number; inCents: number; outHref: string; inHref: string }) {
  const total = Math.max(outCents + inCents, 1);
  const reduce = useReducedMotion();
  return (
    <div>
      {/* Empilha enquanto os dois valores não couberem lado a lado: em milhões,
          duas colunas de text-4xl tabular se encontram no meio. */}
      <div className="grid gap-5 sm:grid-cols-2 sm:gap-6">
        <Link href={outHref} className="group min-w-0">
          <span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-white/60">Principal desembolsado</span>
          <span className="mt-2 block text-[clamp(1.75rem,2.6vw,2.75rem)] font-extrabold leading-none tabular-nums text-white"><CountUp value={outCents} kind="brl" /></span>
          <span className="text-xs text-white/55 transition-colors group-hover:text-white/80">saiu via Pix no período →</span>
        </Link>
        <Link href={inHref} className="group min-w-0 sm:text-right">
          <span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-green-soft/80">Recebido</span>
          <span className="mt-2 block text-[clamp(1.75rem,2.6vw,2.75rem)] font-extrabold leading-none tabular-nums text-green-bright"><CountUp value={inCents} kind="brl" /></span>
          <span className="text-xs text-white/55 transition-colors group-hover:text-white/80">entrou em parcelas no período →</span>
        </Link>
      </div>
      <div className="mt-5 flex h-2 w-full overflow-hidden rounded-full bg-white/10">
        <motion.div className="h-full bg-white/70" initial={reduce ? false : { width: 0 }} animate={{ width: `${(outCents / total) * 100}%` }} transition={{ duration: 0.9, ease: EASE }} />
        <motion.div className="h-full bg-green-bright" initial={reduce ? false : { width: 0 }} animate={{ width: `${(inCents / total) * 100}%` }} transition={{ duration: 0.9, ease: EASE, delay: 0.1 }} />
      </div>
    </div>
  );
}

/** Proporção automática x humana com barra e percentual. */
export function AutomationStat({ autoCents, autoCount, human }: { autoCents: number; autoCount: number; human: number }) {
  const total = autoCount + human;
  const pct = total ? Math.round((autoCount / total) * 100) : 100;
  const reduce = useReducedMotion();
  return (
    <div>
      <div className="flex items-baseline justify-between">
        <span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted">Automação</span>
        <span className="text-2xl font-extrabold text-navy tabular-nums"><CountUp value={pct} />%</span>
      </div>
      <div className="mt-2 flex h-2 w-full overflow-hidden rounded-full bg-bg ring-1 ring-line">
        <motion.div className="h-full bg-green-bright" initial={reduce ? false : { width: 0 }} animate={{ width: `${pct}%` }} transition={{ duration: 0.8, ease: EASE }} />
      </div>
      <dl className="mt-3 grid grid-cols-2 gap-3 text-xs">
        <div><dt className="text-muted">Baixa automática</dt><dd className="font-bold text-navy tabular-nums">{formatBRL(autoCents)} <span className="font-normal text-muted">· {autoCount} pgto(s)</span></dd></div>
        <div><dt className="text-muted">Intervenções humanas</dt><dd className="font-bold text-navy tabular-nums">{human} <span className="font-normal text-muted">conciliações/casos</span></dd></div>
      </dl>
    </div>
  );
}
