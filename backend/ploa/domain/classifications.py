"""Dimensões independentes da programação. Códigos permanecem texto."""
import re

DIMENSIONS = {
    "function": "funcao",
    "subfunction": "subfuncao",
    "economic": "categoria_economica",
    "nature": "grupo_natureza_despesa",
    "agency": "orgao",
    "unit": "unidade_orcamentaria",
    "program": "programa",
    "action": "acao",
}
CODE = re.compile(r"[A-Za-z0-9@._-]{1,32}", re.ASCII)
# Rótulos oficiais dos grupos, quando a partição antiga não inclui descrições.
LABELS = {
    "economic": {"3": "Despesas correntes", "4": "Despesas de capital", "9": "Reserva de contingência"},
    "nature": {"1": "Pessoal e encargos sociais", "2": "Juros e encargos da dívida",
               "3": "Outras despesas correntes", "4": "Investimentos",
               "5": "Inversões financeiras", "6": "Amortização da dívida", "9": "Reserva de contingência"},
}

def valid_code(value):
    return isinstance(value, str) and CODE.fullmatch(value) is not None

def label(dimension, code, description):
    return description or LABELS.get(dimension, {}).get(code, "")
