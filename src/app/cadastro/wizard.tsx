"use client";
import { useActionState, useEffect, useRef, useState, useTransition } from "react";
import { motion, AnimatePresence } from "motion/react";
import { selfSignupAction, publicLookupCpfAction, checkAgentCodeAction } from "./actions";
import { Alert, Field } from "@/components/ui";
import { Feedback } from "@/components/motion";
import { formatBRL } from "@/lib/finance/money";
import { LoanPicker, useLoanQuote, type PickerLimits } from "@/components/loan-picker";
import { isValidCPF, onlyDigits } from "@/lib/utils/mask";
import { Check, Search, BadgeCheck } from "lucide-react";

const EASE = [0.16, 1, 0.3, 1] as const;
const STEPS = ["Crédito", "Seus dados", "Renda", "Acesso"];

/** Rótulos da fonte de renda; PJ vem primeiro porque é o foco do produto. */
const FONTES = [
  { v: "pj", label: "PJ · presto serviço por CNPJ" },
  { v: "empresario", label: "Empresário · sou sócio de uma empresa" },
  { v: "clt", label: "CLT · carteira assinada" },
  { v: "autonomo", label: "Autônomo · sem vínculo" },
  { v: "aposentado", label: "Aposentado ou pensionista" },
  { v: "outro", label: "Outra fonte" },
];
const COM_CNPJ = ["pj", "empresario", "clt"];

const soDigitos = (v: string) => v.replace(/[^0-9]/g, "");
const mascaraCNPJ = (v: string) => soDigitos(v).slice(0, 14)
  .replace(/^(\d{2})(\d)/, "$1.$2")
  .replace(/^(\d{2})\.(\d{3})(\d)/, "$1.$2.$3")
  .replace(/\.(\d{3})(\d)/, ".$1/$2")
  .replace(/(\d{4})(\d)/, "$1-$2");
/** Dinheiro digitado da direita para a esquerda, como em caixa eletrônico. */
const mascaraBRL = (v: string) => {
  const d = soDigitos(v).slice(0, 11);
  if (!d) return "";
  return (Number(d) / 100).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
};

