"""Offer checks shared by collectors of the public grocery catalog."""
import json
from urllib.parse import quote

ORIGIN = "https://eda.yandex.ru"


def norm(value):
    return " ".join(str(value).casefold().replace("ё", "е").split())


def write_json(path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    temp = path.with_suffix(".tmp")
    temp.write_text(json.dumps(value, ensure_ascii=False, separators=(",", ":"), allow_nan=False))
    temp.replace(path)


def verified_offer(item, rule, brand, branch):
    if (item.get("uid") != rule["uid"] or item.get("slug") != rule["slug"]
            or norm(item.get("weight")) != norm(rule["expectedWeight"])
            or not item.get("available") or not (item.get("inStock") or 0) > 0):
        return None
    data = item.get("weight_data") or {}
    unit = rule["unit"]
    if unit == "pack":
        if data.get("quantim_value_g") or not rule.get("grams", 0) > 0:
            return None
        price = item.get("decimalPrice")
        size = {"packGrams": rule["grams"]}
    elif unit == "kg":
        step = data.get("quantim_value_g")
        if not isinstance(step, int) or step <= 0:
            return None
        price = data.get("price_per_kg")
        size = {"minGrams": step, "stepGrams": step, "edibleFraction": rule.get("edibleFraction", 1)}
    else:
        return None
    try:
        price = float(price)
    except (TypeError, ValueError):
        return None
    if not 0 < price < float("inf"):
        return None
    url = f"{ORIGIN}/retail/{brand}/product/{quote(rule['slug'])}/{quote(rule['uid'])}?placeSlug={quote(branch)}"
    return dict(title=item["name"], url=url, unit=unit, packLabel=rule["packLabel"], unitPrice=price, **size)
