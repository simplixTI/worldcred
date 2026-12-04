import Link from "next/link";
import { adminClient } from "@/lib/supabase/admin";
import { PageTitle, Empty, StatusBadge, Money } from "@/components/ui";
import { PageEnter } from "@/components/motion";
import { GradeTiles, LeadCards, type LeadCard } from "@/components/lead-cards";
import { gradeLead, GRADE_ORDEM, type LeadGrade } from "@/lib/services/lead-grade";
import { INCOME_SOURCE, type IncomeSource } from "@/lib/services/clients.types";
import { maskCPF, maskPhone } from "@/lib/utils/mask";
import { formatDateTimeBR } from "@/lib/finance/dates";
import { assignLead, discardLead } from "../actions";
import { env } from "@/lib/env";

export const metadata = { title: "Leads · WorldCred" };

const LABEL: Record<string, string> = {
  new: "Novo", assigned: "Atribuído", converted: "Virou cliente", discarded: "Descartado",
};

/** "CLT há 3 anos", "PJ há 8 meses" — o que a faixa está lendo, em uma linha. */
function textoRenda(l: { income_source: string | null; employment_months: number | null; gross_income_cents: number | null }) {
  if (!l.income_source) return null;
  const fonte = (INCOME_SOURCE[l.income_source as IncomeSource] ?? l.income_source).split(" ·")[0];
  const m = l.employment_months ?? 0;
  const tempo = m >= 12 ? `${Math.floor(m / 12)} ano${Math.floor(m / 12) > 1 ? "s" : ""}` : m ? `${m} meses` : null;
  const renda = l.gross_income_cents
    ? ` · ${(l.gross_income_cents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 })}/mês`
    : "";
  return `${fonte}${tempo ? ` há ${tempo}` : ""}${renda}`;
}

export default async function AdminLeads({ searchParams }: { searchParams: Promise<{ faixa?: string }> }) {
  const sp = await searchParams;
  const db = adminClient();
  const [{ data: leads }, { data: agents }] = await Promise.all([
    db.from("leads").select("*, agent:profiles!leads_assigned_to_fkey(full_name)")
      .order("created_at", { ascending: false }).limit(200),
    db.from("profiles").select("id, full_name, referral_slug").eq("role", "agent").eq("active", true).order("full_name"),
  ]);

  const todos = (leads ?? []).map((l) => {
    const agentId = (l.assigned_to as string | null) ?? (l.source_agent as string | null);
    const g = gradeLead({
      income_source: l.income_source,
      employment_months: l.employment_months,
      agent_id: agentId,
    });
    return {
      ...g,
      card: {
        id: l.id,
        nome: l.full_name,
        cpf: l.cpf ? maskCPF(l.cpf) : null,
        telefone: l.phone ? maskPhone(l.phone) : null,
        email: l.email,
        valor_cents: l.amount_cents,
        prazo: l.term_months,
        origem: l.source_slug,
        quando: formatDateTimeBR(l.created_at),
        status: l.status,
        grade: g.grade,
        qualidade: g.qualidade,
        motivo: g.motivo,
        rendaTexto: textoRenda(l),
        agente: (l.agent as unknown as { full_name: string } | null)?.full_name ?? null,
      } as LeadCard,
      status: l.status as string,
      bruto: l,
    };
  });

  const abertos = todos.filter((t) => t.status === "new" || t.status === "assigned");
  const historico = todos.filter((t) => t.status === "converted" || t.status === "discarded");
  const visiveis = sp.faixa ? abertos.filter((t) => t.grade === sp.faixa) : abertos;

  const conta = (g: LeadGrade) => abertos.filter((t) => t.grade === g).length;
  const qs = (faixa?: string) => (faixa ? `/admin/leads?faixa=${encodeURIComponent(faixa)}` : "/admin/leads");

  return (
    <PageEnter>
      <PageTitle
        title="Leads"
        subtitle="Pedidos vindos do site. A faixa lê a renda; o vermelho é lead sem agente — trabalho nosso parado, não lead ruim."
        action={sp.faixa ? <Link href="/admin/leads" className="btn-outline !py-2">Ver todas as faixas</Link> : undefined}
      />

      <GradeTiles
        tiles={GRADE_ORDEM.map((g) => ({
          grade: g,
          n: conta(g),
          href: qs(sp.faixa === g ? undefined : g),
          ativo: sp.faixa === g,
        }))}
      />

      <h2 className="mb-3 mt-6 text-sm font-bold uppercase tracking-[0.08em] text-muted">
        {visiveis.length} em aberto{sp.faixa ? ` · ${sp.faixa}` : ""}
      </h2>
      {visiveis.length === 0 ? (
        <Empty>
          {abertos.length === 0
            ? "Nenhum lead ainda. Eles chegam pelo formulário do site e pelos links de indicação dos agentes."
            : "Nenhum lead nesta faixa."}
        </Empty>
      ) : (
        <LeadCards
          leads={visiveis.map((t) => t.card)}
          agentes={(agents ?? []).map((a) => ({ id: a.id, full_name: a.full_name }))}
          atribuir={assignLead}
          descartar={discardLead}
        />
      )}

      {historico.length > 0 && (
        <>
          <h2 className="mb-2 mt-8 text-sm font-bold uppercase tracking-[0.08em] text-muted">Histórico</h2>
          <div className="card overflow-x-auto">
            <table className="table">
              <thead><tr><th>Quando</th><th>Nome</th><th>Pedido</th><th>Renda</th><th>Agente</th><th>Status</th></tr></thead>
              <tbody>
                {historico.map((t) => (
                  <tr key={t.card.id}>
                    <td className="text-xs text-muted">{t.card.quando}</td>
                    <td>{t.card.nome}</td>
                    <td>{t.card.valor_cents ? <><Money cents={t.card.valor_cents} /> em {t.card.prazo}x</> : "—"}</td>
                    <td className="text-xs">{t.card.rendaTexto ?? "—"}</td>
                    <td>{t.card.agente ?? "—"}</td>
                    <td>
                      <StatusBadge status={t.status} overrideLabel={LABEL[t.status]} />
                      {t.bruto.note ? <div className="text-xs text-muted">{t.bruto.note}</div> : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      <div className="card mt-8 p-4 text-sm">
        <h2 className="mb-2 font-semibold text-navy">Links de indicação dos agentes</h2>
        <p className="mb-3 text-xs text-muted">
          Quem entra por esses links já chega com o agente apontado — e nasce fora do vermelho.
        </p>
        <ul className="grid gap-2 sm:grid-cols-2">
          {(agents ?? []).map((a) => (
            <li key={a.id} className="flex items-center justify-between gap-2 rounded-lg border border-line px-3 py-2">
              <span>{a.full_name}</span>
              <code className="text-xs text-navy">{env.appUrl}/a/{a.referral_slug}</code>
            </li>
          ))}
        </ul>
      </div>
    </PageEnter>
  );
}
