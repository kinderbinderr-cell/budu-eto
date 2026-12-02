import assert from "node:assert/strict";
import test from "node:test";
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
