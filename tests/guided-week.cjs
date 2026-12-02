// Run against the application server, in a fresh browser context with no user data.
const assert = require("node:assert/strict");
const { chromium } = require(process.env.PLAYWRIGHT_PATH || "playwright");
const base = process.argv[2] || "http://127.0.0.1:8797/";

(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH,
  });
  try {
    const page = await browser.newPage({
      viewport: { width: 390, height: 844 },
    });
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(base);
    await page
      .getByRole("heading", { name: "Где покупаете продукты?" })
      .waitFor();
    // Older bookmarks and partially completed classic profiles must enter the main planner.
    const prior = await browser.newPage({ viewport: { width: 390, height: 844 } });
    const priorStep = prior.getByRole("heading", { name: "Где покупаете продукты?" });
    await prior.goto(new URL("#start", base).href);
    await priorStep.waitFor();
    await prior.getByRole("link", { name: "Другие варианты меню" }).click();
    await prior.locator('[data-action="flow-who"][data-value="two"]').click();
    await prior.locator("#flow-form [type=submit]").click();
    await prior.waitForURL(/#classic-start$/);
    const savedDraft = await prior.evaluate(() => localStorage.getItem(flowKey));
    await prior.goto(base);
    await priorStep.waitFor();
    assert.equal(await prior.evaluate(() => localStorage.getItem(flowKey)), savedDraft);
    await prior.goto(new URL("#classic-start", base).href);
    assert.equal(await prior.evaluate(() => getFlow().who), "two");
    await prior.locator("#dock").getByRole("link", { name: "Меню", exact: true }).click();
    await priorStep.waitFor();
    await prior.goto(new URL("?mini=1&section=list", base).href);
    await priorStep.waitFor();
    await prior.close();
    const counts = await page.evaluate(async () => {
      const { initial, buildPlan, availableTags } = weeklyEngine;
      const profile = {
        ...initial,
        store: "cross",
        budget: 15000,
        days: [0],
        meals: ["b", "l", "d", "s"],
      };
      const check = (condition, message) => {
        if (!condition) throw Error(message);
      };
      const weightOffer = {unit: "kg", minGrams: 1250, stepGrams: 1250, unitPrice: 491.34};
      for (const [grams, ordered] of [[1249, 1250], [1250, 1250], [1251, 2500]]) {
        const row = priceLine({key: "beefTongue", g: grams}, "test", {offer: weightOffer});
        check(row.orderGrams === ordered && row.cents === Math.round(49134 * ordered / 1000), "sale increment");
      }
      let slots = 0;
      for (let bits = 0; bits < 2 ** availableTags.length; bits++) {
        const allergens = availableTags.filter((_, i) => bits & (1 << i));
        const p = buildPlan({
          ...profile,
          allergens,
          favorites: ["curd"],
          swaps: { "0-d": "fish" },
        });
        for (const [kind, pool] of Object.entries(p.pools)) {
          const slot = { b: 0, s: 0, l: 1, d: 2 }[kind];
          for (const recipe of pool) {
            const original = byId(recipe.photo || recipe.id);
            check(servingChoices(original).includes(slot), "meal role");
            check(
              recipe.items.every(([id]) =>
                FOOD[id].slice(5).every((tag) => !allergens.includes(tag)),
              ),
              "excluded allergen",
            );
          }
        }
        check(
          p.entries.every((e) =>
            e.recipe
              ? p.pools[e.kind].includes(e.recipe)
              : !p.pools[e.kind].length,
          ),
          "selected recipe",
        );
        check(
          Math.round(p.total * 100) ===
            p.lines.reduce((a, line) => a + Math.round(line.cost * 100), 0),
          "basket total",
        );
        slots += p.entries.length;
      }
      const fixed = {
        ...profile,
        meals: ["b"],
        swaps: { "0-b": "oats" },
        stock: { salt: "all" },
      };
      for (const store of Object.keys(weeklyPrices.stores)) {
        const s = { ...fixed, store };
        await weeklyPrices.load(s);
        const plan = buildPlan(s);
        const line = plan.lines.find((l) => l.k === "oats");
        check(
          plan.entries[0].recipe.id === "oats" &&
            plan.lines.find((l) => l.k === "salt").cost === 0,
          "plan/stock",
        );
        const id = weeklyPrices.storeId(s);
        const offer = referenceCatalogs[id]?.products.oats;
        if (offer)
          check(
            line.cost ===
              Math.ceil(line.need / offer.packGrams) * offer.unitPrice,
            "actual pack price",
          );
        if (store === "svetofor")
          check(!line.quote.fromStore, "estimate marked as store price");
      }
      const cityLine = weeklyPrices.quote(
        { ...fixed, city: "kazan" },
        "oats",
        75,
      );
      check(!cityLine.fromStore || (cityLine.id.startsWith("kazan/") && storeShelf(cityLine.id).city === "Казань"), "Moscow store used for a different city");
      return { allergenCombinations: 2 ** availableTags.length, slots };
    });
    const old = await page.evaluate(() => {
      data.quizDone = true;
      Object.assign(settings(), {
        exclude: ["milk", "onion"],
        votes: { oats: 1 },
        equipment: ["hob"],
      });
      protectMenus();
      persist();
      return JSON.stringify(data.savedWeeks);
    });
    assert(Object.keys(JSON.parse(old)).length >= 3);
    await page.goto(base);
    await page.getByRole("heading", { name: "Где покупаете продукты?" }).waitFor();
    assert.equal(await page.evaluate(() => JSON.stringify(data.savedWeeks)), old);
    await page.goto(new URL("#saved-week", base).href);
    await page
      .getByRole("link", { name: "Подобрать меню по магазину и вкусам" })
      .click();
    await page.locator('[data-a="single"][data-v="store.five"]').click();
    const profile = await page.evaluate(() => data.guidedWeek);
    assert.deepEqual(profile.allergens, ["milk"]);
    assert.deepEqual(profile.dislikes, ["onion"]);
    assert.deepEqual(profile.gear, ["hob"]);
    assert(profile.favorites.includes("oats"));
    await page.getByRole("link", { name: "Мои прежние недели" }).click();
    await page.locator(".week-first").waitFor();
    assert.equal(
      await page.evaluate(() => JSON.stringify(data.savedWeeks)),
      old,
    );
    await page.goto(new URL("#planner", base).href);
    const dock = page.locator("#dock");
    await dock.getByRole("link", {name: "Купоны", exact: true}).click();
    await page.getByRole("heading", {name: "Купоны", exact: true}).waitFor();
    await dock.getByRole("link", {name: "Рецепты", exact: true}).click();
    await page.locator(".library-card").first().waitFor();
    await page.reload();
    await page.locator("#dock").getByRole("link", {name: "Меню", exact: true}).click();
    await page.getByRole("heading", {name: "Где покупаете продукты?"}).waitFor();
    assert.equal(await page.locator('[data-v="store.five"]').getAttribute("aria-pressed"), "true");
    // Keep an assembled basket fixed while repricing it through the visible city field.
    await page.evaluate(() => {
      const s = {...structuredClone(weeklyEngine.initial), active: true, page: 15,
        store: "five", days: [0], meals: ["b"], swaps: {"0-b": "oats"}, checked: ["oats"]};
      data.guidedWeek = s;
      persist();
    });
    await page.goto(new URL("#list", base).href);
    const city = page.locator("#week-city");
    const amount = page.locator(".quote .big");
    const initialTotal = await amount.innerText();
    await city.selectOption("kazan");
    const kazanTotal = await amount.innerText();
    assert.notEqual(kazanTotal, initialTotal);
    assert.deepEqual(await page.evaluate(() => data.guidedWeek.swaps), {"0-b": "oats"});
    assert(await page.locator('[data-check="oats"]').isChecked());
    const receipt = (await page.locator(".product").allInnerTexts()).join("\n");
    assert(!/Средняя по Москве/.test(receipt));
    if (await page.evaluate(() => !!cityRetail.shelf("kazan/pyaterochka")?.products.oats)) {
      assert.match(receipt, /Снимок цены[^\n]*Казань/);
    }
    await page.reload();
    assert.equal(await city.inputValue(), "kazan");
    assert.equal(await amount.innerText(), kazanTotal);
    await city.selectOption("moscow");
    assert.equal(await amount.innerText(), initialTotal);
    assert(await page.locator('[data-check="oats"]').isChecked());
    await page.goto(new URL("?mini=1&section=planner", base).href);
    await page.getByRole("heading", { name: "Ваше меню готово" }).waitFor();
    await page.goto(new URL("?mini=1&section=list", base).href);
    await page.getByRole("heading", { name: "Список покупок" }).waitFor();
    assert.deepEqual(errors, []);
    console.log({ ...counts, legacyWeeksPreserved: true });
  } finally {
    await browser.close();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
