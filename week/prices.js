// Shared receipt calculations use the selected outlet's pack, edible yield and sale unit.
const weeklyPrices = (() => {
  const stores = {
    magnit: "Магнит",
    five: "Пятёрочка",
    ...cityRetail.localStores,
    cross: "Перекрёсток",
    vkus: "ВкусВилл",
    globus: "Глобус",
    tvoydom: "Твой Дом",
    lenta: "Лента",
    auchan: "Ашан",
    dixy: "Дикси",
    chizhik: "Чижик",
    verny: "Верный",
    monetka: "Монетка",
    okey: "О’КЕЙ",
    svetofor: "Светофор",
  };
  const shops = {
    five: "pyaterochka",
    cross: "perekrestok",
    vkus: "vv",
    globus: "globus",
    tvoydom: "tvoydom",
  };
  const snapshots = new Map(),
    requests = new Map(),
    cache = new Map();
  function storeId(s) {
    if (s.city !== "moscow") {
      const chain = {cross:"perekrestok",five:"pyaterochka"}[s.store] || "eda_" + s.store;
      return cityRetail.id(s.city,chain);
    }
    if (s.store === "magnit") {
      if (Object.hasOwn(shopLocations, s.outlet)) return s.outlet;
      return storeShelf("eda_magnit") ? "eda_magnit" : "771766";
    }
    const delivery = "eda_" + s.store;
    return storeShelf(delivery) ? delivery : shops[s.store] || null;
  }
  function load(s) {
    const id = storeId(s);
    if (!id || storeShelf(id) || snapshots.has(id)) return;
    if (!requests.has(id)) {
      const request = fetch("data/prices-" + encodeURIComponent(id) + ".json", {
        signal: AbortSignal.timeout(8000),
      })
        .then((response) => {
          if (!response.ok) throw Error("catalog");
          return response.json();
        })
        .then((rows) => snapshots.set(id, rows))
        .catch(() => snapshots.set(id, {}))
        .finally(() => {
          requests.delete(id);
          cache.clear();
        });
      requests.set(id, request);
    }
    return requests.get(id);
  }
  function quote(s, key, grams) {
    const id = storeId(s),
      cacheKey = [s.city, id, key, grams].join("/");
    if (cache.has(cacheKey)) return cache.get(cacheKey);
    const entry = snapshots.get(id)?.[key];
    const shelf = storeShelf(id);
    let own;
    if (shelf?.products[key]) own = referenceLine({ key, g: grams }, id);
    else if (
      entry?.offer &&
      entry.offer.available !== false &&
      !entry.unavailable
    )
      own = priceLine({ key, g: grams }, id, entry);
    const fromStore = Number.isFinite(own?.cents);
    const row = fromStore
      ? own
      : estimatedPurchase(key, grams, id, { id: s.city });
    const result = { id, row, fromStore };
    if (cache.size > 24000) cache.clear();
    cache.set(cacheKey, result);
    return result;
  }
  function source({ id, row, fromStore }) {
    const label = fromStore
      ? priceOrigin(row, id, true).replace("Цена магазина", "Снимок цены")
      : priceOrigin(row, id, false);
    const url = row.o?.url || row.city?.source || row.offer?.url;
    return url && /^https:\/\//.test(url)
      ? '<a href="' +
          $(url) +
          '" target="_blank" rel="noopener noreferrer">' +
          $(label) +
          "</a>"
      : $(label);
  }
  return {
    stores,
    storeId,
    load,
    pending: (s) => requests.has(storeId(s)),
    quote,
    source,
  };
})();
