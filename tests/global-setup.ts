/**
 * Limpeza das fixtures de teste, uma vez no fim de toda a suíte.
 *
 * Os testes de ponta a ponta rodam contra o Supabase de verdade e criam cliente,
 * contrato, parcelas e cobranças a cada execução. Sem isto, a carteira do admin
 * enche de "Teste E2E" e "Zap E2E" misturados com os clientes reais.
 *
 * A regra é a mesma do scripts/migracao/limpar-nao-planilha.mjs: o que foi
 * importado da planilha tem origin='planilha' e nunca é tocado; tudo o que a
 * suíte cria nasce com o padrão 'sistema' e sai no fim.
 */
import { createClient } from "@supabase/supabase-js";
import { config } from "dotenv";

// globalSetup roda fora do setupFiles, então carrega o ambiente por conta própria
config({ path: ".env.local" });
config({ path: ".env" });

export default function setup() {
  return async function teardown() {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const service = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!url || !service) {
      console.warn("[limpeza] sem credenciais do Supabase: fixtures mantidas");
      return;
    }
    if (process.env.KEEP_TEST_DATA === "1") {
      console.log("[limpeza] KEEP_TEST_DATA=1: fixtures mantidas no banco");
      return;
    }
    const db = createClient(url, service, { auth: { persistSession: false } });

    const { data: cli } = await db.from("customers").select("id, user_id").eq("origin", "sistema");
    const { data: ctr } = await db.from("contracts").select("id").eq("origin", "sistema");
    const clientes = (cli ?? []).map((c) => c.id);
    const contratos = (ctr ?? []).map((c) => c.id);

    // Ordem vinda do grafo de chaves estrangeiras: quem referencia sai antes.
    const inCli = clientes.length ? clientes : ["00000000-0000-0000-0000-000000000000"];
    const inCtr = contratos.length ? contratos : ["00000000-0000-0000-0000-000000000000"];
    const parcelas = contratos.length
      ? ((await db.from("installments").select("id").in("contract_id", inCtr)).data ?? []).map((i) => i.id)
      : [];
    const inPar = parcelas.length ? parcelas : ["00000000-0000-0000-0000-000000000000"];

    const pagamentos = ((await db.from("payments").select("id").in("installment_id", inPar)).data ?? []).map((p) => p.id);
    if (pagamentos.length) await db.from("reconciliation_items").delete().in("payment_id", pagamentos);
    await db.from("reconciliation_items").delete().in("installment_id", inPar);
    await db.from("payments").delete().in("installment_id", inPar);
    await db.from("portal_links").delete().in("customer_id", inCli);
    await db.from("pix_charges").delete().in("installment_id", inPar);
    await db.from("payment_claims").delete().in("customer_id", inCli);
    await db.from("message_queue").delete().in("customer_id", inCli);
    await db.from("collection_cases").delete().in("customer_id", inCli);
    await db.from("installments").delete().in("contract_id", inCtr);
    await db.from("disbursements").delete().in("contract_id", inCtr);
    await db.from("card_operations").delete().in("customer_id", inCli);
    await db.from("contracts").delete().in("id", inCtr);
    await db.from("proposals").delete().in("customer_id", inCli);
    await db.from("agent_customers").delete().in("customer_id", inCli);
    await db.from("leads").delete().in("customer_id", inCli);
    await db.from("customers").delete().in("id", inCli);

    // os usuários criados para logar como cliente nos testes
    for (const c of cli ?? []) {
      if (c.user_id) {
        await db.from("profiles").delete().eq("id", c.user_id);
        await db.auth.admin.deleteUser(c.user_id).catch(() => {});
      }
    }

    // Perfis de cliente sem cadastro correspondente: sobra de execução interrompida
    // no meio do cadastro, ou de rodada anterior a esta limpeza existir.
    const { data: perfis } = await db.from("profiles").select("id").eq("role", "client");
    const { data: vivos } = await db.from("customers").select("user_id").not("user_id", "is", null);
    const comCadastro = new Set((vivos ?? []).map((c) => c.user_id));
    const orfaos = (perfis ?? []).map((p) => p.id).filter((idp) => !comCadastro.has(idp));
    for (const idp of orfaos) {
      await db.from("profiles").delete().eq("id", idp);
      await db.auth.admin.deleteUser(idp).catch(() => {});
    }

    console.log(`[limpeza] fixtures removidas: ${clientes.length} clientes, ${contratos.length} contratos`
      + (orfaos.length ? `, ${orfaos.length} perfis órfãos` : ""));
  };
}
