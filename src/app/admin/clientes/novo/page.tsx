import Link from "next/link";
import { PageTitle } from "@/components/ui";
import { PageEnter } from "@/components/motion";
import { ClientForm } from "../client-form";
import { activeAgents } from "@/lib/services/clients";
import { ArrowLeft } from "lucide-react";

export const metadata = { title: "Novo cliente · WorldCred" };

export default async function NovoCliente() {
  const agentes = await activeAgents();
  return (
    <PageEnter>
      <Link href="/admin/clientes" className="mb-4 inline-flex items-center gap-1.5 text-sm font-semibold text-muted hover:text-navy">
        <ArrowLeft size={14} /> Clientes
      </Link>
      <PageTitle
        title="Novo cliente"
        subtitle="Para quem a operação já conhece. Quem chega pelo site se cadastra sozinho em /cadastro."
      />
      <div className="card max-w-3xl p-5">
        <ClientForm
          cliente={{
            nickname: "", full_name: "", cpf: "", phone: "", email: "", address: "", document_rg: "",
            income_source: null, income_cnpj: null, income_company: null,
            employment_months: null, gross_income_cents: null,
          }}
          agentes={agentes}
          agenteAtual={null}
        />
      </div>
    </PageEnter>
  );
}
