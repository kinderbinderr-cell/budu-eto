"""Refresh physical regional shops from their public, location-selected HTML pages."""
import argparse
from collections import Counter, defaultdict
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
import gzip
import json
import math
from pathlib import Path
import re
from threading import Event
import time
from urllib.error import HTTPError
from urllib.parse import quote, urlsplit
from urllib.request import Request, urlopen
from zoneinfo import ZoneInfo

import regional_magnit
from regional_offers import ORIGIN, norm, verified_offer, write_json

ROOT = Path(__file__).resolve().parent
LIMIT = 16_000_000
DAY = 86400000
STOP = Event()
PAGE_ERRORS = (ValueError, KeyError, TypeError, OSError, StopIteration, EOFError)
CAT_LINK = re.compile(r'href="(/retail/[^"/]+/cat/[^"?#]+/([0-9]+))"')


def load_page(path, point):
    if STOP.is_set():
        raise ValueError("Source paused this run")
    # eda_web is the public site's shopping-location preference. Send only the
    # delivery coordinates, without an account, session or device identifier.
    pref = quote(json.dumps({"app":{"lat":point[0],"lon":point[1]}},separators=(",",":")),safe="")
    req = Request(ORIGIN+path, headers={"Cookie":"eda_web="+pref,"Accept-Encoding":"gzip"})
    try:
        with urlopen(req, timeout=22) as res:
            final = urlsplit(res.geturl())
            if (final.scheme != "https" or final.netloc != "eda.yandex.ru" or
                    final.path.rstrip("/").casefold() != path.rstrip("/").casefold()):
                raise ValueError("Storefront redirected")
            date = parsedate_to_datetime(res.headers["Date"]).timestamp()*1000
            reader = gzip.GzipFile(fileobj=res) if res.headers.get("Content-Encoding","").lower()=="gzip" else res
            raw = reader.read(LIMIT+1)
    except HTTPError as exc:
        if exc.code in (403,429):
            STOP.set()
        raise
    if len(raw)>LIMIT:
        raise ValueError("Storefront exceeds page size limit")
    html = raw.decode()
    match = re.search(r'window\.serverData\s*=\s*',html)
    if not match:
        raise ValueError("Missing public catalogue")
    data = json.JSONDecoder().raw_decode(html,match.end())[0]
    return data["queryClientCache"]["queries"], html, int(date)


def distance(a,b):
    return 111.2*math.hypot(a[0]-b[0],(a[1]-b[1])*math.cos(math.radians(b[0])))


class OutletMismatch(ValueError):
    pass


def parse_page(queries, date, city, rule, category, wanted, groups):
    place = next(q["state"]["data"] for q in queries if q["queryKey"][:2]==["catalog","shopBySlug"])
    addr = place["address"]
    point = [addr["location"]["lat"],addr["location"]["lon"]]
    if norm(addr["city"]) != norm(city["name"]) or distance(point, city["center"]) > 60:
        raise OutletMismatch(f'{addr["city"]} ({place["slug"]})')
    if place["brandSlug"] != rule["brand"] or place["currency"]["code"] != "RUB" or not addr["short"]:
        raise ValueError("Different chain, currency or missing outlet address")
    branch = place["slug"]
    group = groups.setdefault((branch,addr["short"]),{"point":point,"offers":{},"ranks":{},"times":[]})
    for q in queries:
        key = q["queryKey"]
        if len(key)<3 or key[0]!="menu" or not isinstance(key[2],dict) or key[2].get("slug")!=branch:
            continue
        state = q["state"]
        if key[1]=="categories" and category is None:
            rows = [c for page in state["data"]["pages"] for c in page["categories"]]
        elif key[1]=="goods" and category is not None and str(key[2].get("category_uid"))==category:
            rows = state["data"]["categories"]
            if not any(str(c.get("uid"))==category for c in rows):
                continue
        else:
            continue
        stamp = min(date,int(state["dataUpdatedAt"]))
        if not -300000 <= time.time()*1000-stamp < DAY:
            continue
        for row in rows:
            for item in row.get("items", []):
                for ingredient,rank,matcher in wanted.get(item.get("uid"), ()):
                    if rank >= group["ranks"].get(ingredient, math.inf):
                        continue
                    offer = verified_offer(item,matcher,rule["brand"],branch)
                    if offer:
                        group["offers"][ingredient]=offer
                        group["ranks"][ingredient]=rank
                        group["times"].append(stamp)
    return group


