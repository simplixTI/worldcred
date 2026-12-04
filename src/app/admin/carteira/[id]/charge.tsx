"use client";
import { useRef, useState, useTransition } from "react";
import { motion } from "motion/react";
import { createChargeAction, previewExcedenteAction, sendChargeAction } from "../../actions";
import { CopyButton } from "@/components/motion";
import { formatBRL } from "@/lib/finance/money";
import type { PreviewExcedente, AmortizeMode } from "@/lib/services/amortization";
import { QrCode, X, Loader2, Send, CalendarMinus, TrendingDown } from "lucide-react";

const so = (s: string) => s.replace(/\D/g, "");
const brl = (c: number) => (c / 100).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

interface Cobranca {
  reference: string; amount_cents: number; qr_payload: string; qr_data_url?: string; expires_at: string;
}

/**
 * Emite o QR Pix da parcela, com o valor combinado com o cliente.
 *
 * Quando o valor passa do saldo, o destino do excedente é escolhido aqui e
 * viaja com a cobrança: na hora que o Pix cair, a amortização acontece sozinha.
 * Decidir depois seria decidir duas vezes a mesma coisa.
 */
export function ChargeButton({ installmentId, numero, restanteCents, temTelefone }: {
  installmentId: string;
  numero: number;
  restanteCents: number;
  temTelefone: boolean;
}) {
  const [aberto, setAberto] = useState(false);
  const [valor, setValor] = useState(brl(restanteCents));
  const [modo, setModo] = useState<AmortizeMode>("encurtar");
  const [prev, setPrev] = useState<PreviewExcedente | null>(null);
  const [cobranca, setCobranca] = useState<Cobranca | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pedido = useRef(0);

  const cents = Number(so(valor)) || 0;
  const excedente = Math.max(0, cents - restanteCents);

  function simular(novo: number) {
    if (timer.current) clearTimeout(timer.current);
    const sobra = Math.max(0, novo - restanteCents);
    if (sobra <= 0) { setPrev(null); return; }
    const meu = ++pedido.current;
    timer.current = setTimeout(async () => {
      const r = await previewExcedenteAction(installmentId, sobra);
      if (meu === pedido.current) setPrev(r);
    }, 350);
  }

  if (!aberto) {
    return (
      <button type="button" onClick={() => setAberto(true)} className="btn-outline !px-2.5 !py-1 text-xs whitespace-nowrap">
        <QrCode size={13} /> Gerar QR
      </button>
    );
  }

  return (
    <motion.div initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} className="rounded-xl bg-bg p-3 text-xs">
      {!cobranca ? (
        <>
          <div className="flex flex-wrap items-end gap-2">
            <label className="flex flex-col gap-1">
              <span className="font-semibold text-muted">Valor a cobrar</span>
              <div className="relative">
                <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted">R$</span>
                <input
                  className="input !w-32 !py-1.5 !pl-8 !text-xs tabular-nums"
                  inputMode="numeric"
                  value={valor}
                  autoFocus
                  onChange={(e) => {
                    const d = so(e.target.value).slice(0, 11);
                    setValor(d ? brl(Number(d)) : "");
                    setErro(null);
                    simular(Number(d) || 0);
                  }}
                />
              </div>
            </label>
            <span className="pb-2 text-[11px] text-muted">
              saldo da parcela {numero}: {formatBRL(restanteCents)}
            </span>
          </div>

          {excedente > 0 && (
            <div className="mt-3 rounded-xl bg-navy/5 p-2.5">
              <p className="text-[11px] font-semibold uppercase tracking-[0.1em] text-navy">
                Sobram {formatBRL(excedente)} — o que fazer quando o Pix cair
              </p>
              {prev?.impedimento && <p className="mt-1 text-[11px] font-semibold text-danger">{prev.impedimento}</p>}
              {prev?.contexto.semCronograma && !prev.impedimento && (
                <p className="mt-1 text-[11px] text-muted">
                  Rolagem de juros: o excedente abate o principal e a próxima cobrança já sai menor.
                </p>
              )}
              {prev?.planos && (
                <div className="mt-2 grid gap-2 sm:grid-cols-2">
                  {([
                    { k: "encurtar" as const, Icon: CalendarMinus, t: "Encurtar o prazo" },
                    { k: "reduzir" as const, Icon: TrendingDown, t: "Reduzir a parcela" },
                  ]).map(({ k, Icon, t }) => {
                    const pl = prev.planos![k];
                    return (
                      <button
                        type="button" key={k} onClick={() => setModo(k)} aria-pressed={modo === k}
                        className={`rounded-xl border p-2 text-left transition-colors ${
                          modo === k ? "border-green bg-green-soft/50" : "border-line bg-surface hover:border-navy/30"
                        }`}
                      >
                        <span className="flex items-center gap-1.5 text-[11px] font-bold text-navy"><Icon size={12} /> {t}</span>
                        <span className="mt-0.5 block text-[11px] tabular-nums text-muted">
                          {pl.prazo_restante === 0 ? "quita o contrato" : `${pl.prazo_restante}x de ${formatBRL(pl.parcela_cents)}`}
                          {" · "}<b className="text-green">economia {formatBRL(pl.economia_cents)}</b>
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {erro && <p className="mt-2 text-[11px] font-semibold text-danger">{erro}</p>}

          <div className="mt-3 flex gap-1.5">
            <button
              type="button"
              className="btn-green !px-3 !py-1.5 text-xs"
              disabled={pending || cents <= 0 || (excedente > 0 && Boolean(prev?.impedimento))}
              onClick={() => start(async () => {
                const r = await createChargeAction(installmentId, cents, excedente > 0 && prev?.planos ? modo : null);
                if ("error" in r) { setErro(r.error!); return; }
                setCobranca(r.charge!);
              })}
            >
              {pending ? <Loader2 size={13} className="animate-spin" /> : <QrCode size={13} />} Gerar cobrança
            </button>
            <button type="button" className="btn-outline !px-2 !py-1.5 text-xs" onClick={() => setAberto(false)}>
              <X size={13} />
            </button>
          </div>
        </>
      ) : (
        <div className="flex flex-wrap items-start gap-4">
          {cobranca.qr_data_url && (
            /* eslint-disable-next-line @next/next/no-img-element */
            <img src={cobranca.qr_data_url} alt="QR Code do Pix" className="h-36 w-36 rounded-xl ring-1 ring-line" />
          )}
          <div className="min-w-48 flex-1">
            <div className="text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">Cobrança emitida</div>
            <div className="text-xl font-extrabold tabular-nums text-navy">{formatBRL(cobranca.amount_cents)}</div>
            <div className="mt-0.5 font-mono text-[11px] text-muted">{cobranca.reference}</div>
            {excedente > 0 && (
              <p className="mt-1.5 text-[11px] text-muted">
                Ao ser pago, {formatBRL(excedente)} abatem o principal ({modo === "encurtar" ? "encurtando o prazo" : "reduzindo a parcela"}).
              </p>
            )}
            <div className="mt-2.5 flex flex-wrap gap-1.5">
              <CopyButton text={cobranca.qr_payload} label="Copiar código Pix" done="Código copiado!" />
              <button
                type="button"
                className="btn-green !px-3 !py-1.5 text-xs"
                disabled={pending || !temTelefone}
                title={temTelefone ? undefined : "cliente sem telefone cadastrado"}
                onClick={() => start(async () => {
                  const r = await sendChargeAction(installmentId);
                  setMsg(r?.ok ?? r?.error ?? null);
                })}
              >
                {pending ? <Loader2 size={13} className="animate-spin" /> : <Send size={13} />} Enviar no WhatsApp
              </button>
              <button type="button" className="btn-outline !px-2 !py-1.5 text-xs" onClick={() => { setCobranca(null); setAberto(false); }}>
                Fechar
              </button>
            </div>
            {!temTelefone && <p className="mt-1.5 text-[11px] text-danger">Cliente sem telefone: só dá para copiar o código.</p>}
            {msg && <p className="mt-1.5 text-[11px] text-muted">{msg}</p>}
          </div>
        </div>
      )}
    </motion.div>
  );
}
