"""PLOA federal 2027 original (OFSS): reproducible extraction of credit tables.
Fail closed on changed documents, missing codes or any unreconciled unit.
SPDX-License-Identifier: AGPL-3.0-only
"""
import argparse
from collections import Counter
import gzip
import hashlib
import json
from pathlib import Path
import re
import subprocess
from urllib.request import urlopen
from openpyxl import load_workbook
from ploa.domain.classifications import DIMENSIONS, LABELS

BASE = "https://www.gov.br/planejamento/pt-br/assuntos/orcamento/orcamentos-anuais/2027"
SOURCES = {
    "v3.pdf": ("volume3finalploa2027_momento5000_siopproducao202608281858.pdf/@@display-file/file", "3acb58fbfab7fe6b4f85ab20eb2079bbb9189c59d224cfdb857eab8cda1b85dd"),
    "v4a.pdf": ("volume4finaltomo1ploa2027_momento5000_siopproducao202608281858.pdf/@@display-file/file", "9c26f931411851ae423ec2b6364227c951d23d257ab7217f0acc05c8125d4c57"),
    "v4b.pdf": ("volume4finaltomo2ploa2027_momento5000_siopproducao202608281858.pdf/@@display-file/file", "2391fb01da35b0aad44d590f5987d04b41362988e17658040e84b3288fc502ec"),
    "v5.pdf": ("volume5finalploa2027_momento5000_siopproducao202608281858.pdf/@@display-file/file", "d571209c31e382e85140f52c26a4fcb9e22722a9019a6c3469a5782d794ddb26"),
    "cadastro.xlsx": ("ploa-2027/volume_4_inciso_13_cadastro_de_acoes.xlsx/@@download/file", "d685870a9bd483578c896e7a3a36015cecd44e4d63be149401fa708e970cca53"),
}
EXPECTED = {
    "v3.pdf": (1283, 78, 113352265908),
    "v4a.pdf": (2315, 59, 1647411886790),
    "v4b.pdf": (2939, 131, 5232376662057),
    "v5.pdf": (3513, 152, 246324679171),
}
TOTAL = 7239465493926
STAGES = ["proposed", "congress_approved", "approved", "authorized", "committed", "liquidated", "paid"]
ACTION = re.compile(r"^([A-Z0-9]{4})\s+([A-Z0-9]{4})\s+(.*?)\s+(\d{2})\s+(\d{3})(?:\s+[\d.]+)?\s*$")
LOCALIZER = re.compile(r"^([A-Z0-9]{4})\s+([A-Z0-9]{4})\s+([A-Z0-9]{4})\s+")
FINANCIAL = re.compile(r"\b([FS])\s+([1-69])\s*-\s*([A-Z]{3})\s+(\d)\s+(\d{2})\s+(\d)\s+(\d{4})\s+([\d.]+)\s*$")

def verified_sources(cache):
    cache.mkdir(parents=True, exist_ok=True)
    evidence = []
    for name, (suffix, sha) in SOURCES.items():
        path = cache / name
        url = BASE + "/" + suffix
        if not path.exists():
            with urlopen(url, timeout=120) as r:
                path.write_bytes(r.read())
        if hashlib.sha256(path.read_bytes()).hexdigest() != sha:
            raise ValueError(f"Documento alterado, revisão necessária: {name}")
        evidence.append({"file": name, "url": url, "sha256": sha, "bytes": path.stat().st_size})
    return evidence

def pair(value):
    code, label = str(value).split(" - ", 1)
    return code, label

def cadastro(path):
    workbook = load_workbook(path, read_only=True, data_only=True)
    table = {}
    for r in workbook["ICs_Inciso_XIII"].iter_rows(min_row=2, values_only=True):
        if not r[0]:
            continue
        p = [pair(v) for v in r[:6]]
        key = tuple(v[0] for v in p) + (str(r[6]),)
        action = pair(r[7])
        if action[0] != key[-1]:
            raise ValueError("Código de ação divergente")
        value = (p[3], p[4], p[1], p[2], p[5], action)
        if key in table and table[key] != value:
            raise ValueError(f"Cadastro ambíguo: {key}")
        table[key] = value
    workbook.close()
    return table

def reais(s):
    return int(s.replace(".", ""))