def observe(city,rule,point,limit):
    wanted, categories = defaultdict(list), defaultdict(set)
    for ingredient,matchers in rule["goods"].items():
        for rank,match in enumerate(matchers):
            wanted[match["uid"]].append((ingredient,rank,match))
            categories[str(match["categoryId"])].add(ingredient)
    base="/retail/"+rule["brand"]
    queries,html,date=load_page(base,point)
    groups={}
    foreign_outlets = Counter()
    # The brand page may not serve the requested city, even when individual
    # category pages do. Every offer independently passes the city/branch checks.
    try:
        parse_page(queries,date,city,rule,None,wanted,groups)
    except OutletMismatch as exc:
        foreign_outlets[str(exc)] += 1
    except (ValueError,StopIteration):
        pass
    links = {k:path for path,k in CAT_LINK.findall(html) if path.startswith(base+"/cat/") and k in categories}
    for cat,url in rule.get("categories",{}).items():
        path=urlsplit(url).path
        if cat in categories and path.startswith(base+"/cat/"):
            links.setdefault(cat,path)
    order=sorted(links,key=lambda k:-len(categories[k]))
    if limit is not None:
        order=order[:limit]
    for cat in order:
        if STOP.is_set():break
        try:
            queries,_,date=load_page(links[cat],point)
            parse_page(queries,date,city,rule,cat,wanted,groups)
        except OutletMismatch as exc:
            foreign_outlets[str(exc)] += 1
        except PAGE_ERRORS:
            continue
    if STOP.is_set():
        raise ValueError("Source paused before completing the outlet")
    if not groups and foreign_outlets:
        outlets = ", ".join(f"{outlet}: {count}" for outlet, count in foreign_outlets.most_common(3))
        raise ValueError(f'Expected {city["name"]}. Catalogue returned {outlets}')
    groups={k:g for k,g in groups.items() if g["offers"]}
    if not groups:
        raise ValueError("No current, matching in-stock products")
    (branch,address),best=max(groups.items(),key=lambda g:len(g[1]["offers"]))
    stamp=min(best["times"])
    return dict(city=city["name"],name=rule["name"],source="Яндекс Еда",address=address,branch=branch,
                location=best["point"],checkedAt=stamp,checkedOn=datetime.fromtimestamp(stamp/1000,timezone.utc).date().isoformat(),
                products=best["offers"])


def observe_target(city,info,store,rules,point,limit):
    direct=regional_magnit.RULES["shops"].get(city) if store=="eda_magnit" else None
    if not direct or direct.get("preferEats"):
        try:
            return observe(info,rules[store],point,limit)
        except PAGE_ERRORS:
            if not direct:raise
    return regional_magnit.collect(city,info,time.time()*1000)


def read_targets(path):
    if path.exists():
        return json.loads(path.read_text())
    # Disaster recovery uses published shop coordinates only. Prices and their
    # timestamps must always come from a new visit to the retailer.
    url = "https://kinderbinderr-cell.github.io/budu-eto/data/city-retail.js"
    with urlopen(url, timeout=30) as response:
        raw = response.read(4_000_001)
    prefix = "const cityRetailData = "
    if len(raw)>4_000_000 or not raw.startswith(prefix.encode()):
        raise ValueError("Invalid public storefront directory")
    published=json.loads(raw.decode().removeprefix(prefix).strip().removesuffix(";"))
    targets={city:{store:shelf["location"] for store,shelf in shelves.items()}
             for city,shelves in published["cities"].items()}
    write_json(path,targets)
    return targets


def collection_window(city, now):
    hour = now.astimezone(ZoneInfo(city["timezone"])).hour
    if hour in (10, 16):
        return "full"
    if hour in (13, 19):
        return "repair"
    return None


