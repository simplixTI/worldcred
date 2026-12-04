import Link from "next/link";
import { PageTitle, Kpi, Empty, Money } from "@/components/ui";
import { PageEnter } from "@/components/motion";
import { TONE } from "@/components/portfolio-tone";
import { listClients, clientsHealth } from "@/lib/services/clients";
import { responsibleNames } from "@/lib/services/portfolio";
import { maskCPF } from "@/lib/utils/mask";
import { UserPlus, Search, FileSpreadsheet } from "lucide-react";

export const metadata = { title: "Clientes · WorldCred" };

type SP = { busca?: string; pendencia?: string; situacao?: string; responsavel?: string };

const PENDENCIAS = [
  { v: "qualquer", label: "Cadastro incompleto" },
  { v: "cpf", label: "Sem CPF" },
  { v: "telefone", label: "Sem telefone" },
  { v: "nome", label: "Sem nome completo" },
  { v: "endereco", label: "Sem endereço" },
  { v: "renda", label: "Sem renda declarada" },
];

export default async function Clientes({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const [rows, saude, resps] = await Promise.all([
    listClients({
      busca: sp.busca,
      pendencia: sp.pendencia as never,
      situacao: sp.situacao,
      responsavel: sp.responsavel,
    }),
    clientsHealth(),
    responsibleNames(),
  ]);

  const qs = (patch: Partial<SP>) => {
    const u = new URLSearchParams();
    for (const [k, v] of Object.entries({ ...sp, ...patch })) if (v) u.set(k, String(v));
    const s = u.toString();
    return `/admin/clientes${s ? `?${s}` : ""}`;
  };
  const filtrando = Boolean(sp.busca || sp.pendencia || sp.situacao || sp.responsavel);

  return (
    <PageEnter>
      <PageTitle
        title="Clientes"
        subtitle={`${saude.total} clientes · ${saude.completos} com o cadastro completo`}
        action={
          <Link href="/admin/clientes/novo" className="btn-green">
            <UserPlus size={15} /> Novo cliente
          </Link>
        }
      />

      {/* O que falta correr atrás. Cada número é um filtro: clica e vê a lista. */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <Kpi
          label="Cadastro completo"
          value={`${saude.pct_completo}%`}
          hint={`${saude.completos} de ${saude.total}`}
          href={qs({ pendencia: undefined })}
        />
        <Kpi label="Sem CPF" value={saude.sem_cpf} hint="não dá para validar a pessoa" href={qs({ pendencia: "cpf" })} />
        <Kpi label="Sem telefone" value={saude.sem_telefone} hint="a régua de WhatsApp não alcança" href={qs({ pendencia: "telefone" })} />
        <Kpi label="Sem endereço" value={saude.sem_endereco} hint="cobrança presencial sem referência" href={qs({ pendencia: "endereco" })} />
        <Kpi label="Sem renda" value={saude.sem_renda} hint="não dá para dimensionar o crédito" href={qs({ pendencia: "renda" })} />
      </div>

      <form className="mt-5 flex flex-wrap items-center gap-2 text-sm">
        <label className="relative">
          <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
          <input
            name="busca"
            defaultValue={sp.busca ?? ""}
            placeholder="Nome, apelido, CPF ou telefone"
            className="input !w-72 !py-2 !pl-9"
            aria-label="Buscar cliente"
          />
        </label>
        <select name="pendencia" defaultValue={sp.pendencia ?? ""} className="rounded-xl border border-line bg-surface px-2.5 py-2 text-sm">
          <option value="">Cadastro: todos</option>
          {PENDENCIAS.map((p) => <option key={p.v} value={p.v}>{p.label}</option>)}
        </select>
        <select name="situacao" defaultValue={sp.situacao ?? ""} className="rounded-xl border border-line bg-surface px-2.5 py-2 text-sm">
          <option value="">Qualquer situação</option>
          <option value="atrasado">Com atraso</option>
          <option value="em dia">Em dia</option>
          <option value="quitado">Quitado</option>
          <option value="sem contrato">Sem contrato</option>
        </select>
        <select name="responsavel" defaultValue={sp.responsavel ?? ""} className="rounded-xl border border-line bg-surface px-2.5 py-2 text-sm">
          <option value="">Todos os responsáveis</option>
          {resps.map((r) => <option key={r} value={r}>{r}</option>)}
        </select>
        <button className="btn-primary !py-2">Filtrar</button>
        {filtrando && <Link href="/admin/clientes" className="btn-outline !py-2">Limpar</Link>}
      </form>

      <p className="mt-4 text-sm font-bold uppercase tracking-[0.08em] text-muted">
        {rows.length} {rows.length === 1 ? "cliente" : "clientes"}
      </p>

      {rows.length === 0 ? (
        <div className="mt-3"><Empty>Nenhum cliente com esses filtros.</Empty></div>
      ) : (
        <div className="card mt-3 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-line text-left text-[11px] uppercase tracking-[0.06em] text-muted">
                  <th className="px-4 py-2.5 font-semibold">Cliente</th>
                  <th className="px-3 py-2.5 font-semibold">CPF</th>
                  <th className="px-3 py-2.5 font-semibold">Telefone</th>
                  <th className="px-3 py-2.5 font-semibold">Cadastro</th>
                  <th className="px-3 py-2.5 text-right font-semibold">Contratos</th>
                  <th className="px-3 py-2.5 text-right font-semibold">Saldo devedor</th>
                  <th className="px-4 py-2.5 text-right font-semibold">Em atraso</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const tone = r.situacao === "sem contrato" ? TONE["sem cobranca"] : TONE[r.situacao];
                  return (
                    <tr key={r.id} className="border-b border-line/60 last:border-0 hover:bg-bg">
                      <td className="px-4 py-2.5">
                        <Link href={`/admin/clientes/${r.id}`} className="group block">
                          <span className="flex items-center gap-1.5 font-bold text-navy group-hover:underline">
                            <tone.Icon size={13} className={tone.chip.split(" ").pop()} aria-label={tone.label} />
                            {r.nickname || r.full_name}
                          </span>
                          {r.nickname && r.full_name !== r.nickname && (
                            <span className="text-[11px] text-muted">{r.full_name}</span>
                          )}
                        </Link>
                      </td>
                      <td className="px-3 py-2.5 tabular-nums">
                        {r.cpf ? maskCPF(r.cpf) : <span className="text-[11px] italic text-danger">falta</span>}
                      </td>
                      <td className="px-3 py-2.5 tabular-nums">
                        {r.phone ?? <span className="text-[11px] italic text-danger">falta</span>}
                      </td>
                      <td className="px-3 py-2.5">
                        {r.faltando.length === 0
                          ? <span className="badge bg-green-soft text-green">completo</span>
                          : <span className="text-[11px] text-muted">falta {r.faltando.join(", ")}</span>}
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums text-muted">{r.contratos || "—"}</td>
                      <td className="px-3 py-2.5 text-right font-bold text-navy">
                        <Money cents={r.saldo_devedor_cents} />
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        {r.atraso_cents > 0
                          ? <span className="font-bold text-danger tabular-nums"><Money cents={r.atraso_cents} /></span>
                          : <span className="text-muted">—</span>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {rows.some((r) => r.origin === "planilha") && (
            <p className="flex items-center gap-1.5 border-t border-line px-4 py-2.5 text-[11px] text-muted">
              <FileSpreadsheet size={12} />
              Os clientes vindos da ficha &ldquo;A a Z&rdquo; entraram com o cadastro que a planilha tinha.
              Editar aqui é o que mantém a lista em dia — a planilha não é mais a fonte.
            </p>
          )}
        </div>
      )}
    </PageEnter>
  );
}
