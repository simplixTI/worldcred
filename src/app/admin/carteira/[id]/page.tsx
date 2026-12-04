import Link from "next/link";
import { notFound } from "next/navigation";
import { adminClient } from "@/lib/supabase/admin";
import { PageTitle, Kpi, StatusBadge, Alert, Money } from "@/components/ui";
import { TONE, type Situacao } from "@/components/portfolio-tone";
import { PageEnter } from "@/components/motion";
import { SettleButton } from "./settle";
import { ChargeButton } from "./charge";
import { KIND_LABEL, KIND_HINT, type ContractKind } from "@/lib/services/portfolio";
import { formatBRL } from "@/lib/finance/money";
import { todaySP, formatDateBR, daysOverdue } from "@/lib/finance/dates";
import { ArrowLeft, Phone, FileSpreadsheet } from "lucide-react";

interface Inst {
  id: string; number: number; due_date: string; amount_cents: number;
  principal_cents: number; interest_cents: number; paid_cents: number;
  status: string; paid_at: string | null; imported: boolean; imported_note: string | null;
}

export default async function ContratoCarteira({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const db = adminClient();

  const [{ data: c }, { data: parcelas }] = await Promise.all([
    db.from("contracts").select("*, customers(*)").eq("id", id).maybeSingle(),
    db.from("installments").select("*").eq("contract_id", id).order("number"),
  ]);
  if (!c) notFound();

  const cliente = c.customers as Record<string, string | null>;
  const insts = (parcelas ?? []) as Inst[];
  const today = todaySP();

  // Encadeamento das renegociações: para trás pelo replaces_contract_id, para frente
  // pelo contrato que aponta para este.
  const [{ data: anterior }, { data: posterior }] = await Promise.all([
    c.replaces_contract_id
      ? db.from("contracts").select("id, number, kind, principal_cents, legacy_ref").eq("id", c.replaces_contract_id).maybeSingle()
      : Promise.resolve({ data: null }),
    db.from("contracts").select("id, number, kind, principal_cents").eq("replaces_contract_id", id).maybeSingle(),
  ]);

  const atrasadas = insts.filter((i) => ["open", "partial"].includes(i.status) && i.due_date < today);
  const abertas = insts.filter((i) => ["open", "partial"].includes(i.status));
  const atrasoCents = atrasadas.reduce((s, i) => s + (i.amount_cents - i.paid_cents), 0);
  const recebido = insts.reduce((s, i) => s + i.paid_cents, 0);
  const jurosRecebido = insts.reduce(
    (s, i) => s + (i.amount_cents > 0 ? Math.floor((i.interest_cents * i.paid_cents) / i.amount_cents) : 0), 0);

  const situacao: Situacao = posterior ? "quitado"
    : c.status === "settled" ? "quitado"
    : atrasadas.length > 0 ? "atrasado"
    : abertas.length > 0 ? "em dia"
    : "sem cobranca";
  const tone = TONE[situacao];
  const kind = c.kind as ContractKind;
  const legacy = (c.legacy_ref ?? {}) as Record<string, string | number>;
  const cond = (c.conditions ?? {}) as Record<string, unknown>;
  const movimentos = (cond.movimentos ?? []) as { descricao: string; valor_cents: number | null; aquisicao: string | null }[];

  return (
    <PageEnter>
      <Link href="/admin" className="mb-4 inline-flex items-center gap-1.5 text-sm font-semibold text-muted hover:text-navy">
        <ArrowLeft size={14} /> Carteira
      </Link>

      <PageTitle
        title={cliente.nickname || cliente.full_name || "Cliente"}
        subtitle={`${c.number} · ${KIND_LABEL[kind] ?? kind} · ${KIND_HINT[kind] ?? ""}`}
        action={
          <span className={`badge !px-3 !py-1.5 !text-sm ${tone.chip}`}>
            <tone.Icon size={14} className="mr-1.5" />
            {situacao === "atrasado" && atrasadas.length
              ? `${atrasadas.length} ${atrasadas.length === 1 ? "parcela" : "parcelas"} em atraso`
              : tone.label}
          </span>
        }
      />

      {situacao === "atrasado" && (
        <div className="mb-4">
          <Alert kind="danger">
            <b>{formatBRL(atrasoCents)}</b> vencidos e não pagos em {atrasadas.length}{" "}
            {atrasadas.length === 1 ? "parcela" : "parcelas"}. A mais antiga venceu em{" "}
            {formatDateBR(atrasadas[0].due_date)} ({daysOverdue(atrasadas[0].due_date)} dias).
          </Alert>
        </div>
      )}
      {posterior && (
        <div className="mb-4">
          <Alert kind="info">
            Esta etapa foi renegociada. O contrato vigente é{" "}
            <Link href={`/admin/carteira/${posterior.id}`} className="font-semibold underline">{posterior.number}</Link>{" "}
            ({KIND_LABEL[posterior.kind as ContractKind]}, {formatBRL(posterior.principal_cents)}).
          </Alert>
        </div>
      )}

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Kpi label="Saldo devedor" cents={c.outstanding_cents ?? 0} hint="principal em aberto" />
        <Kpi label="Em atraso" cents={atrasoCents} hint={`${atrasadas.length} parcelas vencidas`} />
        <Kpi label="Recebido" cents={recebido} hint={`${formatBRL(jurosRecebido)} de juros`} />
        <Kpi
          label="Taxa"
          value={`${(Number(c.monthly_rate) * 100).toFixed(2).replace(".", ",")}%`}
          hint={`a.m. · ${c.term_months ? `${c.term_months} parcelas` : "sem prazo"}`}
        />
      </div>

      <div className="mt-6 grid gap-4 lg:grid-cols-[1fr_300px]">
        <section className="card overflow-hidden">
          <div className="flex items-center justify-between border-b border-line px-4 py-3">
            <h2 className="text-sm font-bold uppercase tracking-[0.08em] text-muted">Parcelas</h2>
            <span className="text-xs text-muted">
              {insts.filter((i) => i.status === "paid").length} pagas · {abertas.length} abertas
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-line text-left text-[11px] uppercase tracking-[0.06em] text-muted">
                  <th className="px-4 py-2 font-semibold">#</th>
                  <th className="px-3 py-2 font-semibold">Vencimento</th>
                  <th className="px-3 py-2 text-right font-semibold">Valor</th>
                  <th className="px-3 py-2 text-right font-semibold">Juros</th>
                  <th className="px-3 py-2 text-right font-semibold">Amortização</th>
                  <th className="px-3 py-2 text-right font-semibold">Pago</th>
                  <th className="px-4 py-2 font-semibold">Situação</th>
                  <th className="px-4 py-2 font-semibold"><span className="sr-only">Ações</span></th>
                </tr>
              </thead>
              <tbody>
                {insts.map((i) => {
                  const vencida = ["open", "partial"].includes(i.status) && i.due_date < today;
                  // linha verde = entrou dinheiro; vermelha = venceu e não pagou
                  const linha = i.status === "paid" ? "bg-green-soft/35"
                    : vencida ? "bg-danger-soft/50"
                    : i.status === "cancelled" ? "opacity-55"
                    : "";
                  return (
                    <tr key={i.id} className={`border-b border-line/60 last:border-0 ${linha}`}>
                      <td className="px-4 py-2 tabular-nums text-muted">{i.number}</td>
                      <td className={`px-3 py-2 tabular-nums ${vencida ? "font-semibold text-danger" : ""}`}>
                        {formatDateBR(i.due_date)}
                        {vencida && <span className="ml-1.5 text-[11px]">{daysOverdue(i.due_date)}d</span>}
                      </td>
                      <td className="px-3 py-2 text-right"><Money cents={i.amount_cents} /></td>
                      <td className="px-3 py-2 text-right text-muted"><Money cents={i.interest_cents} /></td>
                      <td className="px-3 py-2 text-right text-muted"><Money cents={i.principal_cents} /></td>
                      <td className={`px-3 py-2 text-right ${i.paid_cents > 0 ? "font-semibold text-green" : "text-muted"}`}>
                        <Money cents={i.paid_cents} />
                      </td>
                      <td className="px-4 py-2">
                        <StatusBadge status={i.status} overrideLabel={vencida ? "Vencida" : undefined} />
                        {i.imported_note && (
                          <span className="ml-1.5 text-[10px] text-muted" title={i.imported_note}>·  {i.imported_note}</span>
                        )}
                      </td>
                      <td className="px-4 py-2">
                        {["open", "partial"].includes(i.status) && (
                          <div className="flex flex-col gap-1.5">
                            <div className="flex gap-1.5">
                              <ChargeButton
                                installmentId={i.id}
                                numero={i.number}
                                restanteCents={i.amount_cents - i.paid_cents}
                                temTelefone={Boolean(cliente.phone)}
                              />
                              <SettleButton
                                installmentId={i.id}
                                numero={i.number}
                                restanteCents={i.amount_cents - i.paid_cents}
                                vencimento={i.due_date}
                                hoje={today}
                              />
                            </div>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {insts.some((i) => i.imported) && (
            <p className="border-t border-line px-4 py-2.5 text-[11px] text-muted">
              Parcelas importadas da planilha: a ficha não registra a data da baixa, então a data de pagamento
              mostrada é o vencimento.
            </p>
          )}
        </section>

        <aside className="space-y-4">
          <div className="card p-4">
            <h3 className="mb-3 text-xs font-bold uppercase tracking-[0.08em] text-muted">Cliente</h3>
            <dl className="space-y-2 text-sm">
              <Linha rotulo="Nome" valor={cliente.full_name} />
              <Linha rotulo="CPF" valor={cliente.cpf} falta="não informado" />
              <Linha
                rotulo="Telefone"
                valor={cliente.phone}
                falta="sem telefone · régua de WhatsApp não alcança"
                Icon={cliente.phone ? Phone : undefined}
              />
              <Linha rotulo="Endereço" valor={cliente.address} falta="não informado" />
              <Linha rotulo="RG" valor={cliente.document_rg} falta="não informado" />
            </dl>
          </div>

          <div className="card p-4">
            <h3 className="mb-3 text-xs font-bold uppercase tracking-[0.08em] text-muted">Operação</h3>
            <dl className="space-y-2 text-sm">
              <Linha rotulo="Responsável" valor={c.responsible_name} falta="sem responsável" />
              <Linha rotulo="Rateio de sócios" valor={c.partner_split} falta="não informado" />
              <Linha rotulo="Principal da etapa" valor={formatBRL(c.principal_cents)} />
              <Linha rotulo="Contratado" valor={formatBRL(c.total_cents)} />
              {typeof cond.na_rua_cents === "number" && (
                <Linha rotulo="Na rua (planilha)" valor={formatBRL(cond.na_rua_cents)} />
              )}
              <div className="flex justify-between gap-2">
                <dt className="text-muted">Status</dt>
                <dd><StatusBadge status={c.status} /></dd>
              </div>
            </dl>
            {c.origin === "planilha" && (
              <p className="mt-3 flex items-start gap-1.5 border-t border-line pt-2.5 text-[11px] text-muted">
                <FileSpreadsheet size={12} className="mt-0.5 shrink-0" />
                Importado da ficha &ldquo;A a Z&rdquo;, linha {legacy.ficha_linha}
                {legacy.rotulo ? ` · etapa ${legacy.etapa} (${legacy.rotulo})` : ""}
              </p>
            )}
          </div>

          {anterior && (
            <div className="card p-4">
              <h3 className="mb-2 text-xs font-bold uppercase tracking-[0.08em] text-muted">Etapa anterior</h3>
              <Link href={`/admin/carteira/${anterior.id}`} className="block rounded-xl px-2.5 py-2 text-sm hover:bg-bg">
                <div className="font-semibold text-navy">{anterior.number}</div>
                <div className="text-[11px] text-muted">
                  {KIND_LABEL[anterior.kind as ContractKind]} · {formatBRL(anterior.principal_cents)}
                </div>
              </Link>
            </div>
          )}

          {movimentos.length > 0 && (
            <div className="card p-4">
              <h3 className="mb-2 text-xs font-bold uppercase tracking-[0.08em] text-muted">Movimentos da ficha</h3>
              <ul className="space-y-1.5 text-[12px]">
                {movimentos.map((m, i) => (
                  <li key={i} className="flex justify-between gap-2">
                    <span className="truncate text-muted">
                      {m.descricao}
                      {m.aquisicao && <span className="ml-1 opacity-70">{formatDateBR(m.aquisicao)}</span>}
                    </span>
                    {m.valor_cents !== null && (
                      <span className={`shrink-0 tabular-nums font-semibold ${m.valor_cents < 0 ? "text-green" : "text-navy"}`}>
                        {formatBRL(m.valor_cents)}
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </aside>
      </div>
    </PageEnter>
  );
}

function Linha({ rotulo, valor, falta, Icon }: {
  rotulo: string; valor?: string | null; falta?: string; Icon?: React.ComponentType<{ size?: number; className?: string }>;
}) {
  return (
    <div className="flex justify-between gap-2">
      <dt className="shrink-0 text-muted">{rotulo}</dt>
      <dd className={`text-right ${valor ? "font-semibold text-navy" : "text-[11px] italic text-danger"}`}>
        {Icon && valor && <Icon size={11} className="mr-1 inline text-green" />}
        {valor || falta || "—"}
      </dd>
    </div>
  );
}
