"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { motion } from "motion/react";
import { formatBRL } from "@/lib/finance/money";
import { CountUp } from "./motion";
import { GRADE_LABEL, type LeadGrade } from "@/lib/services/lead-grade";
import { BadgeCheck, Briefcase, CircleAlert, Clock, UserX, Loader2 } from "lucide-react";

const EASE = [0.16, 1, 0.3, 1] as const;

/**
 * As quatro faixas do lead. O azul é o único tom fora do semáforo da carteira,
 * de propósito: ali verde/amarelo/vermelho falam de dinheiro vencido, aqui de
 * qualidade de renda, e o azul marca que a escala é outra.
 */
export const GRADE_TONE: Record<LeadGrade, {
  Icon: typeof BadgeCheck; ring: string; band: string; chip: string; ponto: string;
}> = {
  verde: {
    Icon: BadgeCheck, ring: "ring-green/35", band: "bg-green-soft text-green",
    chip: "bg-green-soft text-green", ponto: "bg-green",
  },
  azul: {
    Icon: Briefcase, ring: "ring-navy/25", band: "bg-navy/10 text-navy",
    chip: "bg-navy/10 text-navy", ponto: "bg-navy",
  },
  amarelo: {
    Icon: Clock, ring: "ring-warn/40", band: "bg-warn-soft text-warn",
    chip: "bg-warn-soft text-warn", ponto: "bg-warn",
  },
  vermelho: {
    Icon: UserX, ring: "ring-danger/45", band: "bg-danger-soft text-danger",
    chip: "bg-danger-soft text-danger", ponto: "bg-danger",
  },
};

export interface LeadCard {
  id: string;
  nome: string;
  cpf: string | null;
  telefone: string | null;
  email: string | null;
  valor_cents: number | null;
  prazo: number | null;
  origem: string | null;
  quando: string;
  status: string;
  grade: LeadGrade;
  qualidade: Exclude<LeadGrade, "vermelho">;
  motivo: string;
  rendaTexto: string | null;
  agente: string | null;
}

export function GradeTiles({ tiles }: {
  tiles: { grade: LeadGrade; n: number; href: string; ativo: boolean }[];
}) {
  return (
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      {tiles.map((t, i) => {
        const tone = GRADE_TONE[t.grade];
        return (
          <motion.a
            key={t.grade}
            href={t.href}
            aria-current={t.ativo ? "true" : undefined}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.35, ease: EASE, delay: i * 0.05 }}
            className={`card block overflow-hidden ring-1 transition-shadow hover:shadow-lg ${tone.ring} ${t.ativo ? "shadow-lg" : ""}`}
          >
            <div className={`flex items-center gap-1.5 px-4 py-2.5 text-[11px] font-semibold uppercase tracking-[0.1em] ${tone.band}`}>
              <tone.Icon size={14} />
              {t.grade}
            </div>
            <div className="px-4 py-4">
              <div className="text-3xl font-extrabold leading-none tabular-nums text-navy">
                <CountUp value={t.n} duration={0.5} />
              </div>
              <div className="mt-1.5 text-xs text-muted">{GRADE_LABEL[t.grade]}</div>
            </div>
          </motion.a>
        );
      })}
    </div>
  );
}

export function LeadCards({ leads, agentes, atribuir, descartar }: {
  leads: LeadCard[];
  agentes: { id: string; full_name: string }[];
  atribuir: (leadId: string, agentId: string) => Promise<{ error?: string; ok?: string } | undefined>;
  descartar: (leadId: string, motivo: string) => Promise<{ error?: string; ok?: string } | undefined>;
}) {
  return (
    <div className="grid gap-4 md:grid-cols-2 2xl:grid-cols-3">
      {leads.map((l, i) => (
        <motion.div
          key={l.id}
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.35, ease: EASE, delay: Math.min(i, 11) * 0.03 }}
        >
          <LeadCardItem lead={l} agentes={agentes} atribuir={atribuir} descartar={descartar} />
        </motion.div>
      ))}
    </div>
  );
}

