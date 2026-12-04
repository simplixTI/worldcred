"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { motion, AnimatePresence } from "motion/react";
import { settleInstallment } from "../../actions";
import { formatBRL } from "@/lib/finance/money";
import { Check, X, Loader2, HandCoins } from "lucide-react";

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
  const invalido = cents <= 0 || cents > restanteCents;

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
            disabled={pending || invalido}
            onClick={() => start(async () => {
              const r = await settleInstallment(installmentId, cents, data, nota);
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
        <p className="w-full text-[11px]">
          {erro ? <span className="font-semibold text-danger">{erro}</span>
            : invalido ? <span className="text-danger">Informe um valor entre R$ 0,01 e {formatBRL(restanteCents)}.</span>
            : parcial ? <span className="text-warn">Baixa parcial: sobram {formatBRL(restanteCents - cents)} na parcela {numero}, que continua em aberto.</span>
            : <span className="text-muted">Quita a parcela {numero}, vencida em {vencimento.split("-").reverse().join("/")}. Fica registrado na auditoria com seu usuário.</span>}
        </p>
      </motion.div>
    </AnimatePresence>
  );
}
