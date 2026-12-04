/**
 * Cria (ou reativa) um usuário admin.
 * Uso: node scripts/criar-admin.mjs <email> <senha> ["Nome Completo"]
 *
 * A senha é pedida na linha de comando de propósito: fica no histórico do shell.
 * Troque-a no primeiro acesso, ou passe por variável: ADMIN_PASS=... node ...
 */
import { readFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";

const env = Object.fromEntries(
  readFileSync(".env.local", "utf8").split("\n").filter((l) => /^[A-Z_]+=/.test(l))
    .map((l) => { const i = l.indexOf("="); return [l.slice(0, i), l.slice(i + 1).trim()]; }),
);

const [email, senhaArg, nomeArg] = process.argv.slice(2);
const senha = process.env.ADMIN_PASS || senhaArg;
if (!email || !senha) {
  console.error('uso: node scripts/criar-admin.mjs <email> <senha> ["Nome Completo"]');
  process.exit(1);
}
const nome = nomeArg || email.split("@")[0].replace(/[._-]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());

const db = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false },
});

if (senha.length < 12) {
  console.warn(`! senha de ${senha.length} caracteres para uma conta que vê CPF, dívida e move dinheiro.`);
  console.warn("  Troque por uma longa assim que entrar, e ligue o MFA em Configurações.");
}

// Reaproveita o usuário quando o e-mail já existe, em vez de falhar
const { data: lista } = await db.auth.admin.listUsers({ page: 1, perPage: 1000 });
const existente = lista?.users.find((u) => u.email?.toLowerCase() === email.toLowerCase());

let uid;
if (existente) {
  uid = existente.id;
  const { error } = await db.auth.admin.updateUserById(uid, { password: senha, email_confirm: true });
  if (error) throw new Error(error.message);
  console.log(`usuário já existia; senha redefinida (${email})`);
} else {
  const { data, error } = await db.auth.admin.createUser({
    email, password: senha, email_confirm: true, user_metadata: { full_name: nome },
  });
  if (error) throw new Error(error.message);
  uid = data.user.id;
  console.log(`usuário criado (${email})`);
}

const { error: pe } = await db.from("profiles")
  .upsert({ id: uid, role: "admin", full_name: nome, email, active: true }, { onConflict: "id" });
if (pe) throw new Error(pe.message);

const { data: perfil } = await db.from("profiles").select("role, full_name, active").eq("id", uid).single();
console.log(`perfil: ${perfil.full_name} · ${perfil.role} · ${perfil.active ? "ativo" : "inativo"}`);
console.log("entre em /entrar com esse e-mail e senha");