function LeadCardItem({ lead: l, agentes, atribuir, descartar }: {
  lead: LeadCard;
  agentes: { id: string; full_name: string }[];
  atribuir: (leadId: string, agentId: string) => Promise<{ error?: string; ok?: string } | undefined>;
  descartar: (leadId: string, motivo: string) => Promise<{ error?: string; ok?: string } | undefined>;
}) {
  const tone = GRADE_TONE[l.grade];
  const qual = GRADE_TONE[l.qualidade];
  const [escolhido, setEscolhido] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const router = useRouter();

  return (
    <article className={`card flex h-full flex-col overflow-hidden ring-1 ${tone.ring}`}>
      <div className={`flex items-center justify-between gap-2 px-4 py-2 ${tone.band}`}>
        <span className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.1em]">
          <tone.Icon size={13} />
          {l.motivo}
        </span>
        <span className="text-[11px] opacity-70">{l.quando}</span>
      </div>

      <div className="flex flex-1 flex-col gap-3 p-4">
        <div>
          <h3 className="text-pretty text-lg font-extrabold leading-tight text-navy">{l.nome}</h3>
          <p className="mt-1 flex flex-wrap items-center gap-x-2 text-xs text-muted">
            {l.telefone && <span className="tabular-nums">{l.telefone}</span>}
            {l.cpf && <><span aria-hidden>·</span><span className="tabular-nums">{l.cpf}</span></>}
            {l.origem && <><span aria-hidden>·</span><span>via {l.origem}</span></>}
          </p>
        </div>

        {l.valor_cents ? (
          <div>
            <div className="text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">Pediu</div>
            <div className="text-2xl font-extrabold leading-none tabular-nums text-navy">
              {formatBRL(l.valor_cents)}
              {l.prazo ? <span className="ml-1.5 text-sm font-semibold text-muted">em {l.prazo}x</span> : null}
            </div>
          </div>
        ) : null}

        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          {l.rendaTexto
            ? <span className={`badge ${qual.chip}`}><span className={`mr-1.5 h-1.5 w-1.5 rounded-full ${qual.ponto}`} />{l.rendaTexto}</span>
            : <span className="badge bg-bg text-muted"><CircleAlert size={11} className="mr-1" />renda não informada</span>}
          {/* no vermelho a cor fala da falta de agente; o selo abaixo diz a qualidade real */}
          {l.grade === "vermelho" && l.rendaTexto && (
            <span className="text-[11px] text-muted">vira {l.qualidade} ao atribuir</span>
          )}
        </div>

        <div className="mt-auto border-t border-line pt-3">
          {l.agente ? (
            <p className="text-xs text-muted">
              Agente <b className="text-navy">{l.agente}</b>
            </p>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              <select
                className="input !w-auto !flex-1 !py-1.5 !text-xs"
                value={escolhido}
                onChange={(e) => { setEscolhido(e.target.value); setErro(null); }}
                aria-label={`Atribuir ${l.nome} a um agente`}
              >
                <option value="">Escolha o agente…</option>
                {agentes.map((a) => <option key={a.id} value={a.id}>{a.full_name}</option>)}
              </select>
              <button
                type="button"
                className="btn-green !px-3 !py-1.5 text-xs"
                disabled={!escolhido || pending}
                onClick={() => start(async () => {
                  const r = await atribuir(l.id, escolhido);
                  if (r?.error) { setErro(r.error); return; }
                  router.refresh();
                })}
              >
                {pending ? <Loader2 size={13} className="animate-spin" /> : null} Atribuir
              </button>
              <button
                type="button"
                className="btn-outline !px-2.5 !py-1.5 text-xs"
                disabled={pending}
                onClick={() => start(async () => {
                  const motivo = window.prompt("Motivo do descarte (fica na auditoria):") ?? "";
                  if (!motivo.trim()) return;
                  const r = await descartar(l.id, motivo);
                  if (r?.error) { setErro(r.error); return; }
                  router.refresh();
                })}
              >
                Descartar
              </button>
            </div>
          )}
          {erro && <p className="mt-1.5 text-[11px] font-semibold text-danger">{erro}</p>}
        </div>
      </div>
    </article>
  );
}