def extract(text, name, lookup):
    actual, declared = Counter(), {}
    rows, pages = [], {}
    action = localizer = last = None
    for page_no, page in enumerate(text.split("\f"), 1):
        if "Quadro dos Créditos Orçamentários" not in page:
            continue
        agency = re.search(r"Órgão:\s*(\d{5})\s*-", page)[1]
        unit = re.search(r"Unidade:\s*(\d{5})\s*-", page)[1]
        if unit != last:
            action = localizer = None
            last = unit
        pages.setdefault(unit, []).append(page_no)
        for line in page.splitlines():
            line = line.strip()
            if (m := ACTION.match(line)) and not LOCALIZER.match(line):
                action, localizer = (m[1], m[2], m[4], m[5]), None
            if m := LOCALIZER.match(line):
                localizer = (m[1], m[2], m[3])
            if m := FINANCIAL.search(line):
                if not action or not localizer or action[:2] != localizer[:2]:
                    raise ValueError(f"Contexto não identificado: {name}, página {page_no}")
                key = ("10" if m[1] == "F" else "20", agency, unit, action[2], action[3], action[0], action[1])
                f, sub, a, u, p, ac = lookup[key]
                nature = m[2]
                economic = "3" if nature in "123" else "4" if nature in "456" else "9"
                value = reais(m[8])
                actual[unit] += value
                rows.append(((f, sub, (economic, LABELS["economic"][economic]), (nature, LABELS["nature"][nature]), a, u, p, ac), value))
            if m := re.fullmatch(r"Total\s+([\d.]+)", line):
                if unit in declared:
                    raise ValueError(f"Total duplicado: {unit}")
                declared[unit] = reais(m[1])
    if dict(actual) != declared or (len(rows), len(actual), sum(actual.values())) != EXPECTED[name]:
        raise ValueError(f"Quadro não reconciliado: {name}")
    return rows, [{"unit": u, "pages": pages[u], "proposed_brl": str(v)} for u, v in sorted(actual.items())]

def build(cache, output):
    evidence = verified_sources(cache)
    lookup = cadastro(cache / "cadastro.xlsx")
    dictionaries = [[] for _ in DIMENSIONS]
    indices = [{} for _ in DIMENSIONS]
    rows, volumes, units = [], [], set()
    total = 0
    for name in EXPECTED:
        # Re-extract from verified bytes, never trust cached plaintext.
        text = subprocess.check_output(["pdftotext", "-layout", str(cache / name), "-"], text=True)
        extracted, reconciliation = extract(text, name, lookup)
        volume_units = {r["unit"] for r in reconciliation}
        if units & volume_units:
            raise ValueError("Unidades repetidas entre volumes")
        units.update(volume_units)
        volumes.append({"file": name, "row_count": len(extracted), "units": reconciliation,
                        "proposed_brl": str(sum(v for _, v in extracted))})
        for dims, amount in extracted:
            encoded = []
            for i, key in enumerate(dims):
                if key not in indices[i]:
                    indices[i][key] = len(dictionaries[i])
                    dictionaries[i].append(key)
                encoded.append(indices[i][key])
            rows.append(encoded + [str(amount * 100)] + [None] * 6)
            total += amount
    if total != TOTAL or len(rows) != 10050 or len(units) != 420:
        raise ValueError("Total diferente do Art. 3º do PLOA")
    output.mkdir(parents=True, exist_ok=True)
    audit = {"year": 2027, "stage": "proposed", "scope": "OFSS", "proposed_brl": str(total),
             "row_count": len(rows), "unit_count": len(units), "source": BASE,
             "sources": evidence, "volumes": volumes,
             "method": "Valores detalhados dos Quadros dos Créditos Orçamentários; reconciliação integral de cada UO e do Art. 3º, sem Orçamento de Investimento das Estatais."}
    snapshot = {"identity": {"version": "ploa2027-mpo-original-ofss", "fiscal_year": 2027, "scope": "OFSS", "synthetic": False},
                "dimensions": list(DIMENSIONS), "stages": STAGES, "dictionaries": dictionaries, "labels": LABELS, "rows": rows}
    (output / "proposal2027.json.gz").write_bytes(gzip.compress(json.dumps(snapshot, ensure_ascii=False, separators=(",", ":")).encode(), mtime=0))
    (output / "proposal2027.audit.json").write_text(json.dumps(audit, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"PLOA 2027: {len(rows)} registros, {len(units)} UOs, R$ {total}; reconciliado.")

if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cache", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    build(args.cache, args.output)
