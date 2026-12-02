"""Report expired or missing storefronts after the regular collection windows."""
import gzip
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
if missing:
    sys.exit("No verified current storefront: " + ", ".join(missing))
