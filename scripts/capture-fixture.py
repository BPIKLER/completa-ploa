"""Synthetic catalog for screenshots. Values are invented, never released or fetched."""
from decimal import Decimal
from hashlib import sha256
from pathlib import Path
import sys
import pyarrow as pa
import pyarrow.parquet as pq
from ploa.public_api_smoke import prepare
from ploa.adapters.analytics.catalog import Catalog, stage_siop
from ploa.adapters.analytics.publications import PublicationRegistry
from ploa.adapters.sources.siop import CODES, STAGE_COLUMNS

root=Path(sys.argv[1])
prepare(root)
# Official names/codes with explicitly fictional amounts for visual demonstration.
functions=[("08","Assistência Social",42),("09","Previdência Social",145),("10","Saúde",120),("12","Educação",95),("06","Segurança Pública",58),("15","Urbanismo",21),("18","Gestão Ambiental",14),("28","Encargos Especiais",70)]
year=2026
n=len(functions)
table={"exercicio":pa.array([year]*n,type=pa.int16()),"funcao_descricao":pa.array([f[1] for f in functions])}
for key in CODES:
    table[key]=pa.array([f[0] for f in functions] if key=="funcao_codigo" else [f"TESTE-{i:02}" for i in range(n)] if key=="subtitulo_codigo" else ["01"]*n)
multipliers=[Decimal("0.98"),Decimal("1"),Decimal("1"),Decimal("1.05"),Decimal("0.91"),Decimal("0.83"),Decimal("0.76")]
for column,mult in zip(STAGE_COLUMNS.values(),multipliers):
    table[column]=pa.array([(Decimal(f[2])*Decimal("1000000000")*mult).quantize(Decimal(".01")) for f in functions],type=pa.decimal128(18,2))
buf=pa.BufferOutputStream()
pq.write_table(pa.table(table),buf,compression="zstd")
raw=buf.getvalue().to_pybytes()
digest=sha256(raw).hexdigest()
cat=Catalog(root)
version=stage_siop(cat,year,fetch=lambda url,_limit:f"{digest}  loa{year}.parquet\n".encode() if url.endswith(".sha256") else raw)
registry=PublicationRegistry(cat)
registry.approve(version,reviewer="PREVIEW SINTÉTICA",review_reference="fixture:visual",reason="Demonstração de filtros; valores fictícios",allow_synthetic=True)
registry.activate(version,allow_synthetic=True)