export function SignupWizard({ limits, rate, initialRef, agentFirstName, initialPrincipal, initialTerm }: { limits: PickerLimits; rate: string; initialRef: string; agentFirstName: string | null; initialPrincipal: number; initialTerm: number }) {
  const [step, setStep] = useState(0);
  const clampP = (v: number) => Math.min(Math.max(Math.round(v / limits.step_cents) * limits.step_cents, limits.min_cents), limits.max_cents);
  const clampT = (v: number) => Math.min(Math.max(v, limits.min_term), limits.max_term);
  const [principal, setPrincipal] = useState(clampP(initialPrincipal || 200000));
  const [term, setTerm] = useState(clampT(initialTerm || 10));
  const sim = useLoanQuote(principal, term, rate);
  const [state, action, pending] = useActionState(selfSignupAction, undefined);

  // dados pessoais
  const [looking, startLookup] = useTransition();
  const [note, setNote] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const lastCpf = useRef("");
  const [agent, setAgent] = useState<{ code: string; ok: boolean | null; name?: string }>({ code: initialRef, ok: agentFirstName ? true : initialRef ? false : null, name: agentFirstName ?? undefined });
  const [checking, startCheck] = useTransition();
  // campos controlados que precisam sobreviver à troca de passo
  const [vals, setVals] = useState({ cpf: "", full_name: "", phone: "", email: "" });
  const set = (k: keyof typeof vals) => (e: React.ChangeEvent<HTMLInputElement>) => setVals((v) => ({ ...v, [k]: e.target.value }));
  // renda: o que a análise usa para definir valor e taxa
  const [renda, setRenda] = useState({ fonte: "", cnpj: "", empresa: "", anos: "", meses: "", bruto: "" });
  const setR = (k: keyof typeof renda) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    const raw = e.target.value;
    const val = k === "cnpj" ? mascaraCNPJ(raw) : k === "bruto" ? mascaraBRL(raw) : raw;
    setRenda((r) => ({ ...r, [k]: val }));
  };
  const precisaCnpj = COM_CNPJ.includes(renda.fonte);
  const brutoCents = Number(soDigitos(renda.bruto)) || 0;
  const totalMeses = (Number(renda.anos) || 0) * 12 + (Number(renda.meses) || 0);
  const rendaOk = Boolean(renda.fonte) && brutoCents > 0 && totalMeses > 0
    && (!precisaCnpj || soDigitos(renda.cnpj).length === 14);
  const comprometido = brutoCents > 0 ? sim.regular_installment_cents / brutoCents : 0;

  function consult(raw: string) {
    const cpf = onlyDigits(raw);
    if (!isValidCPF(cpf) || cpf === lastCpf.current) return;
    lastCpf.current = cpf; setNote(null);
    startLookup(async () => {
      const r = await publicLookupCpfAction(cpf);
      if ("error" in r) { setNote({ kind: "error", text: r.error }); return; }
      if (!r.available || !r.found) { setNote({ kind: "error", text: "Não localizamos seus dados automaticamente. Preencha abaixo." }); return; }
      setVals((v) => ({ ...v, full_name: v.full_name || r.fullName || "", phone: v.phone || r.phone || "", email: v.email || r.email || "" }));
      setNote({ kind: "ok", text: "Encontramos seus dados. Confira e ajuste se precisar." });
    });
  }
  function verifyAgent(code: string) {
    if (!code.trim()) { setAgent({ code, ok: null }); return; }
    startCheck(async () => { const r = await checkAgentCodeAction(code); setAgent({ code, ok: r.ok, name: r.firstName }); });
  }
  useEffect(() => { if (state?.error) window.scrollTo({ top: 0, behavior: "smooth" }); }, [state]);

  const canNext = step === 0 ? true
    : step === 1 ? isValidCPF(vals.cpf) && vals.full_name.trim().length >= 5 && onlyDigits(vals.phone).length >= 10 && agent.ok !== false
    : step === 2 ? rendaOk
    : true;

  return (
    <form action={action} className="space-y-6">
      {/* campos persistidos em todos os passos */}
      <input type="hidden" name="principal_cents" value={principal} />
      <input type="hidden" name="term_months" value={term} />
      <input type="hidden" name="agent_code" value={agent.code} />
      {step !== 1 && (<><input type="hidden" name="cpf" value={vals.cpf} /><input type="hidden" name="full_name" value={vals.full_name} /><input type="hidden" name="phone" value={vals.phone} /></>)}
      {step !== 3 && <input type="hidden" name="email" value={vals.email} />}
      {step !== 2 && (
        <>
          <input type="hidden" name="income_source" value={renda.fonte} />
          <input type="hidden" name="income_cnpj" value={renda.cnpj} />
          <input type="hidden" name="income_company" value={renda.empresa} />
        </>
      )}
      <input type="hidden" name="employment_months" value={totalMeses} />
      <input type="hidden" name="gross_income_cents" value={brutoCents} />

      <ol className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.08em]">
        {STEPS.map((s, i) => (
          <li key={s} className="flex items-center gap-2">
            <span className={`grid place-items-center w-6 h-6 rounded-full text-[11px] ${i < step ? "bg-green text-white" : i === step ? "bg-navy text-white" : "bg-line text-muted"}`}>{i < step ? <Check size={13} /> : i + 1}</span>
            <span className={i === step ? "text-navy" : "text-muted"}>{s}</span>
            {i < STEPS.length - 1 && <span className="w-6 h-px bg-line" aria-hidden />}
          </li>
        ))}
      </ol>

      {state?.error && <Alert kind="danger">{state.error}</Alert>}

      <AnimatePresence mode="wait" initial={false}>
        <motion.div key={step} initial={{ opacity: 0, x: 16 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -16 }} transition={{ duration: 0.3, ease: EASE }}>
          {step === 0 && (
            <section className="card p-6 space-y-5">
              <div><h1 className="text-2xl font-extrabold text-navy">Quanto você precisa?</h1><p className="text-muted text-sm mt-1">Arraste e veja a parcela na hora. Na próxima etapa você escolhe entre prestações via Pix ou cartão de crédito, com total e CET à vista antes de aceitar.</p></div>
              <LoanPicker limits={limits} rate={rate} principal={principal} term={term} onPrincipal={setPrincipal} onTerm={setTerm} detailed={false} />
            </section>
          )}

          {step === 1 && (
            <section className="card p-6 space-y-4">
              <div><h1 className="text-2xl font-extrabold text-navy">Seus dados</h1><p className="text-muted text-sm mt-1">Digite o CPF e tentamos preencher o restante para você.</p></div>
              <Field label="CPF">
                <div className="relative">
                  <input className="input pr-10" name="cpf" inputMode="numeric" placeholder="000.000.000-00" required value={vals.cpf} onChange={(e) => { set("cpf")(e); if (onlyDigits(e.target.value).length === 11) consult(e.target.value); }} onBlur={(e) => consult(e.target.value)} />
                  <span className="absolute right-3 top-1/2 -translate-y-1/2 text-muted">{looking ? <span className="block w-4 h-4 rounded-full border-2 border-green border-t-transparent animate-spin" aria-label="Consultando" /> : <Search size={16} />}</span>
                </div>
              </Field>
              <Feedback show={!!note} kind={note?.kind ?? "ok"}>{note?.text}</Feedback>
              <Field label="Nome completo"><input className="input" name="full_name" required minLength={5} value={vals.full_name} onChange={set("full_name")} autoComplete="name" /></Field>
              <div className="grid sm:grid-cols-2 gap-4">
                <Field label="Celular com DDD"><input className="input" name="phone" inputMode="tel" placeholder="(11) 99999-9999" required value={vals.phone} onChange={set("phone")} autoComplete="tel" /></Field>
                <Field label="E-mail"><input className="input" type="email" value={vals.email} onChange={set("email")} autoComplete="email" /></Field>
              </div>
              <Field label="ID do agente que indicou você" hint="Opcional. Formato WC1001. Quem indicou acompanha seu pedido.">
                <div className="relative">
                  <input className={`input pr-10 uppercase ${agent.ok === true ? "border-green" : agent.ok === false ? "border-danger" : ""}`} value={agent.code} onChange={(e) => setAgent({ code: e.target.value.toUpperCase(), ok: null })} onBlur={(e) => verifyAgent(e.target.value)} placeholder="WC1001" />
                  <span className="absolute right-3 top-1/2 -translate-y-1/2">{checking ? <span className="block w-4 h-4 rounded-full border-2 border-green border-t-transparent animate-spin" /> : agent.ok === true ? <BadgeCheck size={18} className="text-green" /> : null}</span>
                </div>
                {agent.ok === true && agent.name && <span className="block text-xs text-green mt-1">Indicação de {agent.name} confirmada.</span>}
                {agent.ok === false && <span className="block text-xs text-danger mt-1">ID não encontrado. Confira com quem indicou você ou deixe em branco.</span>}
              </Field>
            </section>
          )}

          {step === 2 && (
            <section className="card p-6 space-y-4">
              <div>
                <h1 className="text-2xl font-extrabold text-navy">Sua renda</h1>
                <p className="text-muted text-sm mt-1">É com isso que definimos o valor e a taxa do seu crédito. Quanto mais exato, melhor a condição.</p>
              </div>
              <Field label="De onde vem sua renda">
                <select className="input" name="income_source" required value={renda.fonte} onChange={setR("fonte")}>
                  <option value="">Selecione</option>
                  {FONTES.map((f) => <option key={f.v} value={f.v}>{f.label}</option>)}
                </select>
              </Field>
              {renda.fonte && (
                <motion.div initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.25, ease: EASE }} className="space-y-4">
                  {precisaCnpj && (
                    <div className="grid sm:grid-cols-2 gap-4">
                      <Field label="CNPJ" hint={renda.fonte === "clt" ? "da empresa onde você trabalha" : "da sua empresa"}>
                        <input className="input tabular-nums" name="income_cnpj" inputMode="numeric" placeholder="00.000.000/0000-00" required value={renda.cnpj} onChange={setR("cnpj")} />
                      </Field>
                      <Field label="Nome da empresa">
                        <input className="input" name="income_company" value={renda.empresa} onChange={setR("empresa")} />
                      </Field>
                    </div>
                  )}
                  <div className="grid sm:grid-cols-2 gap-4">
                    <Field label="Há quanto tempo" hint="tempo nessa fonte de renda">
                      <div className="flex gap-2">
                        <input className="input tabular-nums" inputMode="numeric" placeholder="anos" value={renda.anos} onChange={setR("anos")} aria-label="Anos" />
                        <input className="input tabular-nums" inputMode="numeric" placeholder="meses" value={renda.meses} onChange={setR("meses")} aria-label="Meses" />
                      </div>
                    </Field>
                    <Field label="Renda bruta mensal" hint="antes dos descontos">
                      <div className="relative">
                        <span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm text-muted">R$</span>
                        <input className="input !pl-9 tabular-nums" inputMode="numeric" placeholder="0,00" required value={renda.bruto} onChange={setR("bruto")} />
                      </div>
                    </Field>
                  </div>
                  {brutoCents > 0 && (
                    <p className="rounded-xl bg-bg p-3 text-xs text-muted">
                      A prestação de <b className="text-navy">{formatBRL(sim.regular_installment_cents)}</b> fica em{" "}
                      <b className={comprometido > 0.3 ? "text-danger" : "text-green"}>{Math.round(comprometido * 100)}%</b>{" "}
                      da sua renda bruta.{comprometido > 0.3 && " Acima de 30% costuma apertar; dá para alongar o prazo na etapa anterior."}
                    </p>
                  )}
                </motion.div>
              )}
            </section>
          )}

          {step === 3 && (
            <section className="card p-6 space-y-4">
              <div><h1 className="text-2xl font-extrabold text-navy">Crie seu acesso</h1><p className="text-muted text-sm mt-1">Com ele você escolhe como receber, cadastra a chave Pix e acompanha tudo.</p></div>
              <div className="rounded-xl bg-bg p-4 text-sm grid sm:grid-cols-2 gap-2">
                <div><span className="text-muted">Crédito:</span> <b className="text-navy">{formatBRL(principal)} em {term}x (prestação de {formatBRL(sim.regular_installment_cents)})</b></div>
                <div><span className="text-muted">Nome:</span> <b className="text-navy">{vals.full_name}</b></div>
                <div><span className="text-muted">Celular:</span> <b className="text-navy">{vals.phone}</b></div>
                <div><span className="text-muted">Agente:</span> <b className="text-navy">{agent.ok ? `${agent.name} (${agent.code})` : "sem indicação"}</b></div>
              </div>
              <Field label="E-mail (será seu login)"><input className="input" name="email" type="email" required value={vals.email} onChange={set("email")} autoComplete="username" /></Field>
              <Field label="Senha" hint="Mínimo de 8 caracteres"><input className="input" name="password" type="password" minLength={8} required autoComplete="new-password" /></Field>
              <label className="flex items-start gap-2 text-xs text-muted"><input type="checkbox" name="consent" className="mt-0.5 accent-green" required /> Autorizo a WorldCred (World Serviços de Crédito LTDA) a consultar meus dados para análise de crédito e a entrar em contato por SMS e telefone, conforme a LGPD.</label>
            </section>
          )}
        </motion.div>
      </AnimatePresence>

      <div className="flex items-center justify-between gap-3">
        <button type="button" className="btn-outline" onClick={() => setStep((s) => Math.max(0, s - 1))} disabled={step === 0 || pending}>Voltar</button>
        {step < 3
          ? <button type="button" className="btn-green !px-6" disabled={!canNext} onClick={() => { if (step === 1 && agent.code && agent.ok === null) verifyAgent(agent.code); setStep(step + 1); }}>Continuar</button>
          : <button className="btn-green !px-6" disabled={pending}>{pending ? "Criando sua conta…" : "Concluir e escolher como pagar"}</button>}
      </div>
    </form>
  );
}
