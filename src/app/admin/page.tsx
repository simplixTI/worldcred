import Link from "next/link";
import { PageTitle, Kpi, Empty, Alert } from "@/components/ui";
import { SituacaoTiles, PortfolioCards, type CardRow, type Situacao } from "@/components/portfolio";
import { listPortfolio, portfolioTotals, portfolioBy, responsibleNames, KIND_LABEL, KIND_HINT, type ContractKind } from "@/lib/services/portfolio";
import { getSetting } from "@/lib/services/settings";
import { formatBRL } from "@/lib/finance/money";
import { todaySP, formatDateBR, daysOverdue } from "@/lib/finance/dates";

export const metadata = { title: "Carteira · WorldCred" };

// A carteira é a primeira tela do admin: no dia a dia o que importa é quem está
// verde, amarelo ou vermelho. O relatório financeiro do período vive em /admin/relatorio.

type SP = { situacao?: string; kind?: string; responsavel?: string; origem?: string; busca?: string };

export default async function Carteira({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const f = { situacao: sp.situacao, kind: sp.kind, responsavel: sp.responsavel, origem: sp.origem, busca: sp.busca };
  const semSituacao = { ...f, situacao: undefined };

  const { alert_days: alertDays } = await getSetting<{ alert_days: number }>("portfolio", { alert_days: 5 });
  const [rows, totals, geral, porResp, porKind, resps] = await Promise.all([
    listPortfolio(f),
    portfolioTotals(f),
    portfolioTotals(semSituacao),
    portfolioBy("responsible_name", semSituacao),
    portfolioBy("kind", semSituacao),
    responsibleNames(),
  ]);

  const today = todaySP();
  const qs = (patch: Partial<SP>) => {
    const u = new URLSearchParams();
    for (const [k, v] of Object.entries({ ...sp, ...patch })) if (v) u.set(k, String(v));
    const s = u.toString();
    return `/admin${s ? `?${s}` : ""}`;
  };

  // Os tiles somam a carteira sem o filtro de situação, senão o próprio clique
  // zeraria os outros dois e o gestor perderia a comparação.
  const porSituacao = await Promise.all(
    (["atrasado", "a vencer", "em dia", "quitado"] as const).map(async (s) => {
      const t = await portfolioTotals({ ...semSituacao, situacao: s });
      return { situacao: s as Situacao, totals: t };
    }),
  );

  const cards: CardRow[] = rows.map((r) => ({
    id: r.id,
    number: r.number,
    cliente: r.cliente,
    kind: r.kind,
    kindLabel: KIND_LABEL[r.kind as ContractKind] ?? r.kind,
    situacao: r.situacao as Situacao,
    saldo_devedor_cents: Number(r.saldo_devedor_cents),
    atraso_cents: Number(r.atraso_cents),
    aberto_cents: Number(r.aberto_cents),
    atrasadas: Number(r.atrasadas),
    pagas: Number(r.pagas),
    parcelas: Number(r.parcelas),
    proximo_venc: r.proximo_venc,
    diasAtraso: r.proximo_venc && r.situacao === "atrasado" ? daysOverdue(r.proximo_venc) : 0,
    diasParaVencer: r.dias_para_vencer === null ? null : Number(r.dias_para_vencer),
    monthly_rate: r.monthly_rate,
    responsible_name: r.responsible_name,
    phone: r.phone,
    href: `/admin/carteira/${r.id}`,
  }));

  const semTelefone = rows.filter((r) => !r.phone).length;
  const filtrando = Boolean(sp.situacao || sp.kind || sp.responsavel || sp.origem || sp.busca);

  return (
    <>
      <PageTitle
        title="Carteira"
        subtitle={`${geral.contratos} contratos de ${geral.clientes} clientes · hoje ${formatDateBR(today)}`}
        action={
          <form className="flex flex-wrap items-end gap-2 text-sm">
            {sp.situacao && <input type="hidden" name="situacao" value={sp.situacao} />}
            <input
              name="busca"
              defaultValue={sp.busca ?? ""}
              placeholder="Buscar cliente"
              className="input !w-44 !py-2"
              aria-label="Buscar cliente"
            />
            <select name="kind" defaultValue={sp.kind ?? ""} className="rounded-xl border border-line bg-surface px-2.5 py-2 text-sm">
              <option value="">Todas as modalidades</option>
              {(Object.keys(KIND_LABEL) as ContractKind[]).map((k) => (
                <option key={k} value={k}>{KIND_LABEL[k]}</option>
              ))}
            </select>
            <select name="responsavel" defaultValue={sp.responsavel ?? ""} className="rounded-xl border border-line bg-surface px-2.5 py-2 text-sm">
              <option value="">Todos os responsáveis</option>
              {resps.map((r) => <option key={r} value={r}>{r}</option>)}
            </select>
            <select name="origem" defaultValue={sp.origem ?? ""} className="rounded-xl border border-line bg-surface px-2.5 py-2 text-sm">
              <option value="">Sistema e planilha</option>
              <option value="planilha">Só carteira legada</option>
              <option value="sistema">Só originado no sistema</option>
            </select>
            <button className="btn-primary !py-2">Filtrar</button>
            {filtrando && <Link href="/admin" className="btn-outline !py-2">Limpar</Link>}
          </form>
        }
      />

      <SituacaoTiles
        tiles={porSituacao.map(({ situacao, totals: t }) => ({
          situacao,
          contratos: t.contratos,
          cents: situacao === "atrasado" ? t.atraso_cents
            : situacao === "a vencer" ? t.aberto_cents
            : t.saldo_devedor_cents,
          href: qs({ situacao: sp.situacao === situacao ? undefined : situacao }),
          ativo: sp.situacao === situacao,
          legenda: situacao === "atrasado" ? "vencido e não pago"
            : situacao === "a vencer" ? `vence em até ${alertDays} dias`
            : "saldo devedor",
        }))}
      />

      <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Kpi label="Saldo devedor" cents={totals.saldo_devedor_cents} hint="principal em aberto" />
        <Kpi label="Recebido" cents={totals.recebido_cents} hint={`${formatBRL(totals.juros_recebido_cents)} de juros`} />
        <Kpi label="Amortizado" cents={totals.amortizado_cents} hint="principal que voltou" />
        <Kpi
          label="Comissão"
          cents={totals.comissao_cents}
          hint={totals.comissao_rate > 0
            ? `${(totals.comissao_rate * 100).toFixed(2).replace(".", ",")}% do juros recebido`
            : "taxa não definida"}
        />
      </div>

      {totals.comissao_rate === 0 && (
        <div className="mt-4">
          <Alert kind="warn">
            A comissão está em 0%. Defina o percentual sobre o juros recebido em{" "}
            <Link href="/admin/configuracoes" className="underline font-semibold">Configurações</Link>{" "}
            e todo o histórico passa a somar sozinho.
          </Alert>
        </div>
      )}

      {semTelefone > 0 && (
        <div className="mt-3">
          <Alert kind="info">
            {semTelefone} {semTelefone === 1 ? "contrato está" : "contratos estão"} sem telefone cadastrado — a régua
            de WhatsApp não alcança {semTelefone === 1 ? "ele" : "eles"}.
          </Alert>
        </div>
      )}

      <div className="mt-6 grid gap-4 lg:grid-cols-[1fr_320px] 2xl:grid-cols-[1fr_380px]">
        <section>
          <h2 className="mb-3 text-sm font-bold uppercase tracking-[0.08em] text-muted">
            {rows.length} {rows.length === 1 ? "contrato" : "contratos"}
            {sp.situacao && <span className="ml-1 font-semibold normal-case tracking-normal">· {sp.situacao}</span>}
          </h2>
          {rows.length === 0
            ? <Empty>Nenhum contrato com esses filtros.</Empty>
            : <PortfolioCards rows={cards} />}
        </section>

        <aside className="space-y-4">
          <GrupoCard
            titulo="Por responsável"
            rows={porResp}
            href={(k) => qs({ responsavel: k === "(sem)" ? undefined : k, situacao: undefined })}
            ativo={sp.responsavel}
          />
          <GrupoCard
            titulo="Por modalidade"
            rows={porKind.map((g) => ({ ...g, rotulo: KIND_LABEL[g.chave as ContractKind] ?? g.chave, dica: KIND_HINT[g.chave as ContractKind] }))}
            href={(k) => qs({ kind: k, situacao: undefined })}
            ativo={sp.kind}
          />
        </aside>
      </div>
    </>
  );
}

function GrupoCard({ titulo, rows, href, ativo }: {
  titulo: string;
  rows: { chave: string; rotulo?: string; dica?: string; contratos: number; saldo_devedor_cents: number; atraso_cents: number; atrasados: number }[];
  href: (chave: string) => string;
  ativo?: string;
}) {
  const max = Math.max(1, ...rows.map((r) => r.saldo_devedor_cents));
  return (
    <div className="card p-4">
      <h3 className="mb-3 text-xs font-bold uppercase tracking-[0.08em] text-muted">{titulo}</h3>
      <ul className="space-y-1">
        {rows.map((r) => (
          <li key={r.chave}>
            <Link
              href={href(r.chave)}
              title={r.dica}
              className={`block rounded-xl px-2.5 py-2.5 transition-colors hover:bg-bg ${ativo === r.chave ? "bg-bg ring-1 ring-navy/15" : ""}`}
            >
              {/* Nome em cima e valor embaixo: lado a lado, "R$ 287.000,00" não
                  cabia ao lado do rótulo e empurrava um dos dois para fora. */}
              <div className="truncate text-sm font-semibold text-navy">{r.rotulo ?? r.chave}</div>
              <div className="mt-0.5 text-xl font-extrabold leading-none tabular-nums text-navy">
                {formatBRL(r.saldo_devedor_cents)}
              </div>
              {/* a fatia vermelha mostra quanto daquele grupo está vencido */}
              <div className="mt-2 flex h-2 overflow-hidden rounded-full bg-bg">
                <span className="h-full bg-green" style={{ width: `${((r.saldo_devedor_cents - r.atraso_cents) / max) * 100}%` }} />
                <span className="h-full bg-danger" style={{ width: `${(r.atraso_cents / max) * 100}%` }} />
              </div>
              <div className="mt-1.5 flex flex-wrap justify-between gap-x-2 text-[11px] text-muted">
                <span>{r.contratos} {r.contratos === 1 ? "contrato" : "contratos"}</span>
                {r.atrasados > 0
                  ? <span className="font-semibold text-danger">{r.atrasados} em atraso</span>
                  : <span className="font-semibold text-green">tudo em dia</span>}
              </div>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
