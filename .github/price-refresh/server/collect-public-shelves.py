"""Read the public Moscow Yandex grocery pages used by the meal planner."""
import argparse
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
import json
from pathlib import Path
import re
import time
from urllib.request import urlopen


def read_category(config, category, url, wanted):
    with urlopen(url, timeout=30) as response:
        if response.geturl() != url:
            raise ValueError("витрина сменила адрес")
        html = response.read(14_000_001)
    if len(html) > 14_000_000:
        raise ValueError("страница превышает лимит")
    html = html.decode()
    marker = re.search(r'window\.serverData\s*=\s*', html)
    if not marker:
        raise ValueError("страница не содержит каталога")
    queries = json.JSONDecoder().raw_decode(html[marker.end():])[0]["queryClientCache"]["queries"]
    place = next(q["state"]["data"] for q in queries if q["queryKey"][:2] == ["catalog", "shopBySlug"])
    identity = place["brandSlug"], place["address"]["city"], place["regionSlug"], place["currency"]["code"]
    if identity != (config["brand"], "Москва", "moscow", "RUB"):
        raise ValueError("город, сеть или валюта не совпадают")
    state = next(q["state"] for q in queries if q["queryKey"][:2] == ["menu", "goods"]
                 and q["queryKey"][2].get("slug") == place["slug"]
                 and str(q["queryKey"][2].get("category_uid")) == category)
    categories = state["data"]["categories"]
    if not categories:
        raise ValueError("раздел не подтвержден")
    fields = ("uid", "slug", "name", "weight", "weight_data", "available", "inStock", "decimalPrice")
    items = [{k: item[k] for k in fields if k in item} for part in categories
             for item in part.get("items", []) if item.get("uid") in wanted]
    return dict(id=category, at=state["dataUpdatedAt"], branch=place["slug"], address=place["address"]["short"],
                city="Москва", currency="RUB", brand=config["brand"], items=items)


def collect(config):
    wanted = {r["uid"] for choices in config["goods"].values() for r in choices}
    def fetch(entry):
        category, url = entry
        for attempt in range(2):
            try:
                return read_category(config, category, url, wanted)
            except (OSError, ValueError, KeyError, StopIteration, TypeError) as error:
                if attempt:
                    print(config["name"], category, type(error).__name__, flush=True)
                else:
                    time.sleep(1)
        return None

    groups = defaultdict(list)
    with ThreadPoolExecutor(max_workers=2) as pool:
        for row in pool.map(fetch, config["categories"].items()):
            if row is not None:
                groups[(row["branch"], row["address"])].append(row)
    if not groups:
        return None
    # Different categories on the same public brand page may resolve to different outlets.
    rows = max(groups.values(), key=lambda group: (len(group), sum(len(r["items"]) for r in group)))
    if len(rows)*2 < len(config["categories"]) or not any(r["items"] for r in rows):
        return None
    return rows


def main():
    directory = Path(__file__).resolve().parent
    parser = argparse.ArgumentParser()
    parser.add_argument("--rules", type=Path, default=directory/"moscow-rules.json")
    parser.add_argument("--output", type=Path, default=directory.parent/"reminder-state"/"public-shelves.json")
    args = parser.parse_args()
    rules = json.loads(args.rules.read_text())
    path = args.output
    history = json.loads(path.read_text()) if path.exists() else {}
    successes = 0
    for store, config in rules.items():
        rows = collect(config)
        if rows:
            history[store] = rows
            successes += 1
            print(store, rows[0]["address"], f"{len(rows)}/{len(config['categories'])}", flush=True)
        else:
            print(store, "сохранён предыдущий снимок", flush=True)
    if not successes:
        raise SystemExit("Нет проверенных магазинов")
    temp = path.with_suffix(".tmp")
    temp.write_text(json.dumps(history, ensure_ascii=False, separators=(",", ":")))
    temp.chmod(0o600)
    temp.replace(path)


if __name__ == "__main__":
    main()
