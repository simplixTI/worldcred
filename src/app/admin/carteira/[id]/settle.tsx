"use client";
import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { motion, AnimatePresence } from "motion/react";
import { settleInstallment, settleWithExcess, previewExcedenteAction } from "../../actions";
import { formatBRL } from "@/lib/finance/money";
import { Check, X, Loader2, HandCoins, TrendingDown, CalendarMinus } from "lucide-react";
import type { PreviewExcedente, AmortizeMode } from "@/lib/services/amortization";

const so = (s: string) => s.replace(/\D/g, "");
const brlInput = (cents: number) =>
  (cents / 100).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/**
 * Baixa manual de uma parcela, direto na ficha do contrato.
 * Enquanto não há conciliação automática, é por aqui que o pagamento entra: o
 * admin confere no extrato e registra. O valor vem preenchido com o que falta,
 * mas é editável — recebimento parcial acontece e precisa caber.
 */
export function SettleButton({ installmentId, numero, restanteCents, vencimento, hoje }: {
  installmentId: string;
  numero: number;
  restanteCents: number;
  vencimento: string;
  hoje: string;
}) {
  const [aberto, setAberto] = useState(false);
  const [valor, setValor] = useState(brlInput(restanteCents));
  // o pagamento pode ter caído dias atrás; a data da baixa é a do extrato
  const [data, setData] = useState(hoje);
  const [nota, setNota] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const router = useRouter();

  const cents = Number(so(valor)) || 0;
  const parcial = cents > 0 && cents < restanteCents;
  const excedente = Math.max(0, cents - restanteCents);
  const invalido = cents <= 0;

  // Pagou mais que a parcela: o que sobra abate o principal, e as duas formas de
  // refazer o futuro são mostradas lado a lado para o admin escolher na hora.
  // A consulta sai da digitação, não de um efeito: é reação a evento do usuário.
  const [prev, setPrev] = useState<PreviewExcedente | null>(null);
  const [modo, setModo] = useState<AmortizeMode>("encurtar");
  const [carregando, setCarregando] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pedido = useRef(0);

  function simular(novoCents: number) {
    if (timer.current) clearTimeout(timer.current);
    const sobra = Math.max(0, novoCents - restanteCents);
    if (sobra <= 0) { setPrev(null); setCarregando(false); return; }
    setCarregando(true);
    const meu = ++pedido.current;
    timer.current = setTimeout(async () => {
      const r = await previewExcedenteAction(installmentId, sobra);
      // descarta resposta de digitação já superada
      if (meu === pedido.current) { setPrev(r); setCarregando(false); }
    }, 350);
  }

  if (!aberto) {
    return (
      <button
        type="button"
        onClick={() => setAberto(true)}
        className="btn-outline !px-2.5 !py-1 text-xs whitespace-nowrap"
      >
        <HandCoins size={13} /> Dar baixa
      </button>
    );
  }

  return (
    <AnimatePresence>
      <motion.div
        initial={{ opacity: 0, y: -4 }}
        animate={{ opacity: 1, y: 0 }}
        className="flex flex-wrap items-end gap-2 rounded-xl bg-bg p-2.5 text-xs"
      >
        <label className="flex flex-col gap-1">
          <span className="font-semibold text-muted">Valor recebido</span>
          <div className="relative">
            <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted">R$</span>
            <input
              className="input !w-32 !py-1.5 !pl-8 !text-xs tabular-nums"
              inputMode="numeric"
              value={valor}
              autoFocus
              onChange={(e) => {
                const d = so(e.target.value).slice(0, 11);
                setValor(d ? (Number(d) / 100).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : "");
                setErro(null);
                simular(Number(d) || 0);
              }}
            />
          </div>
        </label>
        <label className="flex flex-col gap-1">
          <span className="font-semibold text-muted">Data do pagamento</span>
          <input
            type="date"
            className="input !w-36 !py-1.5 !text-xs"
            value={data}
            max={hoje}
            onChange={(e) => setData(e.target.value)}
          />
        </label>
        <label className="flex flex-1 flex-col gap-1" style={{ minWidth: 160 }}>
          <span className="font-semibold text-muted">Como recebeu</span>
          <input
            className="input !py-1.5 !text-xs"
            placeholder="Pix na conta, dinheiro, depósito…"
            value={nota}
            onChange={(e) => setNota(e.target.value)}
          />
        </label>
        <div className="flex gap-1.5">
          <button
            type="button"
            className="btn-green !px-2.5 !py-1.5 text-xs"
            disabled={pending || invalido || (excedente > 0 && (carregando || Boolean(prev?.impedimento)))}
            onClick={() => start(async () => {
              const r = excedente > 0
                ? await settleWithExcess(installmentId, cents, modo, data, nota)
                : await settleInstallment(installmentId, cents, data, nota);
              if (r?.error) { setErro(r.error); return; }
              setAberto(false);
              router.refresh();
            })}
          >
            {pending ? <Loader2 size={13} className="animate-spin" /> : <Check size={13} />} Confirmar
          </button>
          <button type="button" className="btn-outline !px-2 !py-1.5 text-xs" disabled={pending} onClick={() => setAberto(false)}>
            <X size={13} />
          </button>
        </div>

        {excedente > 0 && (
          <div className="w-full rounded-xl bg-navy/5 p-3">
            <p className="text-[11px] font-semibold uppercase tracking-[0.1em] text-navy">
              Excedente de {formatBRL(excedente)}
            </p>
            {carregando && <p className="mt-1 text-[11px] text-muted">calculando…</p>}
            {!carregando && prev?.impedimento && (
              <p className="mt-1 text-[11px] font-semibold text-danger">{prev.impedimento}</p>
            )}
            {!carregando && !prev?.impedimento && prev?.contexto.semCronograma && (
              <p className="mt-1 text-[11px] text-muted">
                Rolagem de juros: o excedente abate o principal e a próxima cobrança de juros
                já sai menor. Não há parcelas futuras a refazer.
              </p>
            )}
            {!carregando && prev?.planos && (
              <div className="mt-2 grid gap-2 sm:grid-cols-2">
                {([
                  { k: "encurtar" as const, Icon: CalendarMinus, titulo: "Encurtar o prazo" },
                  { k: "reduzir" as const, Icon: TrendingDown, titulo: "Reduzir a parcela" },
                ]).map(({ k, Icon, titulo }) => {
                  const pl = prev.planos![k];
                  const ativo = modo === k;
                  return (
                    <button
                      type="button"
                      key={k}
                      onClick={() => setModo(k)}
                      aria-pressed={ativo}
                      className={`rounded-xl border p-2.5 text-left transition-colors ${
                        ativo ? "border-green bg-green-soft/50" : "border-line bg-surface hover:border-navy/30"
                      }`}
                    >
                      <span className="flex items-center gap-1.5 text-[11px] font-bold text-navy">
                        <Icon size={13} /> {titulo}
                      </span>
                      <span className="mt-1 block text-sm font-extrabold tabular-nums text-navy">
                        {pl.prazo_restante === 0
                          ? "quita o contrato"
                          : `${pl.prazo_restante}x de ${formatBRL(pl.parcela_cents)}`}
                      </span>
                      <span className="mt-0.5 block text-[11px] text-muted">
                        juros restante {formatBRL(pl.juros_restante_cents)}
                        {" · "}
                        <b className="text-green">economia {formatBRL(pl.economia_cents)}</b>
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}
        <p className="w-full text-[11px]">
          {erro ? <span className="font-semibold text-danger">{erro}</span>
            : invalido ? <span className="text-danger">Informe o valor recebido.</span>
            : excedente > 0 ? <span className="text-muted">Quita a parcela {numero} ({formatBRL(restanteCents)}) e abate {formatBRL(excedente)} do principal.</span>
            : parcial ? <span className="text-warn">Baixa parcial: sobram {formatBRL(restanteCents - cents)} na parcela {numero}, que continua em aberto.</span>
            : <span className="text-muted">Quita a parcela {numero}, vencida em {vencimento.split("-").reverse().join("/")}. Fica registrado na auditoria com seu usuário.</span>}
        </p>
      </motion.div>
    </AnimatePresence>
  );
}
