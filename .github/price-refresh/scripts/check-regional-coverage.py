"""Report expired or missing storefronts after the regular collection windows."""
import json
from pathlib import Path
import sys
import time

root = Path(__file__).resolve().parents[1]
wanted = json.loads((root / "server/retail-cities.json").read_text())
source = Path(sys.argv[1]).read_text().removeprefix("const cityRetailData = ").strip().removesuffix(";")
payload = json.loads(source)
now = time.time() * 1000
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
