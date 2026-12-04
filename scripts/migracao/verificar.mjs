/**
 * Confere o que foi gravado no banco contra os números das planilhas.
 * Uso: node scripts/migracao/verificar.mjs
 */
import { readFileSync } from "node:fs";
import path from "node:path";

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

async function get(p) {
  const r = await fetch(`${BASE}/${p}`, { headers: { apikey: KEY, Authorization: `Bearer ${KEY}` } });
  const t = await r.text();
  if (!r.ok) throw new Error(`${p} -> ${r.status} ${t.slice(0, 300)}`);
  return JSON.parse(t);
}

const brl = (c) => (Number(c) / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const pad = (s, n) => String(s).padEnd(n);

const planilha = JSON.parse(readFileSync(path.resolve("scripts/migracao/carteira.json"), "utf8"));

// ------------------------------------------------------------- banco
const carteira = await get("portfolio_overview?select=*&origin=eq.planilha");
const contratos = await get("contracts?select=id,number,kind,status,outstanding_cents,replaces_contract_id&origin=eq.planilha");
const vivos = contratos.filter((c) => !contratos.some((o) => o.replaces_contract_id === c.id));

const ids = contratos.map((c) => c.id);
let parcelas = [];
for (let i = 0; i < ids.length; i += 25) {
  parcelas = parcelas.concat(
    await get(`installments?select=contract_id,amount_cents,paid_cents,interest_cents,principal_cents,status,due_date&contract_id=in.(${ids.slice(i, i + 25).join(",")})&limit=2000`),
  );
}

const soma = (arr, f) => arr.reduce((s, x) => s + Number(f(x) || 0), 0);
const pagas = parcelas.filter((p) => p.status === "paid");
const jurosRecebido = soma(parcelas, (p) => p.amount_cents > 0 ? Math.floor((p.interest_cents * p.paid_cents) / p.amount_cents) : 0);
const recebido = soma(parcelas, (p) => p.paid_cents);

// ------------------------------------------------------------- planilha
const relSaldo = soma(planilha.relatorio, (r) => r.saldo_devedor_cents);
const relNaRua = soma(planilha.relatorio, (r) => r.na_rua_cents);
const relMes = soma(planilha.relatorio, (r) => r.valor_cents);
// AMANCY: o banco usa o saldo da ficha (R$ 3.615,50), o relatório digitou o de depois
const amancy = planilha.fichas.find((f) => f.apelido === "AMANCY SABERES - METRO RIO");
const relSaldoCorrigido = relSaldo - amancy.rel.saldo_devedor_cents + amancy.saldo_devedor_cents;

const bancoSaldo = soma(vivos, (c) => c.outstanding_cents);

function linha(rotulo, banco, esperado, obs = "", tol = 1) {
  const ok = Math.abs(banco - esperado) <= tol;
  console.log(`${pad(rotulo, 42)} ${pad(brl(banco), 18)} ${pad(brl(esperado), 18)} ${ok ? "ok" : "DIVERGE"} ${obs}`);
  return ok;
}

console.log("=".repeat(110));
console.log("CONFERENCIA  banco x planilha");
console.log("=".repeat(110));
console.log(`${pad("", 42)} ${pad("BANCO", 18)} ${pad("PLANILHA", 18)}`);

// Esperados vindos da planilha, com a mesma regra do importador: cobranca
// "FALTA n" entrou parcialmente, e o parcial divide juros e principal na proporcao.
const pagoDe = (c) => {
  const st = (c.status || "").toUpperCase();
  if (st === "PAGO") return c.valor_cents;
  const m = st.match(/^FALTA\s+([\d.,]+)$/);
  if (!m) return 0;
  const falta = Math.round(parseFloat(m[1].replace(/\./g, "").replace(",", ".")) * 100);
  return Math.max(0, c.valor_cents - falta);
};
let plRecebido = 0, plJuros = 0;
for (const f of planilha.fichas) {
  for (const e of f.etapas) {
    for (const c of e.cobrancas) {
      const v = pagoDe(c);
      if (!v) continue;
      plRecebido += v;
      const frac = c.valor_cents ? v / c.valor_cents : 0;
      if (c.juros_cents !== null) plJuros += Math.floor(c.juros_cents * frac);
      else if (/^JUROS/i.test(c.descricao)) plJuros += v;
      else if (e.taxa) plJuros += v;
    }
  }
}

// alguns centavos de diferença são arredondamento do rateio parcial, não erro de carga
const CENTAVOS = 10;
const checks = [
  linha("Saldo devedor (contratos vivos)", bancoSaldo, relSaldoCorrigido, "AMANCY pela ficha"),
  linha("Recebido (todas as parcelas)", recebido, plRecebido),
  linha("Juros recebido", jurosRecebido, plJuros, "", CENTAVOS),
  linha("Amortizado", recebido - jurosRecebido, plRecebido - plJuros, "", CENTAVOS),
];

console.log();
console.log(`Clientes no banco                          ${pad(new Set(carteira.map((c) => c.customer_id)).size, 18)} ${planilha.fichas.length}`);
console.log(`Contratos gravados                         ${pad(contratos.length, 18)} 34`);
console.log(`  vivos na carteira                        ${vivos.length}`);
console.log(`  etapas superadas                         ${contratos.length - vivos.length}`);
console.log(`Parcelas gravadas                          ${pad(parcelas.length, 18)} 608`);
console.log(`  pagas                                    ${pad(pagas.length, 18)} 350`);
console.log(`  abertas/parciais                         ${parcelas.filter((p) => ["open", "partial"].includes(p.status)).length}`);
console.log(`  canceladas (superadas/PULOU)             ${parcelas.filter((p) => p.status === "cancelled").length}`);

const hoje = new Date().toISOString().slice(0, 10);
const atrasadas = parcelas.filter((p) => ["open", "partial"].includes(p.status) && p.due_date < hoje
  && vivos.some((v) => v.id === p.contract_id));
console.log();
console.log(`Em atraso hoje (${hoje}): ${atrasadas.length} parcelas, ${brl(soma(atrasadas, (p) => p.amount_cents - p.paid_cents))}`);

const dez = parcelas.filter((p) => p.due_date >= "2026-12-01" && p.due_date <= "2026-12-31"
  && vivos.some((v) => v.id === p.contract_id) && ["open", "partial"].includes(p.status));
// O banco guarda o que a ficha agendou; o relatório guarda o que decidiram cobrar.
// São coisas diferentes de propósito: CARLOS FERRAO (ficha 120 x relatório 124,50,
// que é 830 x 15%) e DECO PM (ficha agenda 500, relatório manda cobrar 0).
const dezBanco = soma(dez, (p) => p.amount_cents - p.paid_cents);
console.log(`${pad("A cobrar em dezembro/2026", 42)} ${pad(brl(dezBanco), 18)} ${pad(brl(relMes), 18)} `
  + `diferenca ${brl(dezBanco - relMes)} (ficha agendada x decidida no relatorio)`);

console.log();
console.log("Situação da carteira:");
for (const s of ["em dia", "atrasado", "quitado", "sem cobranca"]) {
  const g = carteira.filter((c) => c.situacao === s);
  if (g.length) console.log(`  ${pad(s, 14)} ${pad(g.length, 4)} contratos  saldo ${brl(soma(g, (c) => c.saldo_devedor_cents))}  atraso ${brl(soma(g, (c) => c.atraso_cents))}`);
}

console.log();
console.log("Por modalidade:");
for (const k of ["parcela", "juros", "acordo", "reativacao"]) {
  const g = carteira.filter((c) => c.kind === k);
  if (g.length) console.log(`  ${pad(k, 12)} ${pad(g.length, 4)} contratos  saldo ${brl(soma(g, (c) => c.saldo_devedor_cents))}`);
}

console.log();
console.log("Por responsável:");
for (const r of [...new Set(carteira.map((c) => c.responsible_name))].sort()) {
  const g = carteira.filter((c) => c.responsible_name === r);
  console.log(`  ${pad(r || "(sem)", 12)} ${pad(g.length, 4)} contratos  saldo ${brl(soma(g, (c) => c.saldo_devedor_cents))}  atraso ${brl(soma(g, (c) => c.atraso_cents))}`);
}

console.log();
console.log(checks.every(Boolean) ? "TODAS AS SOMAS CONFEREM" : "ALGUMA SOMA DIVERGE — ver acima");
process.exit(checks.every(Boolean) ? 0 : 1);
