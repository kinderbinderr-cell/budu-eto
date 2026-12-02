"""Report expired or missing storefronts after the regular collection windows."""
from collections import Counter
import gzip
import os
import json
from pathlib import Path
import sys
import time

root = Path(__file__).resolve().parents[1]
wanted = json.loads((root / "server/retail-cities.json").read_text())
source = Path(sys.argv[1]).read_text().removeprefix("const cityRetailData = ").strip().removesuffix(";")
payload = json.loads(source)
now = time.time() * 1000
if len(sys.argv)>2:
    with gzip.open(sys.argv[2], "rt") as stream:
        report = json.load(stream)
    collected = report["shelves"]
    updated = report.get("updated", {})
    print("New observations in this server run:",sum(map(len,updated.values())),"stores in",len(updated),"cities")
    if path := os.environ.get("GITHUB_STEP_SUMMARY"):
        expected = Counter(store for shelves in payload["cities"].values() for store in shelves)
        recent = Counter(store for shelves in collected.values() for store,shelf in shelves.items()
                         if -300000 <= now-shelf["checkedAt"] < 86400000)
        with open(path,"a") as summary:
            print("### Свежие витрины по сетям\n",file=summary)
            print("| Сеть | Подтверждено сервером за сутки | Подключено |",file=summary)
            print("| --- | ---: | ---: |",file=summary)
            names = {store:s["name"] for shelves in payload["cities"].values() for store,s in shelves.items()}
            for store in sorted(expected,key=names.get):
                print(f"| {names[store]} | {recent[store]} | {expected[store]} |",file=summary)
            gaps = {}
            for city, shelves in sorted(payload["cities"].items()):
                for key, shop in shelves.items():
                    latest = collected.get(city, {}).get(key, {})
                    if not -300000 <= now - latest.get("checkedAt", 0) < 86400000:
                        gaps.setdefault(shop["name"], []).append(wanted[city]["name"])
            if gaps:
                print("\n### Магазины, для которых за сутки нет новых серверных цен\n", file=summary)
                for chain, cities in sorted(gaps.items()):
                    print(f"- **{chain}** — {', '.join(cities)}", file=summary)
    absent = [v["name"] for key,v in wanted.items() if not any(
        shelf["city"]==v["name"] and shelf["products"] and -300000 <= now-shelf["checkedAt"] < 86400000
        for shelf in collected.get(key,{}).values())]
    if absent:sys.exit("No current server observation: " + ", ".join(absent))
    if report.get("mode")=="full":
        missed = [v["name"] for key,v in wanted.items() if not updated.get(key)]
        if missed:sys.exit("No new store in full collection: " + ", ".join(missed))
missing = []
for key, city in wanted.items():
    shelves = payload["cities"].get(key, {})
    fresh = [s for s in shelves.values() if s["city"] == city["name"] and s["products"]
             and -300000 <= now - s["checkedAt"] < 86400000]
    print(f'{city["name"]}: {len(fresh)}')
    if not fresh:
        missing.append(city["name"])
expired_pairs = [f'{s["name"]} / {wanted[city]["name"]}' for city, shelves in payload["cities"].items()
                 for s in shelves.values() if not (s["products"] and -300000 <= now-s["checkedAt"] < 86400000)]
if expired_pairs:
    sys.exit("Published store prices missing or older than 24 h: " + ", ".join(expired_pairs))
if missing:
    sys.exit("No verified current storefront: " + ", ".join(missing))
