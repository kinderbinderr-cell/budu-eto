const assert = require("node:assert/strict");
const { chromium, webkit } = require(process.env.PLAYWRIGHT_PATH || "playwright");

(async () => {
  const browser = process.env.WEBKIT ? await webkit.launch() : await chromium.launch({executablePath:process.env.CHROME_PATH});
  try {
    const page = await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
    const errors = [];
    page.on("pageerror",error => errors.push(error.message));
    const at = Date.parse("2026-12-05T05:30:00Z");
    await page.clock.setFixedTime(at);
    const shelf = (city, name, branch, cost) => ({city,name,branch,brand:"raz-dva",checkedAt:at,
      checkedOn:"2026-12-05",address:city+", магазин 1",source:"Яндекс Еда",location:[48.5,135],products:{oats:[0,cost]}});
    const fixture = {skus:[["khlopya","test-sku","Овсяные хлопья 400 г","pack","400 г",400,1]],cities:{
      khabarovsk:{eda_razdva:shelf("Хабаровск","Раз Два","khb",60)},
      vladivostok:{eda_razdva:shelf("Владивосток","Раз Два","vld",85)},
    }};
    await page.route("**/data/city-retail.js",r=>r.fulfill({contentType:"text/javascript",body:"const cityRetailData = "+JSON.stringify(fixture)+";"}));
    await page.goto(process.argv[2] || "http://127.0.0.1:8797/");
    const city = page.locator("#week-city");
    const local = page.locator('[data-v="store.razdva"]');
    assert.equal(await local.count(),0);
    await city.selectOption("khabarovsk");
    await local.click();
    assert.equal(await local.getAttribute("aria-pressed"),"true");
    const check = () => page.evaluate(() => {
      const current = data.guidedWeek;
      const choice = weeklyPrices.quote(current,"oats",401);
      const q = budgetScorer({priceCity:{id:current.city},stores:["eda_razdva"]})({oats:401});
      return [choice.id, choice.row.cents, q.cents, q.known, q.store, choice.row.o?.url, budgetSource(q)];
    });
    let row = await check();
    assert.deepEqual(row.slice(0,5),["khabarovsk/eda_razdva",12000,12000,1,"khabarovsk/eda_razdva"]);
    assert.equal(new URL(row[5]).searchParams.get("placeSlug"),"khb");
    assert.match(row[6],/Хабаровск, магазин 1/);
    await city.selectOption("vladivostok");
    row = await check();
    assert.deepEqual(row.slice(0,5),["vladivostok/eda_razdva",17000,17000,1,"vladivostok/eda_razdva"]);
    assert.equal(new URL(row[5]).searchParams.get("placeSlug"),"vld");
    await page.reload();
    assert.equal(await city.inputValue(),"vladivostok");
    assert.equal((await check())[1],17000);
    await city.selectOption("kazan");
    row = await check();
    assert.equal(row[0],null);
    assert.equal(row[3],0);
    await city.selectOption("khabarovsk");
    await page.clock.setFixedTime(at+86400000);
    row = await check();
    assert.equal(row[0],null);
    assert.equal(row[3],0);
    assert.deepEqual(errors,[]);
    console.log("PASS regional store selection, pack totals, city switch, source, persistence and expiry");
  } finally { await browser.close(); }
})().catch(err=>{ console.error(err); process.exitCode=1; });
