/**
 * Varredura de fumaça: faz login real (admin, agente, cliente) e requisita todas as páginas
 * de cada portal contra um servidor local (BASE, padrão http://localhost:3100), incluindo rotas dinâmicas.
 * Uso: node scripts/smoke.mjs [BASE]
 */
import "dotenv/config";
import { readFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";

const envLocal = Object.fromEntries(readFileSync(".env.local", "utf8").split("\n").filter((l) => /^[A-Z_]+=/.test(l)).map((l) => { const i = l.indexOf("="); return [l.slice(0, i), l.slice(i + 1).trim()]; }));
const URL_ = envLocal.NEXT_PUBLIC_SUPABASE_URL, ANON = envLocal.NEXT_PUBLIC_SUPABASE_ANON_KEY, SERVICE = envLocal.SUPABASE_SERVICE_ROLE_KEY;
const BASE = process.argv[2] || "http://localhost:3100";
const ref = URL_.match(/https:\/\/([^.]+)/)[1];
const admin = createClient(URL_, SERVICE, { auth: { persistSession: false } });

async function cookieFor(email, password) {
  const r = await fetch(`${URL_}/auth/v1/token?grant_type=password`, { method: "POST", headers: { apikey: ANON, "Content-Type": "application/json" }, body: JSON.stringify({ email, password }) });
  const sess = await r.json();
  if (!sess.access_token) throw new Error(`login falhou para ${email}: ${JSON.stringify(sess).slice(0, 120)}`);
  const val = "base64-" + Buffer.from(JSON.stringify(sess)).toString("base64url");
  const chunks = val.match(/.{1,3000}/g);
  return chunks.length === 1 ? `sb-${ref}-auth-token=${val}` : chunks.map((c, i) => `sb-${ref}-auth-token.${i}=${c}`).join("; ");
}

// As rotas dinâmicas precisam de um contrato do próprio agente/cliente demo. Pegar
// "o primeiro contrato" caía na carteira real importada, e o 404 era o RLS agindo
// certo — ruído que escondia falha de verdade.
const ids = {};
{
  // tem de ser um contrato do cliente que o smoke loga, senão o RLS devolve 404
  const { data: perfil } = await admin.from("profiles").select("id").eq("email", "cliente1@worldcred.demo").maybeSingle();
  const { data: cust } = perfil
    ? await admin.from("customers").select("id").eq("user_id", perfil.id).maybeSingle()
    : { data: null };
  const { data: c } = cust
    ? await admin.from("contracts").select("id, customer_id, proposal_id")
        .eq("customer_id", cust.id).order("created_at", { ascending: false }).limit(1).maybeSingle()
    : { data: null };
  if (!c) console.warn("! cliente1@worldcred.demo sem contrato: rotas dinâmicas do cliente serão puladas");
  const { data: i } = c
    ? await admin.from("installments").select("id").eq("contract_id", c.id).in("status", ["open", "partial"]).order("number").limit(1).maybeSingle()
    : { data: null };
  Object.assign(ids, { contract: c?.id, customer: c?.customer_id, installment: i?.id, proposalAccepted: c?.proposal_id });
}
/** Só inclui a rota quando o id existe, senão o 404 é do fixture e não do app. */
const se = (id, path) => (id ? [path] : []);

const plan = [
  { who: "admin", email: process.env.SMOKE_ADMIN_EMAIL || "admin@worldcred.demo", pass: "Demo@12345", paths: ["/admin", "/admin/leads", "/admin/leads?faixa=vermelho", "/admin/propostas", "/admin/desembolsos", "/admin/cobranca", "/admin/conciliacao", "/admin/agentes", "/admin/configuracoes", "/admin/cartao", "/admin/clientes", "/admin/clientes?pendencia=cpf", "/admin/clientes/novo", "/admin?situacao=atrasado", "/admin?situacao=a+vencer", "/admin?kind=juros", "/admin/relatorio", "/admin/relatorio?lista=vencido", "/admin/relatorio?lista=recebido"] },
  { who: "agente", email: "agente1@worldcred.demo", pass: "Demo@12345", paths: ["/agente", "/agente/clientes/novo", ...se(ids.customer, `/agente/clientes/${ids.customer}`), "/agente/link", "/agente/propostas", ...se(ids.proposalAccepted, `/agente/propostas/${ids.proposalAccepted}`), "/agente/carteira", ...se(ids.contract, `/agente/contratos/${ids.contract}`), "/agente/casos"] },
  { who: "cliente", email: "cliente1@worldcred.demo", pass: "Demo@12345", paths: ["/cliente", ...se(ids.contract, `/cliente/contratos/${ids.contract}`), ...se(ids.installment, `/cliente/parcelas/${ids.installment}`), ...se(ids.proposalAccepted, `/cliente/propostas/${ids.proposalAccepted}`), "/cliente/recibos", "/cliente/pix", "/cliente/cartao", "/cliente/cartao/retorno?status=failure", "/cliente/credito", "/cliente/escolher?valor=200000&prazo=10", "/cliente/cartao?valor=200000&prazo=10"] },
  { who: "dev", email: process.env.SMOKE_DEV_EMAIL || "brucnascimento@gmail.com", pass: process.env.SMOKE_DEV_PASS || "", paths: ["/dev", "/dev/whatsapp", "/dev/auditoria", "/dev/sandbox"] },
  { who: "anon", paths: ["/", "/entrar", "/?ref=ana-2222", "/cadastro", "/cadastro?ref=WC1001&valor=200000&prazo=10", "/api/health"] },
];

let failures = 0;
for (const grp of plan) {
  let cookie = "";
  if (grp.email) {
    try { cookie = await cookieFor(grp.email, grp.pass); }
    catch (e) { console.warn(`! pulando ${grp.who}: ${(e).message}`); continue; }
  }
  for (const p of grp.paths) {
    const res = await fetch(BASE + p, { headers: cookie ? { cookie } : {}, redirect: "manual" });
    const ok = res.status === 200;
    if (!ok) failures++;
    console.log(`${ok ? "ok " : "ERR"} ${grp.who.padEnd(7)} ${res.status} ${p}${res.status >= 300 && res.status < 400 ? " -> " + res.headers.get("location") : ""}`);
  }
}
console.log(failures ? `\n${failures} falha(s)` : "\ntudo 200");
process.exit(failures ? 1 : 0);
