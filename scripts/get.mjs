/**
 * Abre uma página logado e mostra o status e o erro, para depurar sem o navegador.
 * Uso: node scripts/get.mjs <caminho> [perfil]
 *   node scripts/get.mjs admin/carteira
 *   node scripts/get.mjs cliente agente1@worldcred.demo
 */
import { readFileSync } from "node:fs";

const env = Object.fromEntries(
  readFileSync(".env.local", "utf8").split("\n").filter((l) => /^[A-Z_]+=/.test(l))
    .map((l) => { const i = l.indexOf("="); return [l.slice(0, i), l.slice(i + 1).trim()]; }),
);
const BASE = process.env.GET_BASE || "http://localhost:3000";
const ref = env.NEXT_PUBLIC_SUPABASE_URL.match(/https:\/\/([^.]+)/)[1];
const caminho = (process.argv[2] || "").replace(/^\/+/, "");
const email = process.argv[3] || "admin@worldcred.demo";

const r = await fetch(`${env.NEXT_PUBLIC_SUPABASE_URL}/auth/v1/token?grant_type=password`, {
  method: "POST",
  headers: { apikey: env.NEXT_PUBLIC_SUPABASE_ANON_KEY, "Content-Type": "application/json" },
  body: JSON.stringify({ email, password: process.env.GET_PASS || "Demo@12345" }),
});
const sess = await r.json();
if (!sess.access_token) throw new Error(`login falhou: ${JSON.stringify(sess).slice(0, 200)}`);

const val = "base64-" + Buffer.from(JSON.stringify(sess)).toString("base64url");
const ch = val.match(/.{1,3000}/g);
const cookie = ch.length === 1
  ? `sb-${ref}-auth-token=${val}`
  : ch.map((c, i) => `sb-${ref}-auth-token.${i}=${c}`).join("; ");

const res = await fetch(`${BASE}/${caminho}`, { headers: { cookie }, redirect: "manual" });
const body = await res.text();
console.log(`${res.status} ${BASE}/${caminho}`);
if (res.status >= 300 && res.status < 400) console.log("redirect ->", res.headers.get("location"));

// O Next devolve a mensagem do erro no HTML de erro do servidor
const erro = body.match(/<h2[^>]*class="[^"]*error[^"]*"[^>]*>([\s\S]{5,400}?)<\/h2>/i)
  || body.match(/Error:\s*([^\n<]{5,400})/)
  || body.match(/"digest":"[^"]*"[^}]*"message":"([^"]{5,400})"/);
if (erro) console.log("ERRO:", erro[1].replace(/<[^>]+>/g, "").trim());
else if (res.status >= 400) console.log(body.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").slice(0, 700));
