"""Exploração SIOP: filtros parametrizados, dimensões permitidas, resultados limitados.

As dimensões podem ser combinadas porque pertencem ao MESMO grão oficial.
A descrição é do exercício e a ausência de descrição não cria uma categoria fictícia.
"""
from ploa.domain.classifications import DIMENSIONS, valid_code, label
from ploa.adapters.sources.contracts import STAGE_COLUMNS
from ploa.adapters.analytics.catalog import CatalogError


def explore(engine, version_id, *, filters=None, group_by="function", stage="paid", limit=50, offset=0):
    filters = dict(filters or {})
    if (group_by not in DIMENSIONS or stage not in STAGE_COLUMNS or
        any(k not in DIMENSIONS or not valid_code(v) for k,v in filters.items()) or
        type(limit) is not int or not 1 <= limit <= 100 or type(offset) is not int or not 0 <= offset <= 100000):
        raise ValueError("Classificação, medida ou paginação inválida")
    def query(con, version):
        path = str(version.path)
        names = {x[0] for x in con.execute("DESCRIBE SELECT * FROM read_parquet(?)",[path]).fetchall()}
        available = [key for key, col in DIMENSIONS.items() if col+"_codigo" in names]
        if group_by not in available or any(key not in available for key in filters):
            raise ValueError("Classificação ausente nesta versão")
        def where(exclude=None):
            items = [(DIMENSIONS[key]+"_codigo", val) for key,val in sorted(filters.items()) if key != exclude]
            return " AND ".join(f"{col} = ?" for col,_ in items) or "TRUE", [v for _,v in items]
        def desc(col):
            # Quando um código tem descrições diferentes, não arbitrar uma delas.
            d=col+"_descricao"
            return f"CASE WHEN count(DISTINCT {d}) = 1 THEN max({d}) ELSE NULL END" if d in names else "NULL"
        def amounts(row):
            return {key: format(value,"f") if value is not None else None for key,value in zip(STAGE_COLUMNS,row)}
        sums=", ".join(f"CASE WHEN count({col})=count(*) THEN sum({col}) ELSE NULL END AS {key}"
                       for key,col in STAGE_COLUMNS.items())
        clause,args=where()
        code=DIMENSIONS[group_by]+"_codigo"
        total=con.execute(f"SELECT count(*), {sums} FROM read_parquet(?) WHERE {clause}",[path,*args]).fetchone()
        aggregated=amounts(total[1:])
        if not filters and (total[0]!=version.manifest["row_count"] or aggregated!=version.manifest["amounts_brl"]):
            raise CatalogError("Agregação de classificações não concilia com origem")
        count=con.execute(f"SELECT count(DISTINCT {code}) FROM read_parquet(?) WHERE {clause}",[path,*args]).fetchone()[0]
        rows=con.execute(f"""SELECT {code}, {desc(DIMENSIONS[group_by])}, count(*), {sums}
                             FROM read_parquet(?) WHERE {clause} GROUP BY {code}
                             ORDER BY {stage} DESC NULLS LAST, {code} LIMIT ? OFFSET ?""",
                         [path,*args,limit,offset]).fetchall()
        facets={}
        for dimension in available:
            col=DIMENSIONS[dimension]; cond,params=where(dimension)
            # Primeiros 100 códigos, mais o valor selecionado (inclusive se fora dos 100).
            options=con.execute(f"""SELECT {col}_codigo, {desc(col)} FROM read_parquet(?) WHERE {cond}
                        GROUP BY {col}_codigo ORDER BY {col}_codigo LIMIT 101""", [path,*params]).fetchall()
            truncated=len(options)>100
            options=options[:100]
            selected=filters.get(dimension)
            if selected is not None and not any(row[0]==selected for row in options):
                extra=con.execute(f"""SELECT {col}_codigo, {desc(col)} FROM read_parquet(?) WHERE {cond}
                            AND {col}_codigo=? GROUP BY {col}_codigo""",[path,*params,selected]).fetchall()
                options.extend(extra)
            facets[dimension]={"truncated":truncated, "options":[{"code":c,"label":label(dimension,c,d)} for c,d in options]}
        return {"status":"candidate","version":version_id,"publication":version.manifest["publication"],
                "scope":"OFSS","row_count":total[0],"amounts_brl":aggregated,"group_by":group_by,"stage":stage,
                "filters":filters,"group_count":count,"limit":limit,"offset":offset,"facets":facets,
                "groups":[{"code":r[0],"label":label(group_by,r[0],r[1]),"row_count":r[2],"amounts_brl":amounts(r[3:])} for r in rows]}
    return engine._cached(version_id,"SIOP","explore-v1",(tuple(sorted(filters.items())),group_by,stage,limit,offset),query)


def search_options(engine, version_id, *, dimension, term, filters=None):
    filters=dict(filters or {})
    term=term.strip() if isinstance(term,str) else ""
    if (dimension not in DIMENSIONS or not 2<=len(term)<=80 or any(ord(ch)<32 for ch in term)
        or any(k not in DIMENSIONS or not valid_code(v) for k,v in filters.items())):
        raise ValueError("Busca de classificação inválida")
    def query(con, version):
        path=str(version.path)
        names={x[0] for x in con.execute("DESCRIBE SELECT * FROM read_parquet(?)",[path]).fetchall()}
        col=DIMENSIONS[dimension]
        code=col+"_codigo";description=col+"_descricao"
        if code not in names or any(DIMENSIONS[k]+"_codigo" not in names for k in filters):
            raise ValueError("Classificação indisponível")
        conditions=[(DIMENSIONS[k]+"_codigo",v) for k,v in sorted(filters.items()) if k!=dimension]
        clause=" AND ".join(c+"=?" for c,_ in conditions) or "TRUE"
        # contains, not LIKE; wildcard characters have no special meaning.
        match=f"contains(lower(strip_accents({code})),lower(strip_accents(?)))"
        args=[path,*[v for _,v in conditions],term]
        if description in names:
            match+=f" OR contains(lower(strip_accents({description})),lower(strip_accents(?)))"
            args.append(term)
            desc=f"CASE WHEN count(DISTINCT {description})=1 THEN max({description}) ELSE NULL END"
        else:desc="NULL"
        # All descriptions must be considered when aggregating one code.
        rows=con.execute(f"""SELECT {code},{desc} FROM read_parquet(?) WHERE {clause}
            GROUP BY {code} HAVING bool_or({match}) ORDER BY {code} LIMIT 101""",args).fetchall()
        return {"dimension":dimension,"version":version_id,"truncated":len(rows)>100,
                "options":[{"code":c,"label":label(dimension,c,d)} for c,d in rows[:100]]}
    return engine._cached(version_id,"SIOP","facet-search-v1",(dimension,term,tuple(sorted(filters.items()))),query)
