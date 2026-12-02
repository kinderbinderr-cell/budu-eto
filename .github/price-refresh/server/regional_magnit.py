"""Read available SKUs from public Magnit product pages at the selected store."""
import gzip
import json
import re
from decimal import Decimal
from email.utils import parsedate_to_datetime
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.parse import urlsplit
from urllib.request import Request, urlopen

RULES = json.loads(Path(__file__).with_name("regional-magnit.json").read_text())
NUXT = re.compile(r'<script[^>]+(?:id="__NUXT_DATA__"|data-nuxt-data)[^>]*>(.*?)</script>', re.S)
SCHEMA = re.compile(r'<script[^>]+type="application/ld\+json"[^>]*>(.*?)</script>', re.S)


def read_offer(city, shop, key, rule):
    code = shop["code"]
    url = f'https://magnit.ru{rule["path"]}?shopCode={code}&shopType=1'
    # Public store preferences set by Magnit's own shop picker. A URL alone
    # can change the page title while its product still belongs to another shop.
    req = Request(url, headers={"Cookie": f"shopCode=%22{code}%22; x_shop_type=MM", "Accept-Encoding": "gzip"})
    with urlopen(req, timeout=16) as response:
        if urlsplit(response.url).hostname != "magnit.ru":
            return
        stamp = int(parsedate_to_datetime(response.headers["Date"]).timestamp()*1000)
        raw = response.read(4000001)
    if len(raw) > 4000000:
        return
    html = (gzip.decompress(raw) if raw.startswith(b'\x1f\x8b') else raw).decode()
    script = NUXT.search(html)
    if not script:
        raise ValueError("Missing public product details")
    data = json.loads(script[1])
    def resolve(node, key):
        i = node.get(key, -1)
        return data[i] if isinstance(i, int) and i >= 0 else None
    sku = rule["path"].split("/")[-1].split("-")[0]
    product = next((v for v in data if isinstance(v,dict) and {"storeCode","weighted","isMissing"} <= v.keys()
                    and resolve(v,"storeCode") == code and resolve(v,"id") == sku), None)
    if not product or resolve(product,"isMissing") or (resolve(product,"quantity") or 0) <= 0:
        return
    outlet = next((v for v in data if isinstance(v,dict) and resolve(v,"cityFiasId")==shop["fias"]
                   and resolve(resolve(v,"externalId") or {},"storeCode")==code and resolve(v,"isActive")),None)
    if not outlet:
        return
    address = resolve(outlet,"address")
    if "г "+city["name"]+"," not in address:
        return
    coords = resolve(outlet,"coordinates")
    point = [resolve(coords,"latitude"),resolve(coords,"longitude")]
    schema = next((obj for match in SCHEMA.finditer(html) if (obj:=json.loads(match[1])).get("@type")=="Product"
                   and str(obj.get("sku")) == sku), {})
    supplied = schema.get("offers") or {}
    cents = resolve(product,"price")
    if (supplied.get("availability") != "https://schema.org/InStock" or supplied.get("priceCurrency") != "RUB"
            or not isinstance(cents,int) or cents <= 0 or Decimal(str(supplied.get("price",0))) * 100 != cents):
        return
    weighted = resolve(product,"weighted")
    title = resolve(product,"name")
    if resolve(weighted,"isWeighted") != (rule["unit"]=="kg"):
        return
    if rule["unit"]=="kg":
        step = resolve(weighted,"step")
        cents = resolve(weighted,"unitPrice")
        if (resolve(weighted,"unitLabel")!="1кг" or resolve(weighted,"minStep")!=1 or
                not isinstance(step,int) or step<=0 or not isinstance(cents,int) or cents <= 0):
            return
        size = dict(minGrams=step,stepGrams=step,edibleFraction=1)
    else:
        grams = rule["grams"]
        if key == "oil":
            if not re.search(r'500\s*мл',title,re.I): return
        elif key == "egg":
            if not re.search(r'10\s*шт',title,re.I): return
        elif Decimal(str(schema.get("weight") or 0))*1000 != grams:
            return
        size = dict(packGrams=grams)
    offer = dict(title=title,url=url,unit=rule["unit"],packLabel=rule["packLabel"],unitPrice=cents/100,**size)
    return (stamp,point,address,offer)


def collect(city_id, city, now):
    from datetime import datetime, timezone
    shop = RULES["shops"][city_id]
    products, stamps = {}, []
    for key, rule in RULES["goods"].items():
        try:
            row = read_offer(city,shop,key,rule)
        except HTTPError as exc:
            if exc.code in (401,403,429): raise
            continue
        except (URLError,TimeoutError,KeyError,ValueError):
            continue
        if row and -300000 <= now-row[0] < 86400000:
            stamp,point,address,offer = row
            products[key] = offer
            stamps.append(stamp)
    if not stamps:
        raise ValueError("No current in-stock Magnit products at the confirmed shop")
    stamp = min(stamps)
    return dict(city=city["name"],name="Магнит",source="Магнит",branch=shop["code"],
                address=address,location=point,checkedAt=stamp,
                checkedOn=datetime.fromtimestamp(stamp/1000,timezone.utc).date().isoformat(),products=products)
