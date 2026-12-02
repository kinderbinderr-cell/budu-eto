const weeklyEngine = (() => {
  const catalog = {
    foods: FOOD,
    groups: homeFoodGroups,
    cuisines: bookCuisines,
    recipes: RECIPES.map((recipe) => {
      const slots = servingChoices(recipe);
      const meals = ["b", "l", "d"].filter((_, i) => slots.includes(i));
      if (slots.includes(0)) meals.push("s");
      return { ...recipe, meals };
    }),
  };
  const meals = { b: "Завтрак", l: "Обед", d: "Ужин", s: "Перекус" };
  const week = [
    "Понедельник",
    "Вторник",
    "Среда",
    "Четверг",
    "Пятница",
    "Суббота",
    "Воскресенье",
  ];
  const weekdays = ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"];
  const initial = {
    page: 0,
    store: "",
    city: "moscow",
    outlet: "eda_magnit",
    adults: 1,
    kids: 0,
    childSize: "2/3",
    meals: ["b", "d"],
    days: [0, 1, 2, 3, 4, 5],
    gear: ["hob", "oven"],
    diet: "all",
    style: "home",
    cal: false,
    allergens: [],
    dislikes: [],
    favorites: [],
    skipped: [],
    calDetail: "kcal",
    kcalGoal: null,
    version: 2,
    stock: {},
    budget: 5500,
    swaps: {},
    checked: [],
  };
  const rub = (n) =>
    n.toLocaleString("ru-RU", { maximumFractionDigits: 2 }) + " ₽";
  const num = (n) => Number(n.toFixed(2)).toLocaleString("ru-RU");
  const portions = (s) =>
    s.adults + s.kids * { "1/2": 0.5, "2/3": 2 / 3, 1: 1 }[s.childSize];

  const portionCount = (s) => portions(s) * s.meals.length * s.days.length;
  // Kitchen variants use the original portion and shopping quantities.
  const alternatives = {
    toaster: ["beanToast", "panTomate"],
    press: ["beanToast", "panTomate"],
    grill: ["beanToast", "panTomate"],
    microwave: ["oats", "banana"],
    multicooker: [
      "oats",
      "buckapple",
      "banana",
      "carrotChickPilaf",
      "lentils",
      "mushroomBuck",
    ],
  };
  const blenderBase = catalog.recipes.find((r) => r.id === "curd");
  catalog.recipes.push({
    ...blenderBase,
    id: "appleCurdMousse",
    photo: "curd",
    equip: "blender",
    title: "Яблочно-творожный мусс в блендере",
    minutes: 8,
    steps: [
      "Натрите яблоко и сложите в чашу с творогом и остальными ингредиентами.",
      "Взбейте блендером до однородности и подайте.",
    ],
  });
  const byId = Object.fromEntries(catalog.recipes.map((r) => [r.id, r]));
  const availableTags = [
    ...new Set(Object.values(catalog.foods).flatMap((f) => f.slice(5))),
  ];
  function matches(r, s, kind) {
    if (s.skipped.includes(r.id)) return false;
    if (!r.meals.includes(kind)) return false;
    if (
      r.equip !== "cold" &&
      !s.gear.includes(r.equip) &&
      !s.gear.some((g) => alternatives[g]?.includes(r.id))
    )
      return false;
    if (r.alsoHob && !s.gear.includes("hob")) return false;
    if (s.diet === "vegan" && r.diet !== "vegan") return false;
    if (s.diet === "veget" && !["veget", "vegan"].includes(r.diet))
      return false;
    if (s.diet === "pesc" && r.diet === "meat") return false;
    if (
      s.diet === "noMilk" &&
      r.items.some(([k]) => catalog.foods[k].includes("milk"))
    )
      return false;
    if (
      s.diet === "noGluten" &&
      r.items.some(([k]) => catalog.foods[k].includes("gluten"))
    )
      return false;
    if (
      s.diet === "poultry" &&
      r.diet === "meat" &&
      r.items.some(([k]) =>
        /^(beef|cannedBeef|pork|mincedPork|lamb|smokedPork|bacon|frankfurters|smokedSausage|ham|pelmeni)/.test(
          k,
        ),
      )
    )
      return false;
    if (
      s.diet === "med" &&
      !r.cuisines?.some((k) =>
        ["italian", "greek", "spanish", "turkish", "maghrebi"].includes(k),
      )
    )
      return false;
    if (
      s.diet === "domestic" &&
      !r.cuisines?.some((k) => ["everyday", "russian"].includes(k))
    )
      return false;
    if (s.diet === "protein" && r.macros[0] < 16) return false;
    return r.items.every(
      ([k]) =>
        !s.dislikes.includes(k) &&
        !catalog.foods[k].slice(5).some((t) => s.allergens.includes(t)),
    );
  }
  function stockWeight(s, k, need) {
    return s.stock[k] === "all"
      ? need
      : Math.min(need, Math.max(0, Number(s.stock[k]) || 0));
  }
  function buyLine(s, k, need) {
    const grams = Math.max(0, Math.ceil(need - stockWeight(s, k, need) - 1e-8));
    if (!grams) return { k, need, weight: 0, cost: 0, label: "Есть дома" };
    const quote = weeklyPrices.quote(s, k, grams);
    return {
      k,
      need,
      weight: grams,
      cost: quote.row.cents / 100,
      label: quote.row.quantity,
      quote,
    };
  }
  function ingredients(entries, s) {
    const totals = {};
    for (const entry of entries) {
      if (!entry.recipe) continue;
      for (const [k, g] of entry.recipe.items)
        totals[k] = (totals[k] || 0) + g * entry.scale;
    }
    return totals;
  }
  function bill(totals, s) {
    return Object.entries(totals)
      .filter(([, g]) => g > 1e-6)
      .map(([k, g]) => buyLine(s, k, g));
  }
  const sum = (lines) =>
    lines.reduce((n, x) => n + Math.round(x.cost * 100), 0) / 100;
  function adjustTotals(totals, entry, replacement) {
    const next = { ...totals };
    for (const [k, g] of entry.recipe.items) next[k] -= g * entry.scale;
    for (const [k, g] of replacement.items)
      next[k] = (next[k] || 0) + g * entry.scale;
    return next;
  }
  function styleScore(r, style) {
    switch (style) {
      case "quick":
        return r.minutes;
      case "hands":
        return (r.equip === "oven" ? 0 : 1) * 1000 + r.minutes;
      case "fresh":
        return (r.equip === "cold" ? 0 : 1) * 1000 + r.minutes;
      case "family":
        return (
          (r.cuisines.includes("everyday") || r.cuisines.includes("russian")
            ? 0
            : 1) *
            1000 +
          r.minutes
        );
      case "fiber":
        return -r.items.reduce(
          (weight, [k, g]) =>
            weight +
            (catalog.groups[k] === 0 ||
            catalog.foods[k].includes("legumes") ||
            ["oats", "buck", "carrot", "cabbage", "apple"].includes(k)
              ? g
              : 0),
          0,
        );
      case "world":
        return (
          (r.cuisines.some((k) => !["everyday", "russian"].includes(k))
            ? 0
            : 1) *
            1000 +
          r.minutes
        );
      default:
        return r.cost;
    }
  }
  // A flexible favourite can move to dinner to leave lunch for a lunch-only recipe.
  function assignFavorites(s, groups, pools) {
    if (!s.favorites.length) return;
    const slots = [...groups.values()].filter((group) =>
      group.every((e) => !e.fixed),
    );
    const reserved = new Set(
      [...groups.values()]
        .flat()
        .filter((e) => e.fixed)
        .map((e) => e.recipe.id),
    );
    const choices = new Map(),
      assignments = new Map();
    function place(id, visited) {
      const candidates = choices.get(id);
      for (const slot of candidates) {
        if (!assignments.has(slot)) {
          assignments.set(slot, id);
          return true;
        }
      }
      for (const slot of candidates) {
        if (visited.has(slot)) continue;
        visited.add(slot);
        if (place(assignments.get(slot), visited)) {
          assignments.set(slot, id);
          return true;
        }
      }
      return false;
    }
    for (const id of s.favorites) {
      if (reserved.has(id) || !byId[id]) continue;
      choices.set(
        id,
        slots.filter((group) => pools[group[0].kind].includes(byId[id])),
      );
      place(id, new Set());
      if (assignments.size === slots.length) break;
    }
    for (const [group, id] of assignments)
      for (const e of group) e.recipe = byId[id];
  }
  function buildPlan(s) {
    const pools = {},
      entries = [];
    let index = 0;
    for (const kind of Object.keys(meals).filter((k) => s.meals.includes(k))) {
      const pool = catalog.recipes
        .filter((r) => matches(r, s, kind))
        .sort((a, b) => styleScore(a, s.style) - styleScore(b, s.style));
      if (s.cal && s.calDetail === "goal" && s.kcalGoal) {
        const equivalents = s.meals.reduce(
          (n, k) => n + (k === "s" ? 0.5 : 1),
          0,
        );
        const target = s.kcalGoal / equivalents;
        const rank = new Map(
          pool.map((r, i) => [
            r.id,
            Math.abs(r.kcal - target) + (100 * i) / Math.max(1, pool.length),
          ]),
        );
        pool.sort((a, b) => rank.get(a.id) - rank.get(b.id));
      }
      pools[kind] = pool;
    }
    const groups = new Map();
    for (const day of [...s.days].sort((a, b) => a - b)) {
      for (const [kind, pool] of Object.entries(pools)) {
        const offset = s.style === "batch" ? Math.floor(index / 2) : index;
        const limit =
          s.calDetail === "goal" || !["home", "batch"].includes(s.style)
            ? Math.min(16, pool.length)
            : pool.length;
        const ix =
          (offset * 3 +
            Object.keys(meals).indexOf(kind) * 2 +
            Math.floor(limit / 3)) %
          Math.max(1, limit);
        const key = day + "-" + kind;
        const batch = s.style === "batch" ? offset + "-" + kind : key;
        const pinned = pool.find((r) => r.id === s.swaps[key]);
        const entry = {
          key,
          batch,
          day,
          kind,
          recipe: pinned || pool[ix],
          fixed: !!pinned,
          scale: portions(s) * (kind === "s" ? 0.5 : 1),
        };
        entries.push(entry);
        if (!groups.has(batch)) groups.set(batch, []);
        groups.get(batch).push(entry);
      }
      index++;
    }
    assignFavorites(s, groups, pools);
    let totals = ingredients(entries, s),
      cost = sum(bill(totals, s));
    for (let pass = 0; cost > s.budget && pass < entries.length; pass++) {
      let best = null;
      for (const group of groups.values()) {
        const entry = group[0];
        if (
          !entry.recipe ||
          group.some((e) => e.fixed || s.favorites.includes(e.recipe.id))
        )
          continue;
        for (const r of pools[entry.kind].slice(0, 8)) {
          if (entry.recipe === r) continue;
          const next = group.reduce(
              (acc, e) => adjustTotals(acc, e, r),
              totals,
            ),
            value = sum(bill(next, s));
          if (value < cost && (!best || value < best.value))
            best = { group, r, next, value };
        }
      }
      if (!best) break;
      for (const entry of best.group) entry.recipe = best.r;
      totals = best.next;
      cost = best.value;
    }
    const lines = bill(totals, s);
    return {
      entries,
      lines,
      total: sum(lines),
      pools,
      missing: entries.filter((e) => !e.recipe).length,
    };
  }

  return {
    catalog,
    alternatives,
    meals,
    week,
    weekdays,
    initial,
    rub,
    num,
    portions,
    portionCount,
    byId,
    availableTags,
    matches,
    stockWeight,
    buildPlan,
    sum,
    bill,
    ingredients,
    adjustTotals,
  };
})();
