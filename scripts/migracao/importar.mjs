/**
 * Importa a carteira real das planilhas para o Supabase.
 *
 * Entrada: scripts/migracao/carteira.json (gerado por parse_planilhas.py)
 * Uso:  node scripts/migracao/importar.mjs [--dry] [--reset]
 *   --dry    só imprime o que faria
 *   --reset  apaga a importação anterior (origin='planilha') antes de gravar
 *
 * Cada ETAPA da ficha vira um contrato. A última etapa fica ativa; as anteriores
 * ficam settled e são apontadas por replaces_contract_id da seguinte, saindo da
 * carteira viva. Parcelas com PAGO entram quitadas com paid_at = vencimento,
 * porque a ficha não registra a data da baixa — marcadas com imported=true.
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";

const flags = process.argv.slice(2);
const DRY = flags.includes("--dry");
const RESET = flags.includes("--reset");

function env(key) {
  if (process.env[key]) return process.env[key];
  const line = readFileSync(path.resolve(".env.local"), "utf8")
    .split(/\r?\n/)
    .find((l) => l.trim().startsWith(`${key}=`));
  const v = line?.slice(line.indexOf("=") + 1).trim().replace(/^["']|["']$/g, "");
  if (!v) throw new Error(`${key} não encontrada no ambiente nem no .env.local`);
  return v;
}

const URL_BASE = `${env("NEXT_PUBLIC_SUPABASE_URL")}/rest/v1`;
const KEY = env("SUPABASE_SERVICE_ROLE_KEY");

async function rest(method, pathname, body, prefer) {
  const r = await fetch(`${URL_BASE}/${pathname}`, {
    method,
    headers: {
      apikey: KEY,
      Authorization: `Bearer ${KEY}`,
      "Content-Type": "application/json",
      ...(prefer ? { Prefer: prefer } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await r.text();
  if (!r.ok) throw new Error(`${method} ${pathname} -> ${r.status} ${text.slice(0, 500)}`);
  return text ? JSON.parse(text) : null;
}

const select = (p) => rest("GET", p);
const insert = (table, rows) => rest("POST", table, rows, "return=representation");

// ------------------------------------------------------------------ helpers
const digits = (s) => (s || "").replace(/\D/g, "");
const sha256 = (s) => createHash("sha256").update(s).digest("hex");
const brl = (c) => (c / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

/** Telefone da ficha vem como "99007-6995" ou "24 99243-0447"; assume DDD 21 quando falta. */
function phone(raw) {
  const d = digits(raw);
  if (!d) return null;
  if (d.length >= 12) return `+${d}`;
  if (d.length === 11 || d.length === 10) return `+55${d}`;
  if (d.length === 9 || d.length === 8) return `+5521${d}`;
  return null;
}

const toIso = (d) => `${d}T12:00:00-03:00`;
const annual = (m) => Number(((1 + m) ** 12 - 1).toFixed(8));

/** Modalidade de uma etapa a partir do que ela tem dentro. */
function kindOf(etapa, relNegocio, ultima) {
  const cobr = etapa.cobrancas;
  const temPrice = cobr.some((c) => c.juros_cents !== null) && (etapa.taxa || 0) > 0;
  if (temPrice) return "parcela";
  const soJuros = cobr.length > 0 && cobr.every((c) => /^JUROS/i.test(c.descricao));
  if (soJuros) return "juros";
  if (ultima) {
    if (relNegocio === "JUROS") return "juros";
    if (relNegocio === "REATIV") return "reativacao";
    if (relNegocio === "ACORDO") return "acordo";
    if (relNegocio === "PARCELA") return "parcela";
  }
  return /ABATIMENTO/i.test(cobr[0]?.descricao || "") ? "acordo" : "reativacao";
}

/** Divide uma cobrança em juros e principal. */
function split(cob, kind) {
  if (cob.juros_cents !== null) {
    return { interest: cob.juros_cents, principal: cob.principal_cents ?? cob.valor_cents - cob.juros_cents };
  }
  if (/^JUROS/i.test(cob.descricao) || kind === "juros") {
    return { interest: cob.valor_cents, principal: 0 };
  }
  return { interest: 0, principal: cob.valor_cents };
}

/**
 * Status da ficha -> status da parcela. Em etapa já renegociada, o que ficou em
 * aberto foi substituído pelo novo acordo: cancela, senão viraria atraso fantasma.
 */
