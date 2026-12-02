import copy
import importlib.util
import sys
import time
import unittest
from pathlib import Path

server=Path(__file__).resolve().parents[1]/"server"
sys.path.insert(0,str(server))
spec=importlib.util.spec_from_file_location("regional",server/"collect-regional-html.py")
reg=importlib.util.module_from_spec(spec)
spec.loader.exec_module(reg)


class StoreObservation(unittest.TestCase):
    def setUp(self):
        self.now=int(time.time()*1000)
        self.city={"name":"Казань","center":[55.79,49.12]}
        self.rule={"brand":"shop"}
        self.wanted={"uid":[("rice",0,{"uid":"uid","slug":"grain","expectedWeight":"800 г",
                       "unit":"pack","grams":800,"packLabel":"800 г"})]}
        self.place={"brandSlug":"shop","slug":"store-kazan","address":{"city":"Казань",
            "short":"Казань, тестовый магазин","location":{"lat":55.79,"lon":49.11}},"currency":{"code":"RUB"}}
        self.item={"uid":"uid","slug":"grain","weight":"800 г","name":"Рис 800 г","inStock":5,
                   "available":True,"decimalPrice":"99.99"}
        self.queries=[{"queryKey":["catalog","shopBySlug"],"state":{"data":self.place}},
            {"queryKey":["menu","goods",{"category_uid":"12","slug":"store-kazan"}],
             "state":{"dataUpdatedAt":self.now,"data":{"categories":[{"uid":"12","items":[self.item]}]}}}]

    def read(self,queries=None,cat="12"):
        groups={}
        reg.parse_page(queries or self.queries,self.now,self.city,self.rule,cat,self.wanted,groups)
        return next(iter(groups.values()))["offers"]

    def test_local_collection_times(self):
        from datetime import datetime, timedelta, timezone
        cities = reg.json.loads((server / "retail-cities.json").read_text())
        midnight = datetime(2026, 12, 3, tzinfo=timezone.utc)
        for key, city in cities.items():
            windows = [reg.collection_window(city, midnight + timedelta(hours=h)) for h in range(24)]
            self.assertEqual(windows.count("full"), 2, key)
            self.assertEqual(windows.count("repair"), 2, key)
        self.assertEqual(reg.collection_window(cities["kyzyl"], midnight + timedelta(hours=3)), "full")
        self.assertIsNone(reg.collection_window(cities["yaroslavl"], midnight + timedelta(hours=3)))
        self.assertEqual(reg.collection_window(cities["kaliningrad"], midnight + timedelta(hours=11)), "repair")

    def test_scoped_product(self):
        self.assertEqual(self.read()["rice"]["unitPrice"],99.99)
        self.assertIn("placeSlug=store-kazan",self.read()["rice"]["url"])

    def test_foreign_city_or_same_name_far_away(self):
        for edit in [{"city":"Москва"},{"location":{"lat":45.4,"lon":51.1}}]:
            q=copy.deepcopy(self.queries)
            q[0]["state"]["data"]["address"].update(edit)
            with self.assertRaises(ValueError):self.read(q)

    def test_other_branch_stale_and_out_of_stock(self):
        q=copy.deepcopy(self.queries)
        q[1]["queryKey"][2]["slug"]="foreign"
        self.assertFalse(self.read(q))
        self.queries[1]["state"]["dataUpdatedAt"]-=86400001
        self.assertFalse(self.read())
        self.queries[1]["state"]["dataUpdatedAt"]=self.now
        self.item["inStock"]=0
        self.assertFalse(self.read())

    def test_public_shop_preview(self):
        row=self.queries[1]
        row["queryKey"]=["menu","categories",{"slug":"store-kazan"}]
        row["state"]["data"]={"pages":[row["state"]["data"]]}
        self.assertEqual(self.read(cat=None)["rice"]["packGrams"],800)

if __name__=="__main__":
    unittest.main()
