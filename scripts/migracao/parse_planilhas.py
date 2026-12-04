#!/usr/bin/env python3
"""Le a ficha por cliente (A a Z TESTE.xlsx) e o relatorio mensal alimentado a
mao (TESTE REL.xlsx), confere o cruzamento das duas e emite carteira.json.

Estrutura de cada bloco da ficha A a Z:
  <linha do nome>            A="NOME:"|vazio, B=apelido, C/D=socio/responsavel
  ENDERECO/IDENTIDADE/CPF    linhas de cadastro (opcionais)
  DESCRICAO|VALOR|DT. AQUISICAO|DT. VENC.   <- tabela de movimentos
  ...                        EMPRESTIMO, COMPLEMENTO, SERVICO, PRINCIPAL(-), QUITOU(-)
  TOTAL | base | | | | TX | taxa | n        <- base da amortizacao + taxa RATE()
  DESCRICAO|VALOR|DT. VENC.|STATUS          <- tabela de cobrancas
  ...                        PARCELA nn / JUROS; STATUS=PAGO ou vazio; E="." marca a vigente
  TOTAL | na_rua | . | juros_vigente | | | principal_vigente | saldo_apos | saldo_devedor
"""
import json
import re
import unicodedata
from datetime import date, datetime
from pathlib import Path

import openpyxl

ROOT = Path(__file__).resolve().parents[2]
FICHA = ROOT / "A a Z TESTE.xlsx"
REL = ROOT / "TESTE REL.xlsx"
OUT = Path(__file__).resolve().parent / "carteira.json"


def norm(v):
    """Caixa alta, sem acento, espacos colapsados. A planilha tem cp1252 quebrado."""
    if v is None:
        return ""
    t = str(v).replace("�", "")
    t = unicodedata.normalize("NFKD", t).encode("ascii", "ignore").decode()
    return re.sub(r"\s+", " ", t).strip().upper()


def txt(v):
    return "" if v is None else re.sub(r"\s+", " ", str(v)).strip()


def num(v):
    if isinstance(v, bool):
        return None
    if isinstance(v, (int, float)):
        return float(v)
    if isinstance(v, str):
        t = v.strip().replace("R$", "").replace(".", "").replace(",", ".")
        try:
            return float(t)
        except ValueError:
            return None
    return None


def dt(v):
    if isinstance(v, datetime):
        return v.date().isoformat()
    if isinstance(v, date):
        return v.isoformat()
    if isinstance(v, str):
        m = re.match(r"^(\d{1,2})[./](\d{1,2})[./](\d{2,4})$", v.strip())
        if m:
            d, mo, y = (int(x) for x in m.groups())
            if d > 31:  # lancamentos antigos usam aa.mm.dd
                d, y = y, d
            if y < 100:
                y += 2000
            try:
                return date(y, mo, d).isoformat()
            except ValueError:
                return None
    return None


def cents(x):
    return None if x is None else int(round(x * 100))


ws = openpyxl.load_workbook(FICHA, data_only=True).active
MAXR, MAXC = ws.max_row, ws.max_column


def cell(r, c):
    return ws.cell(r, c).value


def rowvals(r):
    return [cell(r, c) for c in range(1, MAXC + 1)]


def blank(r):
    return not any(txt(v) for v in rowvals(r))


def is_mov_header(r):
    return norm(cell(r, 1)).startswith("DESCRI") and "AQUISI" in norm(cell(r, 3))


def is_cob_header(r):
    return norm(cell(r, 1)).startswith("DESCRI") and "STATUS" in norm(cell(r, 4))


CAD_LABELS = ("ENDERECO", "IDENTIDADE", "CPF", "TELEFONE", "NOME COMPLETO", "RG", "OBS")
mov_headers = [r for r in range(1, MAXR + 1) if is_mov_header(r)]


