"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { motion, AnimatePresence } from "motion/react";
import { saveClientAction } from "../actions";
import { Alert, Field } from "@/components/ui";
import { Check, Loader2 } from "lucide-react";

export interface ClienteForm {
  id?: string;
  nickname: string | null;
  full_name: string;
  cpf: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  document_rg: string | null;
}

const so = (s: string) => s.replace(/\D/g, "");

/** Máscaras só na digitação; o servidor guarda os dígitos limpos. */
function mascaraCPF(v: string) {
  const d = so(v).slice(0, 11);
  return d.replace(/^(\d{3})(\d)/, "$1.$2").replace(/^(\d{3})\.(\d{3})(\d)/, "$1.$2.$3")
    .replace(/\.(\d{3})(\d)/, ".$1-$2");
}
function mascaraTel(v: string) {
  const d = so(v).replace(/^55/, "").slice(0, 11);
  if (d.length <= 10) return d.replace(/^(\d{2})(\d)/, "($1) $2").replace(/(\d{4})(\d)/, "$1-$2");
  return d.replace(/^(\d{2})(\d)/, "($1) $2").replace(/(\d{5})(\d)/, "$1-$2");
}

export function ClientForm({ cliente }: { cliente: ClienteForm }) {
  const [v, setV] = useState({
    nickname: cliente.nickname ?? "",
    full_name: cliente.full_name ?? "",
    cpf: cliente.cpf ? mascaraCPF(cliente.cpf) : "",
    phone: cliente.phone ? mascaraTel(cliente.phone) : "",
    email: cliente.email ?? "",
    address: cliente.address ?? "",
    document_rg: cliente.document_rg ?? "",
  });
  const [msg, setMsg] = useState<{ error?: string; ok?: string }>();
  const [pending, start] = useTransition();
  const router = useRouter();

  const set = (k: keyof typeof v) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    const raw = e.target.value;
    const val = k === "cpf" ? mascaraCPF(raw) : k === "phone" ? mascaraTel(raw) : raw;
    setV((p) => ({ ...p, [k]: val }));
    setMsg(undefined);
  };

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const r = await saveClientAction({ id: cliente.id, ...v });
          setMsg(r);
          if (r?.ok) { router.refresh(); if (!cliente.id) router.push("/admin/clientes"); }
        });
      }}
    >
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
