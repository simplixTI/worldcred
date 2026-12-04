import Link from "next/link";
import { notFound } from "next/navigation";
import { PageTitle, Kpi, Alert, Money, Empty } from "@/components/ui";
import { PageEnter } from "@/components/motion";
import { TONE, type Situacao } from "@/components/portfolio-tone";
import { ClientForm } from "../client-form";
import { getClient, activeAgents } from "@/lib/services/clients";
import { INCOME_SOURCE, type IncomeSource } from "@/lib/services/clients.types";
import { qualidadeDaRenda } from "@/lib/services/lead-grade";
import { GRADE_TONE } from "@/components/lead-cards";
import { KIND_LABEL, type ContractKind } from "@/lib/services/portfolio";
import { formatBRL } from "@/lib/finance/money";
import { formatCNPJ } from "@/lib/utils/mask";
import { formatDateBR } from "@/lib/finance/dates";
import { ArrowLeft, FileSpreadsheet, UserCheck, Wallet } from "lucide-react";

export const metadata = { title: "Cliente · WorldCred" };

export default async function ClienteFicha({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [r, agentes] = await Promise.all([getClient(id), activeAgents()]);
  if (!r) notFound();
  const { cliente, contratos, faltando, desde, agente } = r;

  const saldo = contratos.reduce((s, c) => s + Number(c.saldo_devedor_cents), 0);
  const atraso = contratos.reduce((s, c) => s + Number(c.atraso_cents), 0);
  const recebido = contratos.reduce((s, c) => s + Number(c.recebido_cents), 0);
  const legacy = (cliente.legacy_ref ?? {}) as Record<string, string | number>;

  return (
    <PageEnter>
      <Link href="/admin/clientes" className="mb-4 inline-flex items-center gap-1.5 text-sm font-semibold text-muted hover:text-navy">
        <ArrowLeft size={14} /> Clientes
      </Link>

      <PageTitle
        title={cliente.nickname || cliente.full_name}
        subtitle={cliente.nickname && cliente.full_name !== cliente.nickname ? cliente.full_name : undefined}
        action={
          <span className="flex flex-wrap items-center gap-2">
            {agente
              ? <span className="badge bg-navy/10 text-navy">
                  indicado por {agente.full_name}{agente.referral_code ? ` · ${agente.referral_code}` : ""}
                </span>
              : <span className="badge bg-bg text-muted">sem indicação</span>}
            {cliente.user_id
              ? <span className="badge bg-green-soft text-green"><UserCheck size={12} className="mr-1" />tem acesso ao portal</span>
              : <span className="badge bg-bg text-muted">sem acesso ao portal</span>}
          </span>
        }
      />

      {faltando.length > 0 && (
        <div className="mb-4">
          <Alert kind="warn">
            Falta {faltando.join(", ")} neste cadastro.
            {faltando.includes("telefone") && " Sem telefone, a régua de WhatsApp não alcança este cliente."}
          </Alert>
        </div>
      )}

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Kpi label="Saldo devedor" cents={saldo} hint={`${contratos.length} ${contratos.length === 1 ? "contrato" : "contratos"}`} />
        <Kpi label="Em atraso" cents={atraso} hint={atraso > 0 ? "vencido e não pago" : "nada vencido"} />
        <Kpi label="Já recebido" cents={recebido} hint="somando as renegociações" />
        <Kpi label="Cliente desde" value={formatDateBR(desde)} hint={cliente.origin === "planilha" ? "primeiro movimento da ficha A a Z" : "cadastrado no sistema"} />
      </div>

      {/* A renda fica no topo porque é o que decide valor e taxa — sem ela a
          ficha não serve para analisar crédito, e isso precisa doer na vista. */}
      <div className={`card mt-3 flex flex-wrap items-center gap-x-8 gap-y-2 px-5 py-3.5 text-sm ${cliente.gross_income_cents ? "" : "ring-1 ring-warn/30"}`}>
        {cliente.gross_income_cents ? (
          <>
            {/* CLT ou não, em primeiro lugar: é o que mais muda a leitura de risco */}
            {(() => {
              const q = qualidadeDaRenda({
                income_source: cliente.income_source,
                employment_months: cliente.employment_months,
              });
              const t = GRADE_TONE[q.faixa];
              return (
                <span className={`badge ${t.chip}`}>
                  <t.Icon size={12} className="mr-1" />
                  {cliente.income_source === "clt" ? "CLT" : "Não CLT"} · {q.motivo}
                </span>
              );
            })()}
            <span>
              <span className="text-muted">Renda bruta </span>
              <b className="tabular-nums text-navy">{formatBRL(cliente.gross_income_cents)}</b>
              <span className="text-muted">/mês</span>
            </span>
            <span>
              <span className="text-muted">Fonte </span>
              <b className="text-navy">{INCOME_SOURCE[cliente.income_source as IncomeSource] ?? "—"}</b>
            </span>
            {cliente.income_company && (
              <span><span className="text-muted">Empresa </span><b className="text-navy">{cliente.income_company}</b></span>
            )}
            {cliente.income_cnpj && (
              <span className="tabular-nums"><span className="text-muted">CNPJ </span><b className="text-navy">{formatCNPJ(cliente.income_cnpj)}</b></span>
            )}
            {cliente.employment_months ? (
              <span>
                <span className="text-muted">Há </span>
                <b className="text-navy">
                  {cliente.employment_months >= 12
                    ? `${Math.floor(cliente.employment_months / 12)} ano${Math.floor(cliente.employment_months / 12) > 1 ? "s" : ""}`
                    : `${cliente.employment_months} meses`}
                </b>
              </span>
            ) : null}
            {saldo > 0 && (
              <span>
                <span className="text-muted">Dívida sobre a renda </span>
                <b className={saldo / cliente.gross_income_cents > 3 ? "text-danger" : "text-navy"}>
                  {(saldo / cliente.gross_income_cents).toFixed(1).replace(".", ",")}x
                </b>
              </span>
            )}
            <span className="ml-auto text-xs text-muted">
              declarada em {formatDateBR(cliente.income_updated_at ?? cliente.updated_at)}
            </span>
          </>
        ) : (
          <>
            <span className="flex items-center gap-2 font-semibold text-warn">
              <Wallet size={15} /> Renda não informada
            </span>
            <span className="text-muted">
              Sem fonte, tempo e valor não dá para dimensionar o crédito. Preencha no bloco Renda, abaixo.
            </span>
          </>
        )}
      </div>

      <div className="mt-6 grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,420px)]">
        <section className="card p-5">
          <h2 className="mb-4 text-sm font-bold uppercase tracking-[0.08em] text-muted">Cadastro</h2>
          <ClientForm
            cliente={{
              id: cliente.id,
              nickname: cliente.nickname,
              full_name: cliente.full_name,
              cpf: cliente.cpf,
              phone: cliente.phone,
              email: cliente.email,
              address: cliente.address,
              document_rg: cliente.document_rg,
              income_source: cliente.income_source,
              income_cnpj: cliente.income_cnpj,
              income_company: cliente.income_company,
              employment_months: cliente.employment_months,
              gross_income_cents: cliente.gross_income_cents,
            }}
            agentes={agentes}
            agenteAtual={agente?.agent_id ?? null}
          />
          {cliente.origin === "planilha" && (
            <p className="mt-4 flex items-start gap-1.5 border-t border-line pt-3 text-[11px] text-muted">
              <FileSpreadsheet size={12} className="mt-0.5 shrink-0" />
              Importado da ficha &ldquo;A a Z&rdquo;, linha {legacy.ficha_linha}
              {legacy.responsavel ? ` · responsável ${legacy.responsavel}` : ""}
              {legacy.socio ? ` · sócios ${legacy.socio}` : ""}. O que você editar aqui vale a partir de agora;
              a planilha não é mais consultada.
            </p>
          )}
        </section>

        <section>
          <h2 className="mb-3 text-sm font-bold uppercase tracking-[0.08em] text-muted">
            Contratos ({contratos.length})
          </h2>
          {contratos.length === 0 ? (
            <Empty>Este cliente ainda não tem contrato.</Empty>
          ) : (
            <ul className="space-y-3">
              {contratos.map((c) => {
                const tone = TONE[c.situacao as Situacao] ?? TONE["sem cobranca"];
                return (
                  <li key={c.id}>
                    <Link
                      href={`/admin/carteira/${c.id}`}
                      className={`card block overflow-hidden ring-1 ${tone.ring} transition-shadow hover:shadow-lg`}
                    >
                      <div className={`flex items-center justify-between gap-2 px-4 py-2 ${tone.band}`}>
                        <span className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.1em]">
                          <tone.Icon size={13} />
                          {tone.label}
                        </span>
                        <span className="font-mono text-[11px] opacity-70">{c.number}</span>
                      </div>
                      <div className="p-4">
                        <div className="text-xs text-muted">
                          {KIND_LABEL[c.kind as ContractKind] ?? c.kind}
                          {" · "}
                          <span className="tabular-nums">{(Number(c.monthly_rate) * 100).toFixed(2).replace(".", ",")}% a.m.</span>
                        </div>
                        <div className="mt-1 text-2xl font-extrabold leading-none tabular-nums text-navy">
                          {formatBRL(c.saldo_devedor_cents)}
                        </div>
                        <div className="mt-2 flex flex-wrap justify-between gap-x-3 text-xs text-muted">
                          <span>{c.pagas} de {c.parcelas} parcelas</span>
                          {Number(c.atraso_cents) > 0 && (
                            <span className="font-bold text-danger">
                              <Money cents={c.atraso_cents} /> em atraso
                            </span>
                          )}
                        </div>
                      </div>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>
    </PageEnter>
  );
}
