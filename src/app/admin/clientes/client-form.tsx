"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { motion, AnimatePresence } from "motion/react";
import { saveClientAction } from "../actions";
import { Alert, Field } from "@/components/ui";
import { Check, Loader2 } from "lucide-react";
import { INCOME_SOURCE, SOURCES_COM_CNPJ, type IncomeSource } from "@/lib/services/clients.types";

export interface ClienteForm {
  id?: string;
  nickname: string | null;
  full_name: string;
  cpf: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  document_rg: string | null;
  income_source: IncomeSource | null;
  income_cnpj: string | null;
  income_company: string | null;
  employment_months: number | null;
  gross_income_cents: number | null;
}

const so = (s: string) => s.replace(/\D/g, "");

/** Máscaras só na digitação; o servidor guarda os dígitos limpos. */
function mascaraCPF(v: string) {
  const d = so(v).slice(0, 11);
  return d.replace(/^(\d{3})(\d)/, "$1.$2").replace(/^(\d{3})\.(\d{3})(\d)/, "$1.$2.$3")
    .replace(/\.(\d{3})(\d)/, ".$1-$2");
}
function mascaraCNPJ(v: string) {
  return so(v).slice(0, 14)
    .replace(/^(\d{2})(\d)/, "$1.$2")
    .replace(/^(\d{2})\.(\d{3})(\d)/, "$1.$2.$3")
    .replace(/\.(\d{3})(\d)/, ".$1/$2")
    .replace(/(\d{4})(\d)/, "$1-$2");
}
function mascaraBRL(v: string) {
  const d = so(v).slice(0, 11);
  if (!d) return "";
  return (Number(d) / 100).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}
function mascaraTel(v: string) {
  const d = so(v).replace(/^55/, "").slice(0, 11);
  if (d.length <= 10) return d.replace(/^(\d{2})(\d)/, "($1) $2").replace(/(\d{4})(\d)/, "$1-$2");
  return d.replace(/^(\d{2})(\d)/, "($1) $2").replace(/(\d{5})(\d)/, "$1-$2");
}

export interface AgenteOpcao { id: string; full_name: string; referral_code: string | null }

