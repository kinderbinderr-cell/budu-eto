import assert from "node:assert/strict";
import test from "node:test";
import {readFile} from "node:fs/promises";
import {latestPublicShelf} from "../server/moscow-prices.mjs";

const at = Date.parse("2026-12-01T07:55:00+03:00");
const config = {name:"Магазин", brand:"test", categories:{a:"А", b:"Б"}, goods:{
  oats:[{categoryId:"a", uid:"oats", slug:"flakes", expectedWeight:"400 г", title:"Хлопья", unit:"pack", grams:400, packLabel:"400 г"}]
}};
const item = {available:true, inStock:2, uid:"oats", slug:"flakes", weight:"400 г", decimalPrice:59};
function sections(start=at) {
  return ["a","b"].map((id,i)=>({id, at:start+i*1000, branch:"one", address:"Москва, адрес 1",
    city:"Москва", currency:"RUB", brand:"test", items:i?[]:[item]}));
}
test("a delayed run preserves the actual date and time after midnight", ()=>{
  const shelf=latestPublicShelf(config,sections(),Date.parse("2026-12-02T03:02:00+03:00"));
  assert.equal(shelf.checkedOn,"2026-12-01");
  assert.equal(shelf.checkedAt,at+1000);
  assert.equal(shelf.products.oats.unitPrice,59);
  assert.deepEqual(shelf,latestPublicShelf(config,sections(),at+2000));
});
test("reject expired, future, mixed-day, incomplete and mixed-outlet snapshots", ()=>{
  assert.throws(()=>latestPublicShelf(config,sections(),at+86400000));
  assert.throws(()=>latestPublicShelf(config,sections(),at-360000));
  const crossMidnight=sections(Date.parse("2026-12-01T23:59:59+03:00"));
  assert.throws(()=>latestPublicShelf(config,crossMidnight,crossMidnight[1].at));
  assert.throws(()=>latestPublicShelf(config,sections().slice(1),at+1000));
  const mixed=sections();mixed[1].branch="two";
  assert.throws(()=>latestPublicShelf(config,mixed,at+1000));
});
test("a partial outlet omits ingredients in unread categories", ()=>{
  const partial={...config,allowPartialCategories:true,goods:{...config.goods,
    rice:[{...config.goods.oats[0],categoryId:"b"}]}};
  const one=sections().slice(0,1);
  assert.deepEqual(Object.keys(latestPublicShelf(partial,one,at+1000).products),["oats"]);
  assert.throws(()=>latestPublicShelf(partial,[{...one[0],id:"unknown"}],at+1000));
  assert.throws(()=>latestPublicShelf({...partial,categories:{...config.categories,c:"В"}},one,at+1000));
});

test("recipe ingredients exclude incompatible products, including fallback offers", async () => {
  const rules = JSON.parse(await readFile(new URL("../server/moscow-rules.json", import.meta.url), "utf8"));
  const incompatible = {
    milk: /сухое|сгущ[её]н/i,
    cannedBeef: /для тушения|охлажд[её]н/i,
    vermicelli: /фунчоз|бобовая|рисовая/i,
    potato: /по-деревенски|со специями/i,
    carrot: /отварная|по-корейски/i,
    cod: /в желе/i,
    pikeperch: /в желе/i,
  };
  for (const store of Object.values(rules)) {
    for (const [ingredient, pattern] of Object.entries(incompatible)) {
      for (const rule of store.goods[ingredient] || [])
        assert.doesNotMatch(rule.title, pattern, store.name + " / " + ingredient + " / " + rule.title);
    }
  }
});
