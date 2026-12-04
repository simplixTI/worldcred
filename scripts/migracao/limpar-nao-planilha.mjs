/**
 * Apaga os dados de negócio que NÃO vieram das planilhas, deixando só a carteira real.
 *
 * Uso: node scripts/migracao/limpar-nao-planilha.mjs [--apagar]
 *   sem flag   só inventaria e grava o backup
 *   --apagar   grava o backup e então apaga
 *
 * Preserva: logins e profiles, credor, catálogo de produtos, configurações e o
 * audit_log (trilha de auditoria não se apaga). Tudo o que é apagado vai antes
 * para backup-pre-limpeza-<timestamp>.json na pasta scripts/migracao.
 */
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const APAGAR = process.argv.includes("--apagar");

function env(key) {
  if (process.env[key]) return process.env[key];
  const line = readFileSync(path.resolve(".env.local"), "utf8")
    .split(/\r?\n/)
    .find((l) => l.trim().startsWith(`${key}=`));
  const v = line?.slice(line.indexOf("=") + 1).trim().replace(/^["']|["']$/g, "");
  if (!v) throw new Error(`${key} não encontrada`);
  return v;
}

const BASE = `${env("NEXT_PUBLIC_SUPABASE_URL")}/rest/v1`;
const KEY = env("SUPABASE_SERVICE_ROLE_KEY");
const H = { apikey: KEY, Authorization: `Bearer ${KEY}`, "Content-Type": "application/json" };

async function req(method, p, prefer) {
  const r = await fetch(`${BASE}/${p}`, { method, headers: prefer ? { ...H, Prefer: prefer } : H });
  const t = await r.text();
  if (!r.ok) throw new Error(`${method} ${p} -> ${r.status} ${t.slice(0, 300)}`);
  return t ? JSON.parse(t) : null;
}
const get = (p) => req("GET", p);
const del = (p) => req("DELETE", p, "return=representation");

const inSet = (ids) => `in.(${ids.join(",")})`;

// ---------------------------------------------------------------- o que fica
const legacyCustomers = (await get("customers?select=id&origin=eq.planilha")).map((c) => c.id);
const legacyContracts = (await get("contracts?select=id&origin=eq.planilha")).map((c) => c.id);
console.log(`carteira do Excel: ${legacyCustomers.length} clientes, ${legacyContracts.length} contratos`);
if (legacyContracts.length === 0) {
  console.error("nenhum contrato com origin=planilha; rode o importar.mjs antes. abortado.");
  process.exit(2);
}

// ---------------------------------------------------------------- o que sai
// Ordem topologica das chaves estrangeiras (quem referencia sai antes de quem e
// referenciado), extraida de pg_constraint. Nao reordene no olho: reconciliation_items
// aponta para payments, payments aponta para pix_charges e provider_events, e
// portal_links aponta para installments.
const TODAS = "id=not.is.null";
const semCliente = `customer_id=not.${inSet(legacyCustomers)}`;
const semContrato = `contract_id=not.${inSet(legacyContracts)}`;

const alvos = [
  { tabela: "reconciliation_items", filtro: TODAS },
  { tabela: "payments", filtro: TODAS },
  { tabela: "portal_links", filtro: semCliente },
  { tabela: "pix_charges", filtro: TODAS },
  { tabela: "payment_claims", filtro: TODAS },
  { tabela: "message_queue", filtro: semCliente },
  { tabela: "collection_cases", filtro: semCliente },
  { tabela: "installments", filtro: semContrato },
  { tabela: "disbursements", filtro: semContrato },
  { tabela: "contracts", filtro: "origin=neq.planilha" },
  { tabela: "proposals", filtro: TODAS },
  { tabela: "leads", filtro: TODAS },
  { tabela: "card_operations", filtro: TODAS },
  { tabela: "agent_customers", filtro: semCliente },
  { tabela: "customers", filtro: "origin=neq.planilha" },
  { tabela: "provider_events", filtro: TODAS },
  { tabela: "mock_pix_state", filtro: TODAS },
];

// ---------------------------------------------------------------- backup
const backup = {};
let total = 0;
console.log("\ninventário do que sai:");
for (const { tabela, filtro } of alvos) {
  const rows = await get(`${tabela}?select=*&${filtro}&limit=5000`);
  backup[tabela] = rows;
  total += rows.length;
  console.log(`  ${tabela.padEnd(22)} ${String(rows.length).padStart(5)} linhas`);
}
console.log(`  ${"TOTAL".padEnd(22)} ${String(total).padStart(5)} linhas`);

const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
const arquivo = path.resolve(`scripts/migracao/backup-pre-limpeza-${stamp}.json`);
writeFileSync(arquivo, JSON.stringify(backup, null, 1), "utf8");
console.log(`\nbackup: ${path.relative(process.cwd(), arquivo)}`);

if (!APAGAR) {
  console.log("\nnada foi apagado. rode com --apagar para executar.");
  process.exit(0);
}

// ---------------------------------------------------------------- apagar
console.log("\napagando:");
for (const { tabela, filtro } of alvos) {
  if (backup[tabela].length === 0) { console.log(`  ${tabela.padEnd(22)} nada a apagar`); continue; }
  const out = await del(`${tabela}?${filtro}`);
  console.log(`  ${tabela.padEnd(22)} ${String(out?.length ?? 0).padStart(5)} apagadas`);
}

// ---------------------------------------------------------------- conferir
const sobrou = {};
for (const t of ["customers", "contracts", "installments", "proposals", "payments", "leads"]) {
  sobrou[t] = (await get(`${t}?select=id&limit=5000`)).length;
}
console.log("\nsobrou no banco:");
for (const [t, n] of Object.entries(sobrou)) console.log(`  ${t.padEnd(22)} ${String(n).padStart(5)}`);

const fora = await get("contracts?select=number,origin&origin=neq.planilha");
console.log(fora.length === 0
  ? "\nsó a carteira do Excel ficou no banco."
  : `\nainda há ${fora.length} contratos fora da planilha: ${fora.map((c) => c.number).join(", ")}`);
