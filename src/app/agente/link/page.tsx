import { requireRole } from "@/lib/auth";
import { adminClient } from "@/lib/supabase/admin";
import { PageTitle, Kpi, Empty, Money } from "@/components/ui";
import { PageEnter } from "@/components/motion";
import { LinkPanel } from "./link-panel";
import { env } from "@/lib/env";
import { formatDateTimeBR } from "@/lib/finance/dates";
import { gradeLead } from "@/lib/services/lead-grade";
import { GRADE_TONE } from "@/components/lead-cards";

export const metadata = { title: "Meu link · WorldCred" };

export default async function MeuLink() {
  const s = await requireRole(["agent"], { mfa: false });
  const db = adminClient();

  const { data: perfil } = await db.from("profiles")
    .select("full_name, referral_slug, referral_code").eq("id", s.userId).single();

  const [{ data: leads }, { data: clientes }] = await Promise.all([
    db.from("leads").select("id, full_name, amount_cents, term_months, status, created_at, income_source, employment_months")
      .or(`source_agent.eq.${s.userId},assigned_to.eq.${s.userId}`)
      .order("created_at", { ascending: false }).limit(50),
    db.from("agent_customers").select("customer_id").eq("agent_id", s.userId),
  ]);

  const url = `${env.appUrl}/a/${perfil?.referral_slug ?? ""}`;
  const convertidos = (leads ?? []).filter((l) => l.status === "converted").length;
  const total = (leads ?? []).length;

  return (
    <PageEnter>
      <PageTitle
        title="Meu link de indicação"
        subtitle="Quem entra por ele já chega com a sua indicação registrada — é assim que a comissão fica no seu nome."
      />

      <LinkPanel url={url} codigo={perfil?.referral_code ?? ""} nome={perfil?.full_name ?? ""} />

      <div className="mt-4 grid gap-3 sm:grid-cols-3">
        <Kpi label="Pedidos pelo seu link" value={total} hint="desde sempre" />
        <Kpi label="Viraram cliente" value={convertidos} hint={total ? `${Math.round((convertidos / total) * 100)}% dos pedidos` : "nenhum ainda"} />
        <Kpi label="Clientes na sua carteira" value={(clientes ?? []).length} hint="incluindo os que vieram por outros caminhos" />
      </div>

      <h2 className="mb-3 mt-8 text-sm font-bold uppercase tracking-[0.08em] text-muted">
        Pedidos recentes
      </h2>
      {!leads?.length ? (
        <Empty>Ainda não chegou ninguém pelo seu link. Compartilhe e acompanhe por aqui.</Empty>
      ) : (
        <div className="card overflow-x-auto">
          <table className="table">
            <thead>
              <tr><th>Quando</th><th>Nome</th><th>Pediu</th><th>Perfil</th><th>Situação</th></tr>
            </thead>
            <tbody>
              {leads.map((l) => {
                // o agente sempre é o dono aqui, então a faixa é a da renda
                const g = gradeLead({
                  income_source: l.income_source,
                  employment_months: l.employment_months,
                  agent_id: s.userId,
                });
                const tone = GRADE_TONE[g.grade];
                return (
                  <tr key={l.id}>
                    <td className="text-xs text-muted">{formatDateTimeBR(l.created_at)}</td>
                    <td className="font-semibold">{l.full_name}</td>
                    <td>{l.amount_cents ? <><Money cents={l.amount_cents} /> em {l.term_months}x</> : "—"}</td>
                    <td>
                      <span className={`badge ${tone.chip}`}>
                        <tone.Icon size={11} className="mr-1" />
                        {g.motivo}
                      </span>
                    </td>
                    <td className="text-xs">
                      {l.status === "converted" ? <span className="font-semibold text-green">virou cliente</span>
                        : l.status === "discarded" ? <span className="text-muted">descartado</span>
                        : <span className="text-muted">em análise</span>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </PageEnter>
  );
}
