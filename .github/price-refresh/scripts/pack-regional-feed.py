"""Atomically expose the results of one server run. No price is re-dated."""
import argparse
import gzip
import json
import os
from pathlib import Path
import tempfile
import time

def pack(directory, target, started_at, repair=False):
    shelves = {}
    finished = int(time.time()*1000)
    for path in sorted(directory.glob("*/*.json")):
        record = json.loads(path.read_text())
        age = finished - record["checkedAt"]
        if record["products"] and -300000 <= age < 86400000:
            shelves.setdefault(path.parent.name,{})[path.stem] = record
    if not shelves:
        raise ValueError("Run produced no current stores")
    updated={city:sorted(stores) for city,stores in shelves.items()}
    # A store may be closed for this delivery address or absent in a partial
    # retry. Preserve its previous observed timestamp, only within the TTL.
    if target.exists():
        try:
            with gzip.open(target,"rt",encoding="utf-8") as stream:
                previous=json.load(stream)["shelves"]
        except (OSError,EOFError,ValueError,KeyError):
            previous={}
            print("Previous feed unreadable; using current observations",flush=True)
        for city,stores in previous.items():
            for store,record in stores.items():
                if -300000 <= finished-record["checkedAt"] < 86400000:
                    current=shelves.setdefault(city,{}).get(store)
                    if current is None or current["checkedAt"] < record["checkedAt"]:
                        shelves[city][store]=record
    payload = {"schema":1,"mode":"repair" if repair else "full","startedAt":started_at,"finishedAt":finished,
               "updated":updated,"shelves":shelves}
    tmp = None
    try:
        with tempfile.NamedTemporaryFile(dir=target.parent,delete=False) as file:
            tmp=Path(file.name)
            with gzip.GzipFile(fileobj=file,mode="wb",mtime=0) as zipped:
                zipped.write(json.dumps(payload,ensure_ascii=False,separators=(",",":"),allow_nan=False).encode())
            file.flush()
            os.fsync(file.fileno())
        tmp.replace(target)
    finally:
        if tmp:tmp.unlink(missing_ok=True)
    print("Server feed:",len(shelves),"cities,",sum(map(len,shelves.values())),"stores",flush=True)

if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("directory",type=Path)
    ap.add_argument("target",type=Path)
    ap.add_argument("started_at",type=int)
    ap.add_argument("--repair",action="store_true")
    args=ap.parse_args()
    pack(args.directory,args.target,args.started_at,args.repair)