def run(args):
    cities=json.loads((ROOT/"retail-cities.json").read_text())
    if args.cities and (unknown := set(args.cities)-cities.keys()):
        raise ValueError("Unknown cities: "+", ".join(sorted(unknown)))
    moment = datetime.now(timezone.utc)
    selected_cities = {
        key: collection_window(info, moment) if args.local_hours else "full"
        for key, info in cities.items() if not args.cities or key in args.cities
    }
    selected_cities = {key: window for key, window in selected_cities.items() if window}
    if not selected_cities:
        print("No cities scheduled this hour", flush=True)
        return
    rules=json.loads((ROOT/"moscow-rules.json").read_text())
    rules.update(json.loads((ROOT/"regional-retail-rules.json").read_text()))
    seed=read_targets(args.seed)
    targets={}
    for city,shops in seed.items():
        if city not in cities:raise ValueError("Unknown city")
        for store,point in shops.items():
            if store not in rules or len(point)!=2 or not all(math.isfinite(x) for x in point) or distance(point,cities[city]["center"])>60:
                raise ValueError(f"Invalid target {city}/{store}")
            targets[city,store]=point
    if args.discover:
        brands={r["brand"]:key for key,r in rules.items()}
        for city,info in cities.items():
            if city == "beloyarsky" or city not in selected_cities:
                continue
            try:
                queries,_,_=load_page("/"+info["page"],info["center"])
                directory=next(q["state"]["data"]["data"]["data"] for q in queries if q["queryKey"][0]=="catalog-layout")
                for widget in directory.get("mini_places_carousels", []):
                    for place in widget.get("payload",{}).get("places",[]):
                        store=brands.get((place.get("brand") or {}).get("slug"))
                        if store:targets.setdefault((city,store),info["center"])
            except PAGE_ERRORS as exc:
                print(city, "directory unavailable", str(exc).splitlines()[0][:130],flush=True)
    missing=cities.keys()-{city for city,store in targets}
    if missing:raise ValueError("Missing city targets: "+", ".join(sorted(missing)))
    def collect(task):
        city,store=task
        try:
            shelf=observe_target(city,cities[city],store,rules,targets[task],args.categories)
            write_json(args.output/city/(store+".json"),shelf)
            print(city,store,len(shelf["products"]),shelf["address"],flush=True)
            return task
        except PAGE_ERRORS as exc:
            print(city,store,"missing",str(exc).splitlines()[0][:130],flush=True)
            return None
    selected=[task for task in targets if task[0] in selected_cities]
    if args.repair_from and args.repair_from.exists():
        try:
            with gzip.open(args.repair_from,"rt",encoding="utf-8") as stream:
                previous=json.load(stream)["shelves"]
        except (OSError,EOFError,ValueError,KeyError):
            previous={}
        now=time.time()*1000
        selected = [(city, store) for city, store in selected
                    if (args.local_hours and selected_cities[city] == "full") or not -300000 <=
                    now - previous.get(city, {}).get(store, {}).get("checkedAt", 0) < 8 * 3600000]
        if not selected:
            print("Every storefront was refreshed within eight hours",flush=True)
            return
    # Interleave cities: even a partial run should not concentrate all observations in one region.
    city_order={city:i for i,city in enumerate(cities)}
    ranks={key:i for city in cities for i,key in enumerate(k for k in selected if k[0]==city)}
    selected.sort(key=lambda t:(ranks[t],city_order[t[0]]))
    with ThreadPoolExecutor(max_workers=args.workers) as workers:
        accepted=set(workers.map(collect,selected))-{None}
    print(f"Freshly observed {len(accepted)}/{len(selected)} stores in {len({x[0] for x in accepted})} cities",flush=True)
    if not accepted:raise SystemExit(1)
    if args.discover:
        for city,store in accepted:
            if store not in seed[city]:
                observed=json.loads((args.output/city/(store+".json")).read_text())
                seed[city][store]=observed["location"]
        write_json(args.seed,seed)


if __name__=="__main__":
    parser=argparse.ArgumentParser()
    parser.add_argument("--seed",type=Path,required=True)
    parser.add_argument("--output",type=Path,required=True)
    parser.add_argument("--repair-from",type=Path)
    parser.add_argument("--discover",action="store_true")
    parser.add_argument("--local-hours", action="store_true", help="Collect locally by city time zone")
    parser.add_argument("--cities",nargs="+")
    parser.add_argument("--categories",type=int)
    parser.add_argument("--workers",type=int,choices=range(1,5),default=3)
    run(parser.parse_args())
