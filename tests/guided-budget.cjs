const assert = require("node:assert/strict");
const { chromium, webkit } = require(process.env.PLAYWRIGHT_PATH || "playwright");

(async () => {
  const browser = process.env.WEBKIT ? await webkit.launch() :
    await chromium.launch({executablePath: process.env.CHROME_PATH});
  try {
    const page = await browser.newPage({ viewport: {width: 390, height: 844}, isMobile: true });
    const base = new URL(process.argv[2] || "http://127.0.0.1:8797/");
    base.search = "mini=1&section=planner";
    await page.goto(base.href);
    const broadSearch = await page.evaluate(() => {
      const s = {...structuredClone(weeklyEngine.initial), store: "magnit", days: [0], meals: ["d"], budget: 500};
      const {pools} = weeklyEngine.buildPlan(s);
      const short = pools.d.slice(0, 8);
      const candidate = pools.d.slice(8).find(r => short.every(other =>
        other.items.some(([key]) => !r.items.some(([ingredient]) => ingredient === key))));
      const cheap = new Set(candidate.items.map(([key]) => key));
      const original = weeklyPrices.quote;
      weeklyPrices.quote = (_, key) => ({row: {cents: cheap.has(key) ? 100 : 80000}});
      try {
        const plan = weeklyEngine.buildPlan(s);
        return plan.total <= s.budget && !short.includes(plan.entries[0].recipe);
      } finally {
        weeklyPrices.quote = original;
      }
    });
    assert(broadSearch, "an affordable compatible recipe beyond the first eight must be considered");

    const saved = await page.evaluate(async () => {
      const s = {...structuredClone(weeklyEngine.initial), store: "magnit", adults: 2,
        meals: ["b", "l", "d"], days: [0,1,2,3,4,5,6], budget: 50000, page: 14, active: true};
      await weeklyPrices.load(s);
      const {entries, total} = weeklyEngine.buildPlan(s);
      s.swaps = Object.fromEntries(entries.map(e => [e.key, e.recipe.id]));
      s.budget = 3000;
      // A confirmed week from before manual substitutions were tracked.
      data.guidedWeek = s;
      persist();
      return {total, portions: weeklyEngine.portionCount(s)};
    });
    const amount = () => page.locator(".quote .big").innerText();
    await page.reload();
    await page.getByRole("heading", {name: "Ваше меню готово"}).waitFor();
    assert.equal(await amount(), await page.evaluate(n => weeklyEngine.rub(n), saved.total));
    await page.locator('footer [data-a="list"]').click();
    await page.getByRole("button", {name: "Подобрать меню дешевле"}).click();
    const optimized = await page.evaluate(() => weeklyEngine.buildPlan(data.guidedWeek).total);
    assert(optimized < saved.total && optimized <= 3000, "confirmed menu should fit the existing limit");
    assert.equal(await page.evaluate(() => weeklyEngine.portionCount(data.guidedWeek)), saved.portions);
    await page.locator('footer [data-a="next"]').click();
    await page.locator('footer [data-a="list"]').click();
    const basket = await amount();
    assert.equal(basket, await page.evaluate(n => weeklyEngine.rub(n), optimized));
    await page.reload();
    assert.equal(await amount(), basket);
    await page.locator('footer [data-a="back"]').click();
    await page.locator('[data-a="swap"]').first().click();
    const replacement = page.locator('[data-a="replace"]').first();
    const id = await replacement.getAttribute("data-v");
    await replacement.click();
    await page.getByRole("button", {name: "Изменить лимит"}).click();
    await page.locator("#limit").fill("2000");
    const kept = await page.evaluate(() => weeklyEngine.buildPlan(data.guidedWeek).entries[0].recipe.id);
    assert.equal(kept, id, "explicit replacement is preserved when the limit changes");
    console.log("PASS full recipe search, saved Telegram week, same-limit repricing, portions, receipt, manual replacement");
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
