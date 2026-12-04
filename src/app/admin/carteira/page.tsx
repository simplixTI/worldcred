import { redirect } from "next/navigation";

/** A carteira virou a primeira tela do admin; o endereço antigo continua valendo. */
export default async function CarteiraRedirect({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const sp = await searchParams;
  const qs = new URLSearchParams(sp).toString();
  redirect(qs ? `/admin?${qs}` : "/admin");
}
