"""Hipóteses dimensionais de tráfego, independentes do benchmark."""
from fractions import Fraction
from math import ceil

VISIT_SCENARIOS=(100_000,500_000,1_000_000)
DAYS=30
REQUESTS_PER_VISIT=5
PEAK_FACTOR=20
EDGE_HIT=Fraction(4,5)


def monthly_scenario(visits, *, days=DAYS, requests_per_visit=REQUESTS_PER_VISIT,
                     peak_factor=PEAK_FACTOR, edge_hit=Fraction(0)):
    if any(type(x) is not int or x<=0 for x in (visits,days,requests_per_visit,peak_factor)):
        raise ValueError("Hipóteses de tráfego inválidas")
    edge_hit=Fraction(edge_hit)
    if not 0<=edge_hit<=1:
        raise ValueError("Fração de cache inválida")
    monthly=visits*requests_per_visit
    average=Fraction(monthly,days*86400)
    peak=average*peak_factor
    origin=peak*(1-edge_hit)
    return {"visits_per_month":visits,"days":days,"requests_per_visit":requests_per_visit,
            "peak_factor":peak_factor,"edge_hit_fraction":float(edge_hit),"monthly_api_requests":monthly,
            "average_api_rps":round(float(average),6),"peak_api_rps":round(float(peak),6),
            "peak_origin_rps":round(float(origin),6),"origin_target_rps":ceil(origin)}


def scenarios():
    return [monthly_scenario(n) for n in VISIT_SCENARIOS]
