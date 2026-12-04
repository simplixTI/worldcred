"use client";
import Link from "next/link";
import { motion, useReducedMotion } from "motion/react";
import { formatBRL } from "@/lib/finance/money";
import { formatDateBR } from "@/lib/finance/dates";
import { CountUp } from "./motion";
import { CheckCircle2, AlertTriangle, CircleDollarSign, MinusCircle, Phone, PhoneOff } from "lucide-react";

const EASE = [0.16, 1, 0.3, 1] as const;

/**
 * Semáforo da carteira. Verde = em dia, vermelho = atrasado; o gestor bate o olho
 * e sabe onde mexer. Cada tom traz borda, fundo e ícone juntos, para não depender
 * só de cor (daltonismo) nem só de texto.
 */
export const TONE = {
  "em dia": {
    label: "Em dia",
    Icon: CheckCircle2,
    ring: "ring-green/35",
    bar: "bg-green",
    chip: "bg-green-soft text-green",
    tint: "bg-green-soft/40",
    num: "text-green",
  },
  atrasado: {
    label: "Atrasado",
    Icon: AlertTriangle,
    ring: "ring-danger/40",
    bar: "bg-danger",
    chip: "bg-danger-soft text-danger",
    tint: "bg-danger-soft/50",
    num: "text-danger",
  },
  quitado: {
    label: "Quitado",
    Icon: CircleDollarSign,
    ring: "ring-navy/20",
    bar: "bg-navy",
    chip: "bg-navy/10 text-navy",
    tint: "bg-navy/5",
    num: "text-navy",
  },
  "sem cobranca": {
    label: "Sem cobrança",
    Icon: MinusCircle,
    ring: "ring-line",
    bar: "bg-muted/50",
    chip: "bg-bg text-muted",
    tint: "bg-bg",
    num: "text-muted",
  },
} as const;

export type Situacao = keyof typeof TONE;

/** Painel de três estados no topo: quantos estão bem, quantos estão ruins. */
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
            initial={reduce ? false : { opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.4, ease: EASE, delay: i * 0.06 }}
          >
            <Link
              href={t.href}
              aria-current={t.ativo ? "true" : undefined}
              className={`card relative block overflow-hidden p-5 ring-1 transition-shadow hover:shadow-lg
                ${tone.ring} ${t.ativo ? tone.tint : ""}`}
            >
              <span className={`absolute left-0 top-0 h-full w-1.5 ${tone.bar}`} aria-hidden />
              <div className="flex items-start justify-between gap-3 pl-2">
                <div>
                  <span className={`badge ${tone.chip}`}>
                    <tone.Icon size={12} className="mr-1" />
                    {tone.label}
                  </span>
                  <div className={`mt-3 text-[28px] font-extrabold leading-none tabular-nums ${tone.num}`}>
                    <CountUp value={t.contratos} duration={0.5} />
                    <span className="ml-1.5 text-sm font-semibold text-muted">
                      {t.contratos === 1 ? "contrato" : "contratos"}
                    </span>
                  </div>
                  <div className="mt-1.5 text-sm font-bold text-navy tabular-nums">{formatBRL(t.cents)}</div>
                  <div className="mt-0.5 text-[11px] text-muted">{t.legenda}</div>
                </div>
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

/** Cartão por contrato. A cor é a mesma do semáforo, para ler a lista de longe. */
export function PortfolioCards({ rows }: { rows: CardRow[] }) {
  const reduce = useReducedMotion();
  return (
    <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
      {rows.map((r, i) => {
        const tone = TONE[r.situacao];
        const pct = r.parcelas > 0 ? Math.round((r.pagas / r.parcelas) * 100) : 0;
        return (
          <motion.div
            key={r.id}
            initial={reduce ? false : { opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.38, ease: EASE, delay: Math.min(i, 12) * 0.03 }}
          >
            <Link
              href={r.href}
              className={`card relative flex h-full flex-col overflow-hidden p-4 pl-5 ring-1 ${tone.ring}
                transition-all hover:-translate-y-0.5 hover:shadow-lg`}
            >
              <span className={`absolute left-0 top-0 h-full w-1.5 ${tone.bar}`} aria-hidden />

              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="truncate font-bold text-navy">{r.cliente}</div>
                  <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-muted">
                    <span className="font-mono">{r.number}</span>
                    <span aria-hidden>·</span>
                    <span>{r.kindLabel}</span>
                    {r.phone
                      ? <Phone size={11} className="text-green" aria-label="tem telefone" />
                      : <PhoneOff size={11} className="text-muted/60" aria-label="sem telefone" />}
                  </div>
                </div>
                <span className={`badge shrink-0 ${tone.chip}`}>
                  <tone.Icon size={12} className="mr-1" />
                  {r.situacao === "atrasado" && r.diasAtraso > 0 ? `${r.diasAtraso}d` : tone.label}
                </span>
              </div>

              <div className="mt-3 flex items-end justify-between gap-3">
                <div>
                  <div className="text-[10px] font-semibold uppercase tracking-[0.1em] text-muted">Saldo devedor</div>
                  <div className="text-xl font-extrabold tabular-nums text-navy">{formatBRL(r.saldo_devedor_cents)}</div>
                </div>
                {r.atraso_cents > 0 && (
                  <div className="text-right">
                    <div className="text-[10px] font-semibold uppercase tracking-[0.1em] text-danger">Em atraso</div>
                    <div className="text-base font-extrabold tabular-nums text-danger">{formatBRL(r.atraso_cents)}</div>
                  </div>
                )}
              </div>

              {r.parcelas > 0 && (
                <div className="mt-3">
                  <div className="flex justify-between text-[11px] text-muted">
                    <span>{r.pagas} de {r.parcelas} parcelas</span>
                    <span className="tabular-nums">{pct}%</span>
                  </div>
                  <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-bg">
                    <motion.div
                      className={`h-full rounded-full ${tone.bar}`}
                      initial={reduce ? false : { width: 0 }}
                      animate={{ width: `${pct}%` }}
                      transition={{ duration: 0.7, ease: EASE, delay: 0.1 }}
                    />
                  </div>
                </div>
              )}

              <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-line pt-2.5 text-[11px] text-muted">
                <span>{(Number(r.monthly_rate) * 100).toFixed(2).replace(".", ",")}% a.m.</span>
                {r.proximo_venc && (
                  <span className={r.situacao === "atrasado" ? "font-semibold text-danger" : ""}>
                    vence {formatDateBR(r.proximo_venc)}
                  </span>
                )}
                {r.responsible_name && <span className="ml-auto font-semibold text-navy/70">{r.responsible_name}</span>}
              </div>
            </Link>
          </motion.div>
        );
      })}
    </div>
  );
}