export function ClientForm({ cliente, agentes, agenteAtual }: {
  cliente: ClienteForm;
  agentes: AgenteOpcao[];
  agenteAtual: string | null;
}) {
  const [v, setV] = useState({
    nickname: cliente.nickname ?? "",
    full_name: cliente.full_name ?? "",
    cpf: cliente.cpf ? mascaraCPF(cliente.cpf) : "",
    phone: cliente.phone ? mascaraTel(cliente.phone) : "",
    email: cliente.email ?? "",
    address: cliente.address ?? "",
    document_rg: cliente.document_rg ?? "",
    income_source: cliente.income_source ?? "",
    income_cnpj: cliente.income_cnpj ? mascaraCNPJ(cliente.income_cnpj) : "",
    income_company: cliente.income_company ?? "",
    anos: cliente.employment_months ? String(Math.floor(cliente.employment_months / 12)) : "",
    meses: cliente.employment_months ? String(cliente.employment_months % 12) : "",
    bruto: cliente.gross_income_cents ? mascaraBRL(String(cliente.gross_income_cents)) : "",
  });
  const [agente, setAgente] = useState(agenteAtual ?? "");
  const [msg, setMsg] = useState<{ error?: string; ok?: string }>();
  const [pending, start] = useTransition();
  const router = useRouter();

  const set = (k: keyof typeof v) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => {
    const raw = e.target.value;
    const val = k === "cpf" ? mascaraCPF(raw)
      : k === "phone" ? mascaraTel(raw)
      : k === "income_cnpj" ? mascaraCNPJ(raw)
      : k === "bruto" ? mascaraBRL(raw)
      : raw;
    setV((p) => ({ ...p, [k]: val }));
    setMsg(undefined);
  };
  const precisaCnpj = SOURCES_COM_CNPJ.includes(v.income_source as IncomeSource);
  const totalMeses = (Number(v.anos) || 0) * 12 + (Number(v.meses) || 0);

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const { anos, meses, bruto, income_source, ...resto } = v;
          void anos; void meses;
          const r = await saveClientAction({
            id: cliente.id,
            ...resto,
            income_source: (income_source || null) as IncomeSource | null,
            employment_months: totalMeses || null,
            gross_income_cents: Number(so(bruto)) || null,
            agent_id: agente || null,
          });
          setMsg(r);
          if (r?.ok) { router.refresh(); if (!cliente.id) router.push("/admin/clientes"); }
        });
      }}
    >
      <h3 className="text-xs font-bold uppercase tracking-[0.08em] text-muted">Dados pessoais</h3>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Apelido" hint="como a operação chama o cliente no dia a dia">
          <input className="input" value={v.nickname} onChange={set("nickname")} placeholder="ex.: ADRIANA ARAGAO - LUCIANO" />
        </Field>
        <Field label="Nome completo" hint="obrigatório">
          <input className="input" value={v.full_name} onChange={set("full_name")} required />
        </Field>
        <Field label="CPF" hint="validado pelos dígitos verificadores">
          <input className="input tabular-nums" value={v.cpf} onChange={set("cpf")} inputMode="numeric" placeholder="000.000.000-00" />
        </Field>
        <Field label="Telefone" hint="sem DDD assume 21; é por ele que a régua de WhatsApp fala">
          <input className="input tabular-nums" value={v.phone} onChange={set("phone")} inputMode="numeric" placeholder="(21) 99999-9999" />
        </Field>
        <Field label="E-mail">
          <input className="input" type="email" value={v.email} onChange={set("email")} placeholder="opcional" />
        </Field>
        <Field label="RG">
          <input className="input" value={v.document_rg} onChange={set("document_rg")} placeholder="opcional" />
        </Field>
      </div>
      <Field label="Endereço">
        <textarea className="input min-h-20" value={v.address} onChange={set("address")} placeholder="rua, número, bairro" />
      </Field>

      <div className="space-y-3 border-t border-line pt-5">
        <div>
          <h3 className="text-xs font-bold uppercase tracking-[0.08em] text-muted">Renda</h3>
          <p className="mt-1 text-xs text-muted">De onde vem o dinheiro, há quanto tempo e quanto é. É o que sustenta a decisão de valor e taxa.</p>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Fonte de renda">
            <select className="input" value={v.income_source} onChange={set("income_source")}>
              <option value="">Não informada</option>
              {(Object.keys(INCOME_SOURCE) as IncomeSource[]).map((k) => (
                <option key={k} value={k}>{INCOME_SOURCE[k]}</option>
              ))}
            </select>
          </Field>
          <Field label="Renda bruta mensal">
            <div className="relative">
              <span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm text-muted">R$</span>
              <input className="input !pl-9 tabular-nums" inputMode="numeric" placeholder="0,00" value={v.bruto} onChange={set("bruto")} />
            </div>
          </Field>
          {precisaCnpj && (
            <>
              <Field label="CNPJ da fonte pagadora">
                <input className="input tabular-nums" inputMode="numeric" placeholder="00.000.000/0000-00" value={v.income_cnpj} onChange={set("income_cnpj")} />
              </Field>
              <Field label="Nome da empresa">
                <input className="input" value={v.income_company} onChange={set("income_company")} />
              </Field>
            </>
          )}
          <Field label="Tempo nessa renda" hint={totalMeses ? `${totalMeses} meses` : "anos e meses"}>
            <div className="flex gap-2">
              <input className="input tabular-nums" inputMode="numeric" placeholder="anos" value={v.anos} onChange={set("anos")} aria-label="Anos" />
              <input className="input tabular-nums" inputMode="numeric" placeholder="meses" value={v.meses} onChange={set("meses")} aria-label="Meses" />
            </div>
          </Field>
        </div>
      </div>

      <div className="space-y-3 border-t border-line pt-5">
        <div>
          <h3 className="text-xs font-bold uppercase tracking-[0.08em] text-muted">Indicação</h3>
          <p className="mt-1 text-xs text-muted">
            Quem chega pelo link do agente já vem vinculado. Quando o cliente aparece por fora,
            é aqui que você aponta de quem é a indicação — e é por ela que a comissão sai.
          </p>
        </div>
        <Field label="Agente responsável">
          <select className="input" value={agente} onChange={(e) => { setAgente(e.target.value); setMsg(undefined); }}>
            <option value="">Sem indicação</option>
            {agentes.map((a) => (
              <option key={a.id} value={a.id}>
                {a.full_name}{a.referral_code ? ` · ${a.referral_code}` : ""}
              </option>
            ))}
          </select>
        </Field>
      </div>

      <AnimatePresence mode="wait">
        {msg?.ok && (
          <motion.div key="ok" initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>
            <Alert kind="success">{msg.ok}</Alert>
          </motion.div>
        )}
        {msg?.error && (
          <motion.div key="err" initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>
            <Alert kind="danger">{msg.error}</Alert>
          </motion.div>
        )}
      </AnimatePresence>

      <button className="btn-primary" disabled={pending}>
        {pending ? <><Loader2 size={15} className="animate-spin" /> Salvando…</> : <><Check size={15} /> {cliente.id ? "Salvar cadastro" : "Cadastrar cliente"}</>}
      </button>
    </form>
  );
}
