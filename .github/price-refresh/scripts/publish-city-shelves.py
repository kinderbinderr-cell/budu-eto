"""Publish only verified, recent city/chain prices, sharing SKU descriptions across cities."""
import argparse
import gzip
import json
import math
from pathlib import Path
from datetime import datetime, timezone
import time
from urllib.parse import urlsplit, parse_qs

PREFIX = "const cityRetailData = "
ROOT = Path(__file__).resolve().parents[1] / "server"


def read_feed(path, now):
    with gzip.open(path, "rt", encoding="utf-8") as stream:
        raw = stream.read(20_000_001)
    if len(raw) > 20_000_000: raise ValueError("Regional feed exceeds size limit")
    feed = json.loads(raw)
    if feed.get("schema") != 1 or not -300000 <= now-feed["finishedAt"] < 86400000:
        raise ValueError("Missing or expired server run")
    if not 0 <= feed["finishedAt"]-feed["startedAt"] < 86400000:
        raise ValueError("Invalid server run interval")
    return feed["shelves"]


def inputs(path, now):
    if path.is_dir():
        for file in sorted(path.glob("*/*.json")):
            yield file.parent.name, file.stem, json.loads(file.read_text())
    else:
        for city, shelves in read_feed(path, now).items():
            for store, shelf in shelves.items():
                yield city,store,shelf


def publish(folder, target, now):
    cities = json.loads((ROOT / "retail-cities.json").read_text())
    rules = json.loads((ROOT / "moscow-rules.json").read_text())
    rules.update(json.loads((ROOT / "regional-retail-rules.json").read_text()))
    native_rules = json.loads((ROOT / "regional-magnit.json").read_text())
    old = json.loads(target.read_text().removeprefix(PREFIX).strip().removesuffix(";")) if target.exists() else {}
    skus = old.get("skus", [])
    lookup = {tuple(sku): i for i, sku in enumerate(skus)}
    catalogs = old.get("cities", {})
    accepted = 0
    for city,store,shelf in inputs(folder, now):
        config = rules[store]
        branch = shelf["branch"]
        native = shelf.get("source") == "Магнит"
        if native:
            outlet = native_rules["shops"].get(city, {})
            if store != "eda_magnit" or outlet.get("code") != branch:
                raise ValueError(f"{city}/{store}: unrecognized Magnit branch")
        elif shelf.get("source") != "Яндекс Еда":
            raise ValueError("Unknown retail provider")
        stamp = shelf["checkedAt"]
        lat,lon = shelf["location"]
        y,x = cities[city]["center"]
        km = 111.2 * math.hypot(lat-y,(lon-x)*math.cos(math.radians(y)))
        if shelf["city"] != cities[city]["name"] or not shelf["address"] or km>60 or not branch:
            raise ValueError(f"{city}/{store}: wrong outlet")
        if not -300000 <= now-stamp < 86400000:
            continue
        if shelf["checkedOn"] != datetime.fromtimestamp(stamp/1000,timezone.utc).date().isoformat():
            raise ValueError("Observation date mismatch")
        if stamp < catalogs.get(city, {}).get(store, {}).get("checkedAt", 0):
            continue
        products = {}
        for key,o in shelf["products"].items():
            url = urlsplit(o["url"])
            parts = url.path.split("/")
            if native:
                rule = native_rules["goods"].get(key, {})
                valid = (url.scheme == "https" and url.netloc == "magnit.ru" and url.path == rule.get("path")
                         and parse_qs(url.query) == {"shopCode":[branch],"shopType":["1"]}
                         and rule.get("unit") == o["unit"]
                         and (o["unit"] != "pack" or o["packGrams"] == rule["grams"]))
                slug, uid = parts[-1], parts[-1].split("-")[0]
            else:
                valid = (url.scheme == "https" and url.netloc == "eda.yandex.ru" and len(parts)==6
                         and parts[1:4] == ["retail",config["brand"],"product"]
                         and parse_qs(url.query).get("placeSlug")==[branch]
                         and any(r["uid"]==parts[5] and r["slug"]==parts[4] and r["unit"]==o["unit"]
                                 and (o["unit"]!="pack" or o["packGrams"]==r["grams"])
                                 for r in config["goods"].get(key, [])))
                if valid: slug, uid = parts[4:6]
            if not valid:
                raise ValueError(f"{city}/{store}/{key}: unknown SKU or pack")
            price = o["unitPrice"]
            size = o["packGrams"] if o["unit"]=="pack" else o["stepGrams"]
            if not (math.isfinite(price) and price>0 and size>0):
                raise ValueError(f"{city}/{store}/{key}: invalid price or size")
            sku = (slug,uid,o["title"],o["unit"],o["packLabel"],size,o.get("edibleFraction",1))
            idx = lookup.get(sku)
            if idx is None:
                idx = len(skus)
                lookup[sku] = idx
                skus.append(list(sku))
            products[key] = [idx,price]
        if products:
            catalogs.setdefault(city, {})[store] = dict(city=shelf["city"], name=config["name"], brand=config["brand"],
                branch=branch,location=[lat,lon],source=shelf["source"],address=shelf["address"],checkedAt=stamp,checkedOn=shelf["checkedOn"],products=products)
            accepted += 1
    if not accepted:
        raise ValueError("No current city shelves verified")
    target.parent.mkdir(parents=True,exist_ok=True)
    temp=target.with_suffix(".tmp")
    temp.write_text(PREFIX+json.dumps({"skus":skus,"cities":catalogs},ensure_ascii=False,separators=(",",":"),allow_nan=False)+";\n")
    temp.replace(target)
    print("Verified",accepted,"shelves in this collection")


if __name__=="__main__":
    parser=argparse.ArgumentParser()
    parser.add_argument("folder",type=Path)
    parser.add_argument("target",type=Path)
    args=parser.parse_args()
    publish(args.folder,args.target,time.time()*1000)