def find_name_row(mov_r):
    """Sobe a partir do cabecalho de movimentos ate achar a linha do apelido."""
    for r in range(mov_r - 1, max(0, mov_r - 10), -1):
        a, b = norm(cell(r, 1)), txt(cell(r, 2))
        if a.startswith("NOME") and not a.startswith("NOME COMPLETO") and b:
            return r
        if not a and b and not any(k in norm(b) for k in CAD_LABELS):
            return r
    return mov_r - 1


def read_cadastro(r0, r1):
    """Colhe rotulo -> valor nos pares de coluna A/B e C/D das linhas de cadastro."""
    out = {}
    for r in range(r0, r1):
        for lab_c, val_c in ((1, 2), (3, 4)):
            raw = txt(cell(r, lab_c))
            if not raw:
                continue
            m = re.match(r"^([^-:0-9]+?)\s*[-:]\s*(.*)$", raw)
            if not m:
                continue
            key, inline = norm(m.group(1)), m.group(2).strip()
            val = inline or txt(cell(r, val_c))
            if key in ("ENDERECO", "IDENTIDADE", "CPF", "TELEFONE", "NOME COMPLETO") and val:
                out.setdefault(key, val)
    return out


blocks = []
for i, mh in enumerate(mov_headers):
    nr = find_name_row(mh)
    end = find_name_row(mov_headers[i + 1]) if i + 1 < len(mov_headers) else MAXR + 1

    b = {
        "linha": nr,
        "apelido": txt(cell(nr, 2)) or txt(cell(nr, 1)),
        "socio": txt(cell(nr, 3)),
        "responsavel": txt(cell(nr, 4)),
        "cadastro": read_cadastro(nr, mh),
        "movimentos": [],
        "cobrancas": [],
        "base_cents": None,
        "taxa": None,
        "n_parcelas": None,
        "na_rua_cents": None,
        "juros_vigente_cents": None,
        "principal_vigente_cents": None,
        "saldo_apos_cents": None,
        "saldo_devedor_cents": None,
    }

    r = mh + 1
    while r < end and norm(cell(r, 1)) != "TOTAL" and not is_cob_header(r):
        d, v = txt(cell(r, 1)), num(cell(r, 2))
        if d:
            b["movimentos"].append({
                "linha": r,
                "descricao": d,
                "valor_cents": cents(v),
                "aquisicao": dt(cell(r, 3)),
                "vencimento": dt(cell(r, 4)),
            })
        r += 1

    if r < end and norm(cell(r, 1)) == "TOTAL":
        b["linha_base"] = r
        b["base_cents"] = cents(num(cell(r, 2)))
        b["taxa"] = num(cell(r, 7))
        b["n_parcelas"] = num(cell(r, 8))
        r += 1

    # As cobrancas vem em etapas: uma linha com valor e SEM data de vencimento
    # ("JUNTOU TUDO", "NOVO ACORDO", ou so o numero) renegocia a divida e abandona
    # a tabela anterior. A etapa vigente e sempre a ultima.
    b["etapas"] = [{
        "linha": b.get("linha_base"),
        "rotulo": "ABERTURA",
        "base_cents": b["base_cents"],
        "taxa": b["taxa"],
        "n_parcelas": b["n_parcelas"],
        "cobrancas": [],
    }]
    ch = next((x for x in range(r, end) if is_cob_header(x)), None)
    if ch:
        r = ch + 1
        while r < end and norm(cell(r, 1)) != "TOTAL":
            d, v, venc = txt(cell(r, 1)), num(cell(r, 2)), dt(cell(r, 3))
            quebra_texto = venc is None and any(
                k in norm(d) for k in ("NOVO ACORDO", "ACORDO", "JUNTOU", "REATIV", "QUITOU"))
            if (v is not None and venc is None) or quebra_texto:
                b["etapas"].append({
                    "linha": r,
                    "rotulo": d or "RENEGOCIACAO",
                    "base_cents": cents(v),
                    "taxa": num(cell(r, 7)),
                    "n_parcelas": num(cell(r, 8)),
                    "cobrancas": [],
                })
            elif d and v is not None and venc is not None:
                st = norm(cell(r, 4))
                cob = {
                    "linha": r,
                    "descricao": d,
                    "valor_cents": cents(v),
                    "vencimento": venc,
                    "status": "PAGO" if st.startswith("PAGO") else st,
                    "vigente": txt(cell(r, 5)) == ".",
                    "juros_cents": cents(num(cell(r, 6))),
                    "principal_cents": cents(num(cell(r, 7))),
                    "saldo_cents": cents(num(cell(r, 8))),
                }
                b["etapas"][-1]["cobrancas"].append(cob)
                b["cobrancas"].append(cob)
            r += 1
    # a etapa seguinte pode nao declarar taxa/n; herda da abertura quando faltar
    for i, e in enumerate(b["etapas"][1:], 1):
        if e["taxa"] is None and e["n_parcelas"] is not None:
            e["taxa"] = b["etapas"][i - 1]["taxa"]
    b["etapa_vigente"] = len(b["etapas"]) - 1

    ft = next((x for x in range(r, end) if norm(cell(x, 1)) == "TOTAL"), None)
    if ft:
        b["linha_total"] = ft
        b["na_rua_cents"] = cents(num(cell(ft, 2)))
        b["juros_vigente_cents"] = cents(num(cell(ft, 4)))
        b["principal_vigente_cents"] = cents(num(cell(ft, 7)))
        b["saldo_apos_cents"] = cents(num(cell(ft, 8)))
        sd = num(cell(ft, 9))
        # fichas sem a coluna I guardam o saldo devedor na G do TOTAL final
        b["saldo_devedor_cents"] = cents(sd) if sd is not None else b["principal_vigente_cents"]
    blocks.append(b)


