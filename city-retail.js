// Regional retail offers are keyed by both city and chain. Keep the pack and price of the same SKU.
const cityRetail = (() => {
  const built = new Map();
  function entries(city) {
    return typeof cityRetailData === "undefined" ? {} : cityRetailData.cities[city] || {};
  }
  function fresh(shelf) {
    const age = Date.now() - shelf?.checkedAt;
    return age >= -300000 && age < 86400000;
  }
  function id(city, chain) {
    return fresh(entries(city)[chain]) ? city + "/" + chain : null;
  }
  function chains(city) {
    return Object.keys(entries(city)).filter(chain => id(city, chain));
  }
  function shelf(key) {
    if (typeof key !== "string" || !key.includes("/")) return null;
    const [city,chain] = key.split("/");
    const entry = entries(city)[chain];
    if (!fresh(entry)) return null;
    if (!built.has(key)) {
      const products = {};
      for (const [ingredient, [idx,unitPrice]] of Object.entries(entry.products)) {
        const [slug,uid,title,unit,packLabel,size,edibleFraction] = cityRetailData.skus[idx];
        const url = entry.source === "Магнит"
          ? "https://magnit.ru/product/" + slug + "?shopCode=" + encodeURIComponent(entry.branch) + "&shopType=1"
          : "https://eda.yandex.ru/retail/" + entry.brand + "/product/" + slug + "/" + uid + "?placeSlug=" + encodeURIComponent(entry.branch)
            + "&lat=" + entry.location[0] + "&lon=" + entry.location[1];
        products[ingredient] = {
          title, unit, packLabel, unitPrice,
          url,
          ...(unit === "pack" ? {packGrams:size} : {minGrams:size,stepGrams:size,edibleFraction}),
        };
      }
      built.set(key, {...entry, products});
    }
    return built.get(key);
  }
  function recognizes(key) {
    if (typeof key !== "string") return false;
    const [city,chain,...rest] = key.split("/");
    return rest.length === 0 && !!chain && Object.hasOwn(entries(city), chain);
  }
  const localStores = {razdva:"Раз Два", horoshiy:"Хороший"};
  return {id, chains, shelf, recognizes, localStores};
})();
