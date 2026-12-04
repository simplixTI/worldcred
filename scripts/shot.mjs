/**
 * Captura telas do admin logado, para inspecionar o layout de verdade.
 * Uso: node scripts/shot.mjs [BASE]  (padrão http://localhost:3000)
 *
 * Salva em .shots/<pagina>-<largura>.png nas larguras de notebook e de TV, e
 * reporta qualquer elemento cujo conteúdo esteja estourando a própria caixa.
 */
import { readFileSync, mkdirSync } from "node:fs";
import { chromium } from "playwright";

const env = Object.fromEntries(
  readFileSync(".env.local", "utf8").split("\n").filter((l) => /^[A-Z_]+=/.test(l))
    .map((l) => { const i = l.indexOf("="); return [l.slice(0, i), l.slice(i + 1).trim()]; }),
);
const BASE = process.argv[2] || "http://localhost:3000";
const ref = env.NEXT_PUBLIC_SUPABASE_URL.match(/https:\/\/([^.]+)/)[1];

const r = await fetch(`${env.NEXT_PUBLIC_SUPABASE_URL}/auth/v1/token?grant_type=password`, {
  method: "POST",
  headers: { apikey: env.NEXT_PUBLIC_SUPABASE_ANON_KEY, "Content-Type": "application/json" },
  body: JSON.stringify({ email: process.env.SHOT_EMAIL || "admin@worldcred.demo", password: process.env.SHOT_PASS || "Demo@12345" }),
});
const sess = await r.json();
if (!sess.access_token) throw new Error(`login falhou: ${JSON.stringify(sess).slice(0, 200)}`);

const val = "base64-" + Buffer.from(JSON.stringify(sess)).toString("base64url");
const chunks = val.match(/.{1,3000}/g);
const cookies = (chunks.length === 1
  ? [{ name: `sb-${ref}-auth-token`, value: val }]
  : chunks.map((c, i) => ({ name: `sb-${ref}-auth-token.${i}`, value: c }))
).map((c) => ({ ...c, domain: "localhost", path: "/" }));

mkdirSync(".shots", { recursive: true });
const browser = await chromium.launch();
const context = await browser.newContext({ deviceScaleFactor: 1 });
await context.addCookies(cookies);

// 1280 = notebook do gestor, 1920 = a TV da sala
const TAMANHOS = [{ w: 1280, h: 900 }, { w: 1920, h: 1080 }];
// a ficha do contrato entra pelo pior caso: o maior atraso da carteira
const pior = await (async () => {
  const r = await fetch(`${env.NEXT_PUBLIC_SUPABASE_URL}/rest/v1/portfolio_overview`
    + "?select=id&order=atraso_cents.desc&limit=1",
    { headers: { apikey: env.SUPABASE_SERVICE_ROLE_KEY, Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}` } });
  return (await r.json())[0]?.id;
})();

// um cliente com cadastro incompleto é o pior caso da ficha
const cliente = await (async () => {
  const r = await fetch(`${env.NEXT_PUBLIC_SUPABASE_URL}/rest/v1/customers`
    + "?select=id&origin=eq.planilha&cpf=is.null&limit=1",
    { headers: { apikey: env.SUPABASE_SERVICE_ROLE_KEY, Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}` } });
  return (await r.json())[0]?.id;
})();

const PAGINAS = [
  { nome: "painel", path: "/admin" },
  { nome: "clientes", path: "/admin/clientes" },
  ...(cliente ? [{ nome: "cliente", path: `/admin/clientes/${cliente}` }] : []),
  { nome: "carteira", path: "/admin/carteira" },
  { nome: "carteira-atrasado", path: "/admin/carteira?situacao=atrasado" },
  ...(pior ? [{ nome: "contrato", path: `/admin/carteira/${pior}` }] : []),
];

const page = await context.newPage();
for (const { w, h } of TAMANHOS) {
  await page.setViewportSize({ width: w, height: h });
  for (const { nome, path } of PAGINAS) {
    await page.goto(BASE + path, { waitUntil: "networkidle" });
    await page.waitForTimeout(900); // deixa as animações assentarem
    const arquivo = `.shots/${nome}-${w}.png`;
    await page.screenshot({ path: arquivo, fullPage: true });

    // Qualquer caixa cujo conteúdo transborda horizontalmente é defeito de layout
    const estouros = await page.evaluate(() => {
      const out = [];
      for (const el of document.querySelectorAll("body *")) {
        const s = getComputedStyle(el);
        if (s.overflowX !== "visible" && s.overflowX !== "clip") continue;
        if (el.scrollWidth > el.clientWidth + 1 && el.clientWidth > 0) {
          out.push({
            tag: el.tagName.toLowerCase(),
            cls: (el.className?.baseVal ?? el.className ?? "").toString().slice(0, 70),
            txt: (el.textContent || "").trim().slice(0, 50),
            scroll: el.scrollWidth, client: el.clientWidth,
          });
        }
      }
      return out.slice(0, 12);
    });
    const docOverflow = await page.evaluate(() =>
      document.documentElement.scrollWidth > window.innerWidth + 1);
    console.log(`${arquivo}  estouros=${estouros.length}${docOverflow ? "  PAGINA COM SCROLL HORIZONTAL" : ""}`);
    for (const e of estouros) console.log(`    ${e.tag}.${e.cls} ${e.scroll}>${e.client} "${e.txt}"`);
  }
}
await browser.close();
console.log("pronto");
