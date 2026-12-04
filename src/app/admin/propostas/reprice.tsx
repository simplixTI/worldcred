"use client";
import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { motion } from "motion/react";
import { repriceProposal, previewRepriceAction } from "../actions";
import { formatBRL } from "@/lib/finance/money";
import type { ScheduleSnapshot } from "@/lib/finance/price";
import { SlidersHorizontal, Check, X, Loader2, AlertTriangle } from "lucide-react";

const pct = (r: string | number) => (Number(r) * 100).toFixed(2).replace(".", ",");
const taxa = (s: string) => (Number(String(s).replace(",", ".")) / 100).toFixed(8);

/**
 * Ajuste de taxa e prazo durante a análise.
 *
 * O time liga, entende o caso e monta a condição. Se o cliente já tinha
 * aceitado, mudar a taxa derruba o aceite — ele concordou com outro contrato.
 * O aviso disso fica na tela, não escondido no comportamento.
 */
export function RepriceButton({ proposalId, principalCents, rateAtual, prazoAtual, atual, jaAceita }: {
  proposalId: string;
  principalCents: number;
  rateAtual: string;
  prazoAtual: number;
  atual: ScheduleSnapshot;
  jaAceita: boolean;
}) {
  const [aberto, setAberto] = useState(false);
  const [rate, setRate] = useState(pct(rateAtual));
  const [prazo, setPrazo] = useState(String(prazoAtual));
  const [nota, setNota] = useState("");
  const [avisar, setAvisar] = useState(true);
  const [novo, setNovo] = useState<ScheduleSnapshot | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [calculando, setCalculando] = useState(false);
  const [pending, start] = useTransition();
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pedido = useRef(0);
  const router = useRouter();

  function simular(novaTaxa: string, novoPrazo: string) {
    if (timer.current) clearTimeout(timer.current);
    const t = Number(taxa(novaTaxa));
    const n = Number(novoPrazo);
    if (!Number.isFinite(t) || t < 0 || t > 1 || !Number.isInteger(n) || n < 1) { setNovo(null); return; }
    setCalculando(true);
    const meu = ++pedido.current;
    timer.current = setTimeout(async () => {
      const r = await previewRepriceAction(principalCents, taxa(novaTaxa), n);
      if (meu !== pedido.current) return;
      setCalculando(false);
      if ("error" in r) { setErro(r.error!); setNovo(null); return; }
      setErro(null);
      setNovo(r.snapshot);
    }, 300);
  }

  if (!aberto) {
    return (
      <button type="button" onClick={() => setAberto(true)} className="btn-outline !px-2.5 !py-1.5 text-xs whitespace-nowrap">
        <SlidersHorizontal size={13} /> Ajustar condição
      </button>
    );
  }

  const mostra = novo ?? atual;
  const diffParcela = mostra.regular_installment_cents - atual.regular_installment_cents;

  return (
    <motion.div initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} className="rounded-xl bg-bg p-3 text-xs">
      <div className="flex flex-wrap items-end gap-2">
        <label className="flex flex-col gap-1">
          <span className="font-semibold text-muted">Juros ao mês (%)</span>
          <input
            className="input !w-24 !py-1.5 !text-xs tabular-nums"
            inputMode="decimal"
            value={rate}
            autoFocus
            onChange={(e) => { setRate(e.target.value); simular(e.target.value, prazo); }}
          />
        </label>
        <label className="flex flex-col gap-1">
          <span className="font-semibold text-muted">Parcelas</span>
          <input
            className="input !w-20 !py-1.5 !text-xs tabular-nums"
            inputMode="numeric"
            value={prazo}
            onChange={(e) => { setPrazo(e.target.value); simular(rate, e.target.value); }}
          />
        </label>
        <label className="flex min-w-40 flex-1 flex-col gap-1">
          <span className="font-semibold text-muted">Por quê</span>
          <input
            className="input !py-1.5 !text-xs"
            placeholder="fica na auditoria"
            value={nota}
            onChange={(e) => setNota(e.target.value)}
          />
        </label>
      </div>

      {/* antes e depois lado a lado: o que muda para o cliente */}
      <div className="mt-3 grid gap-2 sm:grid-cols-2">
        <div className="rounded-xl border border-line bg-surface p-2.5">
          <span className="text-[10px] font-bold uppercase tracking-[0.1em] text-muted">Condição atual</span>
          <div className="mt-1 text-sm font-extrabold tabular-nums text-navy">
            {prazoAtual}x de {formatBRL(atual.regular_installment_cents)}
          </div>
          <div className="text-[11px] text-muted">
            {pct(rateAtual)}% a.m. · total {formatBRL(atual.total_cents)} · CET {pct(atual.cet_monthly)}% a.m.
          </div>
        </div>
        <div className={`rounded-xl border p-2.5 ${novo ? "border-green bg-green-soft/40" : "border-line bg-surface opacity-60"}`}>
          <span className="text-[10px] font-bold uppercase tracking-[0.1em] text-muted">
            Nova condição {calculando && "· calculando…"}
          </span>
          <div className="mt-1 text-sm font-extrabold tabular-nums text-navy">
            {mostra.term_months}x de {formatBRL(mostra.regular_installment_cents)}
            {novo && diffParcela !== 0 && (
              <span className={`ml-1.5 text-[11px] font-bold ${diffParcela < 0 ? "text-green" : "text-danger"}`}>
                {diffParcela < 0 ? "−" : "+"}{formatBRL(Math.abs(diffParcela))}
              </span>
            )}
          </div>
          <div className="text-[11px] text-muted">
            total {formatBRL(mostra.total_cents)} · CET {pct(mostra.cet_monthly)}% a.m.
          </div>
        </div>
      </div>

      {jaAceita && (
        <p className="mt-2 flex items-start gap-1.5 rounded-lg bg-warn-soft px-2.5 py-2 text-[11px] font-semibold text-warn">
          <AlertTriangle size={13} className="mt-px shrink-0" />
          O cliente já aceitou a condição atual. Mudar a taxa derruba esse aceite — ele terá de
          aceitar de novo antes da aprovação.
        </p>
      )}
      {erro && <p className="mt-2 text-[11px] font-semibold text-danger">{erro}</p>}

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <label className="flex items-center gap-1.5 text-[11px] text-muted">
          <input type="checkbox" checked={avisar} onChange={(e) => setAvisar(e.target.checked)} className="accent-green" />
          Avisar o cliente com o link da proposta
        </label>
        <div className="ml-auto flex gap-1.5">
          <button
            type="button"
            className="btn-green !px-3 !py-1.5 text-xs"
            disabled={pending || calculando || !novo}
            onClick={() => start(async () => {
              const r = await repriceProposal(proposalId, taxa(rate), Number(prazo), nota, avisar);
              if (r?.error) { setErro(r.error); return; }
              setAberto(false);
              router.refresh();
            })}
          >
            {pending ? <Loader2 size={13} className="animate-spin" /> : <Check size={13} />} Aplicar e reenviar
          </button>
          <button type="button" className="btn-outline !px-2 !py-1.5 text-xs" disabled={pending} onClick={() => setAberto(false)}>
            <X size={13} />
          </button>
        </div>
      </div>
    </motion.div>
  );
}
