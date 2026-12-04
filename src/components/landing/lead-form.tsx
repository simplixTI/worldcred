"use client";
import { useActionState } from "react";
import { motion, AnimatePresence } from "motion/react";
import { createLeadAction } from "@/app/landing-actions";
import { Alert, Field } from "@/components/ui";
import { formatBRL } from "@/lib/finance/money";
import { useCredito } from "./credito-context";
import { CheckCircle2, Loader2, PhoneCall } from "lucide-react";

/**
 * Captura curta: o visitante deixa contato e a gente liga. É o caminho de quem
 * não quer criar conta agora.
 *
 * Fonte de renda e tempo entram porque é o que classifica o lead na triagem —
 * sem eles todo lead chega igual. O tempo é faixa, não número exato: é pergunta
 * de formulário de rua, e a faixa guarda o piso para a leitura nunca ficar
 * melhor do que a realidade.
 */
const FONTES = [
  { v: "clt", label: "CLT · carteira assinada" },
  { v: "pj", label: "PJ · presto serviço por CNPJ" },
  { v: "empresario", label: "Empresário · sócio de empresa" },
  { v: "autonomo", label: "Autônomo · sem vínculo" },
  { v: "aposentado", label: "Aposentado ou pensionista" },
  { v: "outro", label: "Outra fonte" },
];

const TEMPOS = [
  { v: "6", label: "Menos de 1 ano" },
  { v: "12", label: "De 1 a 2 anos" },
  { v: "24", label: "De 2 a 5 anos" },
  { v: "60", label: "Mais de 5 anos" },
];

export function LeadForm({ refSlug }: { refSlug: string }) {
  const { principal, term } = useCredito();
  const [state, action, pending] = useActionState(createLeadAction, undefined);

  if (state?.ok) {
    return (
      <motion.div
        initial={{ opacity: 0, scale: 0.98 }}
        animate={{ opacity: 1, scale: 1 }}
        className="card border-green/40 p-6 text-center md:p-8"
      >
        <span className="mx-auto grid h-12 w-12 place-items-center rounded-full bg-green-soft text-green">
          <CheckCircle2 size={24} />
        </span>
        <h3 className="mt-3 text-xl font-extrabold text-navy">Recebido!</h3>
        <p className="mt-2 text-muted">{state.ok}</p>
      </motion.div>
    );
  }

  return (
    <form action={action} className="card p-6 md:p-8">
      <input type="hidden" name="amount_cents" value={principal} />
      <input type="hidden" name="term_months" value={term} />
      <input type="hidden" name="ref" value={refSlug} />

      <h3 className="text-2xl font-extrabold text-navy">Prefere que a gente ligue?</h3>
      <p className="mt-2 leading-relaxed text-muted">
        Deixe seu contato e um consultor fala com você sobre {formatBRL(principal)} em {term}x.
        Sem criar conta agora.
      </p>

      <div className="mt-5 grid gap-4 sm:grid-cols-2">
        <Field label="Nome completo">
          <input className="input" name="full_name" required minLength={5} autoComplete="name" />
        </Field>
        <Field label="Celular com DDD">
          <input className="input" name="phone" inputMode="tel" placeholder="(21) 99999-9999" required autoComplete="tel" />
        </Field>
        <Field label="CPF">
          <input className="input tabular-nums" name="cpf" inputMode="numeric" placeholder="000.000.000-00" required />
        </Field>
        <Field label="E-mail" hint="opcional">
          <input className="input" name="email" type="email" autoComplete="email" />
        </Field>
        <Field label="De onde vem sua renda">
          <select className="input" name="income_source" required defaultValue="">
            <option value="" disabled>Selecione</option>
            {FONTES.map((f) => <option key={f.v} value={f.v}>{f.label}</option>)}
          </select>
        </Field>
        <Field label="Há quanto tempo">
          <select className="input" name="employment_months" required defaultValue="">
            <option value="" disabled>Selecione</option>
            {TEMPOS.map((t) => <option key={t.v} value={t.v}>{t.label}</option>)}
          </select>
        </Field>
      </div>

      <label className="mt-4 flex items-start gap-2 text-xs text-muted">
        <input type="checkbox" name="consent" className="mt-0.5 accent-green" required />
        Autorizo a WorldCred (World Serviços de Crédito LTDA) a entrar em contato por telefone, SMS e
        WhatsApp sobre este pedido, e a consultar meus dados para análise de crédito, conforme a LGPD.
      </label>

      <AnimatePresence>
        {state?.error && (
          <motion.div initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} className="mt-4">
            <Alert kind="danger">{state.error}</Alert>
          </motion.div>
        )}
      </AnimatePresence>

      <button className="btn-green mt-5 w-full !py-3.5 text-base" disabled={pending}>
        {pending ? <><Loader2 size={16} className="animate-spin" /> Enviando…</> : <><PhoneCall size={16} /> Quero que me liguem</>}
      </button>
    </form>
  );
}
