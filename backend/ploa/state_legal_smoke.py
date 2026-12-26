"""Official PR 2026 pilot; temporary catalogue only, no publication or deployment."""
import json
from pathlib import Path
import tempfile

from ploa.adapters.analytics.catalog import Catalog, compare_state_legal, stage_rreo, stage_state_legal
from ploa.adapters.analytics.publications import PublicationRegistry

EXPECTED = {
    "fiscal": {"revenue":"70670361110.00","expense":"61460832081.00"},
    "rpps": {"revenue":"8206543280.00","expense":"17416072309.00"},
    "investment": {"revenue":"2689028924.00","expense":"2689028924.00"},
    "fiscal_rpps": {"revenue":"78876904390.00","expense":"78876904390.00"},
    "consolidated": {"revenue":"81565933314.00","expense":"81565933314.00"},
}


def audit(catalog, proposal, law, rreo):
    result=compare_state_legal(catalog,proposal,law,rreo=rreo)
    c=result["comparison"]
    if result["synthetic"] or c["uf"]!="PR" or c["year"]!=2026:
        raise ValueError("Captura real do PR 2026 obrigatória")
    if c["proposed_brl"]!=EXPECTED or c["approved_brl"]!=EXPECTED:
        raise ValueError("Totais divergiram da revisão documental; revisar origem antes de atualizar baseline")
    if c["execution"]["comparability"]!="not_harmonized" or not result["documents"]["RREO"]["captures"]:
        raise ValueError("Recorte de execução ou evidência inválida")
    if PublicationRegistry(catalog).status()["active_publications"] or len(catalog.versions())!=3:
        raise ValueError("O teste deve conter somente três candidatos")
    return {"candidate_only":True,"catalog_bytes":catalog.usage_bytes(),"candidate_count":3,
            "raw_retention":"temporary catalog, originals not included in git",
            "result":result}


def main():
    with tempfile.TemporaryDirectory(prefix="ploa-official-legal-") as tmp:
        catalog=Catalog(Path(tmp),max_bytes=128*1024*1024)
        proposal=stage_state_legal(catalog,stage="PLOA")
        law=stage_state_legal(catalog,stage="LOA")
        rreo=stage_rreo(catalog,2026,"PR",5)
        print("LEGAL_AUDIT "+json.dumps(audit(catalog,proposal,law,rreo),ensure_ascii=False,sort_keys=True))


if __name__=="__main__":
    main()
