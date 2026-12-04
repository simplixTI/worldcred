/**
 * Roda uma consulta SQL de LEITURA no projeto, via Management API, para diagnóstico.
 * Uso: node scripts/sql.mjs "select ..."   |   node scripts/sql.mjs --file caminho.sql
 *
 * Recusa qualquer comando que escreva: para alterar dados use uma migration em
 * supabase/migrations (apply-remote.mjs) ou um script dedicado e revisado.
 */
import { readFileSync } from "node:fs";
import path from "node:path";

const REF = process.env.SUPABASE_PROJECT_REF || "avcmpjqmbcgrzgbajbvj";

function env(key) {
  if (process.env[key]) return process.env[key];
  const line = readFileSync(path.resolve(".env.local"), "utf8")
    .split(/\r?\n/)
    .find((l) => l.trim().startsWith(`${key}=`));
  const v = line?.slice(line.indexOf("=") + 1).trim().replace(/^["']|["']$/g, "");
  if (!v) throw new Error(`${key} não encontrada no ambiente nem no .env.local`);
  return v;
}

const args = process.argv.slice(2);
const sql = args[0] === "--file" ? readFileSync(path.resolve(args[1]), "utf8") : args.join(" ");
if (!sql?.trim()) { console.error('uso: node scripts/sql.mjs "select ..."'); process.exit(1); }

const PROIBIDO = /\b(insert|update|delete|truncate|drop|alter|create|grant|revoke|copy|do)\b/i;
if (PROIBIDO.test(sql.replace(/--[^\n]*/g, ""))) {
  console.error("este script só roda leitura; para escrever use uma migration");
  process.exit(2);
}

const r = await fetch(`https://api.supabase.com/v1/projects/${REF}/database/query`, {
  method: "POST",
  headers: { Authorization: `Bearer ${env("SUPABASE_ACCESS_TOKEN")}`, "Content-Type": "application/json" },
  body: JSON.stringify({ query: sql, read_only: true }),
});
const text = await r.text();
if (!r.ok) { console.error(`${r.status}: ${text.slice(0, 800)}`); process.exit(3); }
console.log(JSON.stringify(JSON.parse(text), null, 1));