function statusOf(cob, superada = false) {
  const st = (cob.status || "").toUpperCase();
  if (superada && st !== "PAGO") {
    const f = st.match(/^FALTA\s+([\d.,]+)$/);
    const falta = f ? Math.round(parseFloat(f[1].replace(/\./g, "").replace(",", ".")) * 100) : 0;
    return {
      status: "cancelled",
      paid: falta ? Math.max(0, cob.valor_cents - falta) : 0,
      note: `superada pela renegociação${st ? ` (${st})` : ""}`,
    };
  }
  if (st === "PAGO") return { status: "paid", paid: cob.valor_cents, note: null };
  if (st === "PULOU") return { status: "cancelled", paid: 0, note: "PULOU" };
  const falta = st.match(/^FALTA\s+([\d.,]+)$/);
  if (falta) {
    const f = Math.round(parseFloat(falta[1].replace(/\./g, "").replace(",", ".")) * 100);
    return { status: "partial", paid: Math.max(0, cob.valor_cents - f), note: st };
  }
  return { status: "open", paid: 0, note: st || null };
}

// ------------------------------------------------------------------ carga
const data = JSON.parse(readFileSync(path.resolve("scripts/migracao/carteira.json"), "utf8"));
const fichas = data.fichas;

// AMANCY: o relatório traz o saldo DEPOIS da parcela de dezembro; as outras 15 fichas
// Price usam o saldo ANTES (coluna I). A ficha é a fonte correta.
const SALDO_DA_FICHA = new Set(["AMANCY SABERES - METRO RIO"]);

const [lender] = await select("lenders?select=id&active=eq.true&limit=1");
if (!lender) throw new Error("nenhum lender ativo");

if (RESET && !DRY) {
  const antigos = await select("contracts?select=id&origin=eq.planilha");
  if (antigos.length) {
    await rest("DELETE", "installments?contract_id=in.(" + antigos.map((c) => c.id).join(",") + ")");
    await rest("DELETE", "contracts?replaces_contract_id=not.is.null&origin=eq.planilha");
    await rest("DELETE", "contracts?origin=eq.planilha");
  }
  await rest("DELETE", "customers?origin=eq.planilha");
  console.log(`reset: ${antigos.length} contratos legados removidos`);
} else if (!DRY) {
  const [{ count } = {}] = await select("contracts?select=count&origin=eq.planilha");
  if (Number(count) > 0) {
    console.error(`já existem ${count} contratos importados; use --reset para refazer`);
    process.exit(2);
  }
}

let seq = 0;
const resumo = { clientes: 0, contratos: 0, parcelas: 0, pagas: 0, abertas: 0, dez: 0 };
const criadosDez = [];

