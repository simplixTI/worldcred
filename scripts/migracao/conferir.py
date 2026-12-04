#!/usr/bin/env python3
"""Confere o cruzamento ficha <-> relatorio e soma os totais da carteira.

Cada ficha pode ter varias ETAPAS (renegociacoes). A etapa vigente e a ultima:
e dela que saem saldo devedor, parcelas em aberto e a cobranca do mes. As etapas
anteriores so contam para o historico de recebimento.
"""
import json
import re
from collections import Counter, defaultdict
from pathlib import Path

HERE = Path(__file__).resolve().parent
d = json.loads((HERE / "carteira.json").read_text(encoding="utf-8"))
fichas = d["fichas"]


def brl(c):
    if c is None:
        return "-"
    return f"{c/100:>14,.2f}".replace(",", "_").replace(".", ",").replace("_", ".")


def pct(t):
    return "-" if t is None else f"{t*100:6.2f}%"


def eq(a, b, tol=1):
    return None if a is None or b is None else abs(a - b) <= tol


def pago(cob):
    """Quanto entrou nesta cobranca. FALTA n significa que faltou n do valor."""
    st = (cob["status"] or "").upper()
    if st == "PAGO":
        return cob["valor_cents"]
    m = re.match(r"^FALTA\s+([\d.,]+)$", st)
    if m:
        falta = round(float(m.group(1).replace(".", "").replace(",", ".")) * 100)
        return max(0, cob["valor_cents"] - falta)
    return 0


def split(cob, etapa):
    """Divide o que entrou numa cobranca em (juros, amortizacao)."""
    v = pago(cob)
    if v == 0:
        return 0, 0
    # recebimento parcial divide na mesma proporcao do juros/principal da parcela
    frac = v / cob["valor_cents"] if cob["valor_cents"] else 0
    if cob["juros_cents"] is not None:
        return round(cob["juros_cents"] * frac), round((cob["principal_cents"] or 0) * frac)
    if cob["descricao"].upper().startswith("JUROS"):
        return v, 0
    taxa = etapa.get("taxa") or 0
    if not taxa:  # acordo/reativacao: parcela e 100% abatimento de principal
        return 0, v
    return v, 0  # etapa com taxa mas sem decomposicao: trata como juros


print("=" * 120)
print("1. CRUZAMENTO   ficha 'A a Z TESTE'  x  relatorio 'TESTE REL' (dezembro/2026)")
print("=" * 120)
print(f"{'APELIDO':32} {'NEGOCIO':8} {'NA RUA':>13} {'SLD DEV':>13} {'TAXA':>7} "
      f"{'A COBRAR':>12} {'JUROS':>12} {'VENC':10} CONFERE")
probs = []
for f in fichas:
    r = f["rel"]
    vig_et = f["etapas"][f["etapa_vigente"]]
    abertas = [c for c in vig_et["cobrancas"] if c["status"] != "PAGO"]
    prox = abertas[0] if abertas else None
    checks = {
        "na_rua": eq(f["na_rua_cents"], r["na_rua_cents"]),
        "sld_dev": eq(f["saldo_devedor_cents"], r["saldo_devedor_cents"]),
    }
    if prox:
        checks["a_cobrar"] = eq(prox["valor_cents"], r["valor_cents"], tol=500)
        checks["mes_venc"] = prox["vencimento"][:7] == (r["vencimento"] or "")[:7]
    bad = [k for k, v in checks.items() if v is False]
    if bad:
        probs.append((f, r, bad, prox))
    print(f"{f['apelido'][:32]:32} {r['negocio'][:8]:8} {brl(r['na_rua_cents'])} "
          f"{brl(r['saldo_devedor_cents'])} {pct(r['taxa'])} {brl(r['valor_cents'])} "
          f"{brl(r['juros_cents'])} {str(r['vencimento']):10} "
          f"{'ok' if not bad else '!! ' + ','.join(bad)}")

print()
print("=" * 120)
print("2. ETAPAS E PARCELAS POR FICHA   (etapa vigente marcada com >)")
print("=" * 120)
tot = Counter()
for f in fichas:
    print(f"\n{f['apelido']}   [{f['rel']['negocio']}]  resp {f['rel']['responsavel'] or '-'}"
          f"  socio {f['rel']['socio'] or '-'}  (ficha linha {f['linha']})")
    mov_pos = sum(m["valor_cents"] for m in f["movimentos"] if (m["valor_cents"] or 0) > 0)
    mov_neg = sum(-m["valor_cents"] for m in f["movimentos"] if (m["valor_cents"] or 0) < 0)
    print(f"    movimentos: liberado {brl(mov_pos)}   baixas de principal {brl(mov_neg)}")
    for i, e in enumerate(f["etapas"]):
        cobr = e["cobrancas"]
        if not cobr and i == 0 and len(f["etapas"]) > 1:
            continue
        pagas = [c for c in cobr if c["status"] == "PAGO"]
        abertas = [c for c in cobr if c["status"] != "PAGO"]
        jr = sum(split(c, e)[0] for c in cobr)
        am = sum(split(c, e)[1] for c in cobr)
        rec = sum(pago(c) for c in cobr)
        ar = sum(c["valor_cents"] for c in abertas)
        mark = ">" if i == f["etapa_vigente"] else " "
        print(f"  {mark} etapa {i} {e['rotulo'][:24]:24} base {brl(e['base_cents'])} "
              f"taxa {pct(e['taxa'])} n={str(e['n_parcelas'] or '-'):>4}  "
              f"{len(pagas):3} pagas {brl(rec)} | {len(abertas):3} abertas {brl(ar)}  "
              f"juros {brl(jr)} amort {brl(am)}")
        tot["recebido"] += rec
        tot["juros_recebido"] += jr
        tot["amortizado"] += am
        tot["pagas"] += len(pagas)
        if i == f["etapa_vigente"]:
            tot["a_receber"] += ar
            tot["abertas"] += len(abertas)
        else:
            tot["abandonadas"] += len(abertas)
            tot["a_receber_abandonado"] += ar
    tot["liberado"] += mov_pos
    tot["baixas_mov"] += mov_neg
    tot["na_rua"] += f["rel"]["na_rua_cents"] or 0
    tot["saldo_devedor"] += f["rel"]["saldo_devedor_cents"] or 0
    tot["mes_valor"] += f["rel"]["valor_cents"] or 0
    tot["mes_juros"] += f["rel"]["juros_cents"] or 0