rl = openpyxl.load_workbook(REL, data_only=True).active
rel_rows = []
for r in range(3, rl.max_row + 1):
    nome = txt(rl.cell(r, 1).value)
    if not nome:
        continue
    rel_rows.append({
        "linha": r,
        "nome": nome,
        "na_rua_cents": cents(num(rl.cell(r, 2).value)),
        "saldo_devedor_cents": cents(num(rl.cell(r, 3).value)),
        "taxa": num(rl.cell(r, 4).value),
        "negocio": norm(rl.cell(r, 5).value),
        "socio": txt(rl.cell(r, 6).value),
        "responsavel": txt(rl.cell(r, 7).value),
        "valor_cents": cents(num(rl.cell(r, 8).value)),
        "juros_cents": cents(num(rl.cell(r, 9).value)),
        "vencimento": dt(rl.cell(r, 10).value),
        "referencia": txt(rl.cell(r, 11).value),
    })


def key(s):
    return re.sub(r"[^A-Z0-9]", "", norm(s))


def match(nome):
    k = key(nome)
    for b in blocks:
        if key(b["apelido"]) == k:
            return b
    cands = [b for b in blocks
             if key(b["apelido"]).startswith(k[:14]) or k.startswith(key(b["apelido"])[:14])]
    return cands[0] if len(cands) == 1 else None


for b in blocks:
    b["rel"] = None
for rr in rel_rows:
    b = match(rr["nome"])
    rr["ficha_linha"] = b["linha"] if b else None
    if b:
        b["rel"] = rr

OUT.write_text(json.dumps({"fichas": blocks, "relatorio": rel_rows}, ensure_ascii=False, indent=1),
                encoding="utf-8")
print(f"fichas={len(blocks)} relatorio={len(rel_rows)} -> {OUT.relative_to(ROOT)}")
print("sem par no relatorio:", [b["apelido"] for b in blocks if not b["rel"]])
print("sem ficha:", [r["nome"] for r in rel_rows if not r["ficha_linha"]])
