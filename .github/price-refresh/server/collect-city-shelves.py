"""Read the regional shops and category pages linked by the public Yandex Eats website."""
import argparse
import asyncio
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
import json
import math
from pathlib import Path
import re
import time
from urllib.parse import quote, urlsplit
from urllib.request import urlopen

from playwright.async_api import async_playwright, Error as BrowserError

import regional_magnit

ROOT = Path(__file__).resolve().parent
ORIGIN = "https://eda.yandex.ru"
DAY = 86400
FAILURES = (BrowserError, asyncio.TimeoutError, ValueError, KeyError, TypeError, OSError)


def norm(value):
    return " ".join(str(value).casefold().replace("ё", "е").split())


def write_json(path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    temp = path.with_suffix(".tmp")
    temp.write_text(json.dumps(value, ensure_ascii=False, separators=(",", ":"), allow_nan=False))
    temp.replace(path)


def observation_time(response):
    at = parsedate_to_datetime(response.headers["date"]).timestamp()
    if not -300 <= time.time() - at < DAY:
        raise ValueError("outdated shop observation")
    return int(at * 1000)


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


def menu_response(response, branch, category):
    if not response.ok or urlsplit(response.url).path != "/api/v2/menu/goods":
        return False
    body = response.request.post_data_json or {}
    return body.get("slug") == branch and str(body.get("category_uid")) == category


async def shop(page, city, rule, branch, limit=0):
    brand = rule["brand"]
    center_lat, center_lon = city["center"]
    # The public share link selects a delivery point. The site may offer a different
    # currently serving branch of this chain at that point.
    url = f"{ORIGIN}/retail/{brand}?lat={center_lat}&lon={center_lon}&placeSlug={quote(branch)}"
    async with page.expect_response(lambda r: r.ok and urlsplit(r.url).path == "/eats/v1/retail-catalog/v1/shop",
                                    timeout=14000) as opened:
        await page.goto(url, wait_until="domcontentloaded", timeout=25000)
    place = (await (await opened.value).json())["found_shop"]["shop"]
    address = place["address"]
    lat, lon = address["location"]["lat"], address["location"]["lon"]
    branch = place["slug"]
    # Independent city centres (GeoNames) also disambiguate towns with the same Russian name.
    distance_km = 111.2 * math.hypot(lat-center_lat, (lon-center_lon)*math.cos(math.radians(center_lat)))
    if (distance_km > 60 or norm(address["city"]) != norm(city["name"]) or not branch or
            place["brand"]["slug"] != brand or place["currency"]["code"] != "RUB" or not address["short"]):
        raise ValueError("different outlet: " + address.get("city", "?"))
    await page.locator(f'a[href^="/retail/{brand}/cat/"]').first.wait_for(state="attached", timeout=8000)
    links = await page.locator(f'a[href^="/retail/{brand}/cat/"]').evaluate_all("(xs)=>xs.map(a=>a.getAttribute('href'))")
    categories = {url.rsplit("/", 1)[-1]:url for url in links}
    choices = {k:[(n, r) for n,r in enumerate(rows)] for k,rows in rule["goods"].items()}
    wanted = {r["uid"] for rows in rule["goods"].values() for r in rows}
    by_category = {}
    for key, rows in choices.items():
        for rank, r in rows:
            by_category.setdefault(str(r["categoryId"]), []).append((key, rank, r))
    # Visit categories with the most different recipe ingredients first.
    ordered = sorted(set(categories) & by_category.keys(),
                     key=lambda c: -len({k for k, _, _ in by_category[c]}))
    if limit:
        ordered = ordered[:limit]
    products, ranks, times = {}, {}, []
    for category in ordered:
        try:
            async with page.expect_response(lambda r: menu_response(r, branch, category), timeout=6000) as loaded:
                await page.locator(f'a[href="{categories[category]}"]').first.evaluate("(a)=>a.click()", timeout=3000)
            response = await loaded.value
            at = observation_time(response)
            rows = (await response.json())["payload"]["categories"]
            if not any(str(c.get("uid")) == category for c in rows):
                continue
            items = {i["uid"]:i for c in rows for i in c.get("items", []) if i.get("uid") in wanted}
            for key, rank, r in by_category[category]:
                if rank >= ranks.get(key, 99999) or r["uid"] not in items:
                    continue
                offer = verified_offer(items[r["uid"]], r, brand, branch)
                if offer:
                    ranks[key], products[key] = rank, offer
            times.append(at)
        except FAILURES:
            continue
    if not products:
        raise ValueError(f"no matching products in {len(times)}/{len(ordered)} categories")
    at = min(times)
    return dict(city=city["name"], address=address["short"], location=[lat,lon], branch=branch, name=rule["name"],
                source="Яндекс Еда", checkedAt=at, checkedOn=datetime.fromtimestamp(at/1000, timezone.utc).date().isoformat(),
                products=products)


def discover(city, brands):
    with urlopen(ORIGIN + "/" + city["page"], timeout=25) as response:
        html = response.read(14_000_001)
    if len(html) > 14_000_000:
        raise ValueError("City page is too large")
    html = html.decode()
    marker = re.search(r"window\.serverData\s*=\s*", html)
    if not marker:
        raise ValueError("Missing city catalog")
    data = json.JSONDecoder().raw_decode(html, marker.end())[0]
    queries = data.get("queryClientCache", {}).get("queries", [])
    feed = next((q["state"]["data"]["data"]["data"] for q in queries if q["queryKey"][0] == "catalog-layout"), {})
    shops = {}
    for carousel in feed.get("mini_places_carousels", []):
        for place in carousel.get("payload", {}).get("places", []):
            brand = (place.get("brand") or {}).get("slug")
            if brand in brands and isinstance(place.get("slug"), str):
                shops.setdefault(brands[brand], place["slug"])
    return shops



async def collect_city(browser, key, city, rules, args):
    folder = args.output / key
    if key in regional_magnit.RULES["shops"] and (not args.stores or "eda_magnit" in args.stores):
        try:
            native = await asyncio.to_thread(regional_magnit.collect, key, city, time.time()*1000)
            write_json(folder / "eda_magnit.json", native)
            print(key, "Магнит", len(native["products"]), native["address"], flush=True)
        except FAILURES as error:
            print(key, "Магнит", str(error).splitlines()[0][:130], flush=True)
        # This city page on Eats currently lists outlets in Moscow.
        return
    brands = {v["brand"]:k for k,v in rules.items()}
    context = await browser.new_context(locale="ru-RU", viewport={"width":1150,"height":800})
    page = await context.new_page()
    try:
        try:
            shops = await asyncio.to_thread(discover, city, brands)
        except FAILURES as exc:
            print(key, "city directory", str(exc).splitlines()[0][:130], flush=True)
            shops = {}
        # The city homepage rotates its featured stores. Revisit previously
        # linked public shops and verify today's city, branch, SKU and price again.
        for saved in sorted(folder.glob("*.json")):
            if saved.stem not in rules or saved.stem in shops:
                continue
            try:
                previous = json.loads(saved.read_text())
                if previous.get("source")=="Яндекс Еда" and previous.get("city")==city["name"] and previous.get("branch"):
                    shops[saved.stem] = previous["branch"]
            except (OSError,ValueError,TypeError):
                continue
        if args.stores:
            shops = {k:v for k,v in shops.items() if k in args.stores}
        if args.first:
            shops = dict(sorted(shops.items(), key=lambda pair: pair[0] != "pyaterochka")[:1])
        print(key, "listed", len(shops), flush=True)
        for store, branch in shops.items():
            dest = folder / (store+".json")
            if args.resume and dest.exists():
                try:
                    age = time.time() - json.loads(dest.read_text())["checkedAt"]/1000
                    if -300 <= age < DAY/3:
                        continue
                except (OSError,ValueError,TypeError,KeyError):
                    pass
            try:
                shelf = await shop(page, city, rules[store], branch, args.categories)
                write_json(dest, shelf)
                print(key, store, len(shelf["products"]), shelf["address"], flush=True)
            except FAILURES as error:
                print(key, store, str(error).splitlines()[0][:130], flush=True)
    except FAILURES as error:
        print(key, "catalog", str(error).splitlines()[0][:130], flush=True)
    finally:
        await context.close()


async def run(args):
    cities = json.loads((ROOT/"retail-cities.json").read_text())
    rules = json.loads((ROOT/"moscow-rules.json").read_text())
    rules.update(json.loads((ROOT / "regional-retail-rules.json").read_text()))
    keys = args.cities or list(cities)
    async with async_playwright() as pw:
        browser = await pw.chromium.launch(channel=args.channel, args=["--blink-settings=imagesEnabled=false"])
        sem = asyncio.Semaphore(args.workers)
        async def task(k):
            async with sem:
                await collect_city(browser, k, cities[k], rules, args)
        await asyncio.gather(*(task(k) for k in keys))
        await browser.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--cities", nargs="+")
    parser.add_argument("--stores", nargs="+")
    parser.add_argument("--workers", type=int, default=2)
    parser.add_argument("--channel")
    parser.add_argument("--categories", type=int, default=0)
    parser.add_argument("--first", action="store_true")
    parser.add_argument("--resume", action="store_true")
    asyncio.run(run(parser.parse_args()))