for (const f of fichas) {
  const rel = f.rel;
  const cad = f.cadastro || {};
  const cpf = digits(cad.CPF) || null;

  const cliente = {
    full_name: cad["NOME COMPLETO"] || f.apelido,
    nickname: f.apelido,
    cpf,
    cpf_hash: cpf ? sha256(cpf) : null,
    phone: phone(cad.TELEFONE),
    address: cad.ENDERECO || null,
    document_rg: cad.IDENTIDADE || null,
    origin: "planilha",
    legacy_ref: { ficha_linha: f.linha, socio: rel.socio, responsavel: rel.responsavel },
  };

  const etapas = f.etapas.filter((e) => e.cobrancas.length > 0);
  if (etapas.length === 0) { console.warn(`! ${f.apelido}: nenhuma cobrança, pulando`); continue; }

  if (DRY) {
    console.log(`\n${f.apelido}  [${rel.negocio}]  cpf=${cpf || "-"}  tel=${cliente.phone || "-"}`);
  }

  let customerId = null;
  if (!DRY) {
    const [row] = await insert("customers", [cliente]);
    customerId = row.id;
  }
  resumo.clientes++;

  let anterior = null;
  for (let i = 0; i < etapas.length; i++) {
    const e = etapas[i];
    const ultima = i === etapas.length - 1;
    const kind = kindOf(e, rel.negocio, ultima);

    let taxa = ultima && kind === "juros"
      ? (rel.taxa ?? e.taxa ?? 0)
      : (e.taxa ?? (kind === "parcela" ? rel.taxa : 0) ?? 0);
    // etapa de rolagem antiga não declara TX: deduz da própria cobrança sobre a base
    if (kind === "juros" && !taxa && e.base_cents > 0 && e.cobrancas.length) {
      taxa = Number((e.cobrancas[0].valor_cents / e.base_cents).toFixed(8));
    }

    const cobr = [...e.cobrancas];

    // O relatório cobra dezembro/2026; em rolagem e acordo essa cobrança ainda não
    // existe na ficha. Cria para o mês de referência quando faltar.
    const temDez = cobr.some((c) => (c.vencimento || "").startsWith("2026-12"));
    if (ultima && !temDez && rel.vencimento && (rel.valor_cents || 0) > 0) {
      cobr.push({
        descricao: kind === "juros" ? "JUROS" : "PARCELA",
        valor_cents: rel.valor_cents,
        vencimento: rel.vencimento,
        status: "",
        juros_cents: kind === "juros" ? rel.valor_cents : rel.juros_cents,
        principal_cents: kind === "juros" ? 0 : rel.valor_cents - (rel.juros_cents || 0),
        saldo_cents: null,
        origem_relatorio: true,
      });
      resumo.dez++;
      criadosDez.push(`${f.apelido}: ${brl(rel.valor_cents)} em ${rel.vencimento}`);
    }

    const total = cobr.reduce((s, c) => s + c.valor_cents, 0);
    const principal = e.base_cents ?? rel.saldo_devedor_cents ?? total;
    const saldo = ultima
      ? (SALDO_DA_FICHA.has(f.apelido) ? f.saldo_devedor_cents : rel.saldo_devedor_cents) ?? 0
      : 0;
    const abertas = cobr.filter((c) => ["open", "partial"].includes(statusOf(c, !ultima).status));

    seq++;
    const contrato = {
      number: `L${String(seq).padStart(4, "0")}`,
      proposal_id: null,
      customer_id: customerId,
      agent_id: null,
      lender_id: lender.id,
      product_version_id: null,
      kind,
      origin: "planilha",
      status: ultima ? (abertas.length ? "active" : "settled") : "settled",
      replaces_contract_id: anterior,
      responsible_name: rel.responsavel || null,
      partner_split: rel.socio || null,
      outstanding_cents: saldo,
      principal_cents: principal,
      net_cents: principal,
      total_cents: total,
      term_months: kind === "juros" ? null : cobr.length,
      monthly_rate: taxa,
      annual_rate: annual(taxa),
      cet_monthly: taxa,
      cet_annual: annual(taxa),
      accepted_at: toIso(cobr[0].vencimento),
      activated_at: toIso(cobr[0].vencimento),
      settled_at: ultima && !abertas.length ? toIso(cobr[cobr.length - 1].vencimento) : null,
      conditions: {
        origem: "planilha A a Z TESTE",
        ficha_linha: f.linha,
        etapa: i,
        rotulo: e.rotulo,
        negocio_relatorio: rel.negocio,
        na_rua_cents: ultima ? rel.na_rua_cents : null,
        movimentos: i === 0 ? f.movimentos : [],
      },
      legacy_ref: { apelido: f.apelido, ficha_linha: f.linha, etapa: i, rotulo: e.rotulo },
    };

    if (DRY) {
      console.log(`  ${ultima ? ">" : " "} ${contrato.number} ${kind.padEnd(10)} `
        + `taxa ${(taxa * 100).toFixed(2)}% principal ${brl(principal)} saldo ${brl(saldo)} `
        + `${cobr.length} parcelas (${abertas.length} abertas) total ${brl(total)}`);
    }

    let contractId = null;
    if (!DRY) {
      const [row] = await insert("contracts", [contrato]);
      contractId = row.id;
    }
    resumo.contratos++;

    const parcelas = cobr.map((c, idx) => {
      const { interest, principal: pr } = split(c, kind);
      const st = statusOf(c, !ultima);
      resumo.parcelas++;
      if (st.status === "paid") resumo.pagas++;
      if (st.status === "open" || st.status === "partial") resumo.abertas++;
      return {
        contract_id: contractId,
        number: idx + 1,
        due_date: c.vencimento,
        amount_cents: c.valor_cents,
        principal_cents: pr,
        interest_cents: interest,
        paid_cents: st.paid,
        status: st.status,
        paid_at: st.paid > 0 ? toIso(c.vencimento) : null,
        imported: true,
        imported_note: c.origem_relatorio ? "criada do relatório de dezembro" : st.note,
      };
    });

    if (!DRY) {
      for (let k = 0; k < parcelas.length; k += 200) {
        await insert("installments", parcelas.slice(k, k + 200));
      }
    }
    anterior = contractId;
  }
}

console.log(`\n${DRY ? "[dry] " : ""}clientes ${resumo.clientes}  contratos ${resumo.contratos}  `
  + `parcelas ${resumo.parcelas} (${resumo.pagas} pagas, ${resumo.abertas} abertas)`);
if (criadosDez.length) {
  console.log(`\ncobranças de dezembro criadas a partir do relatório (${criadosDez.length}):`);
  for (const l of criadosDez) console.log(`  ${l}`);
}