print()
print("=" * 120)
print("3. TOTAIS DA CARTEIRA")
print("=" * 120)
for label, n, c in [
    ("Clientes", len(fichas), None),
    ("Principal liberado (emprestimo/complemento/servico)", None, tot["liberado"]),
    ("Baixas de principal lancadas direto na ficha", None, tot["baixas_mov"]),
    ("", None, None),
    ("RECEBIDO (inclui o parcial das cobrancas FALTA)", tot["pagas"], tot["recebido"]),
    ("   juros recebido", None, tot["juros_recebido"]),
    ("   amortizacao recebida", None, tot["amortizado"]),
    ("", None, None),
    ("A RECEBER (parcelas em aberto da etapa vigente)", tot["abertas"], tot["a_receber"]),
    ("   NA RUA conforme relatorio", None, tot["na_rua"]),
    ("SALDO DEVEDOR conforme relatorio", None, tot["saldo_devedor"]),
    ("", None, None),
    ("A COBRAR EM DEZEMBRO/2026", None, tot["mes_valor"]),
    ("   juros do mes", None, tot["mes_juros"]),
    ("   amortizacao do mes", None, tot["mes_valor"] - tot["mes_juros"]),
    ("", None, None),
    ("(parcelas de etapas abandonadas, fora da conta)", tot["abandonadas"], tot["a_receber_abandonado"]),
]:
    if not label:
        print()
        continue
    print(f"{label:54} {n if n is not None else '':>6} {brl(c) if c is not None else '':>16}")

for titulo, campo in (("modalidade (NEGOCIO)", "negocio"), ("responsavel (RESP)", "responsavel"),
                      ("rateio de socios (SOCIO)", "socio")):
    print(f"\nPor {titulo}:")
    g = defaultdict(lambda: Counter())
    for f in fichas:
        x = g[f["rel"][campo] or "(sem)"]
        x["n"] += 1
        x["na_rua"] += f["rel"]["na_rua_cents"] or 0
        x["sld"] += f["rel"]["saldo_devedor_cents"] or 0
        x["mes"] += f["rel"]["valor_cents"] or 0
        x["juros"] += f["rel"]["juros_cents"] or 0
    for k in sorted(g, key=lambda x: -g[x]["sld"]):
        x = g[k]
        print(f"  {k:12} n={x['n']:3}  na rua {brl(x['na_rua'])}  sld dev {brl(x['sld'])}"
              f"  a cobrar {brl(x['mes'])}  juros {brl(x['juros'])}")

if probs:
    print()
    print("=" * 120)
    print("4. DIVERGENCIAS A DECIDIR")
    print("=" * 120)
    for f, r, bad, prox in probs:
        print(f"\n{f['apelido']}  (ficha linha {f['linha']}, relatorio linha {r['linha']})")
        if "na_rua" in bad:
            print(f"   na rua    ficha {brl(f['na_rua_cents'])}  x  relatorio {brl(r['na_rua_cents'])}")
        if "sld_dev" in bad:
            print(f"   sld dev   ficha {brl(f['saldo_devedor_cents'])}  x  relatorio {brl(r['saldo_devedor_cents'])}")
        if "a_cobrar" in bad:
            print(f"   a cobrar  ficha {brl(prox['valor_cents'])} ({prox['descricao']})"
                  f"  x  relatorio {brl(r['valor_cents'])}")
        if "mes_venc" in bad:
            print(f"   venc      ficha {prox['vencimento']}  x  relatorio {r['vencimento']}"
                  f"   (parcela mais antiga em aberto)")

print()
print("=" * 120)
print("5. CADASTRO DISPONIVEL")
print("=" * 120)
falta = Counter()
for f in fichas:
    c = f["cadastro"]
    for k in ("NOME COMPLETO", "CPF", "TELEFONE", "ENDERECO", "IDENTIDADE"):
        if not c.get(k):
            falta[k] += 1
print(f"de {len(fichas)} clientes, quantos NAO tem o dado:")
for k in ("NOME COMPLETO", "CPF", "TELEFONE", "ENDERECO", "IDENTIDADE"):
    print(f"  {k:15} faltando em {falta[k]:2} / {len(fichas)}")
print()
for f in fichas:
    c = f["cadastro"]
    print(f"  {f['apelido'][:30]:30} cpf={c.get('CPF','-')[:18]:18} "
          f"tel={c.get('TELEFONE','-')[:14]:14} nome={c.get('NOME COMPLETO','-')[:30]}")
