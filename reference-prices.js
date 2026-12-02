function referenceLine(item, store) {
  const offer = storeShelf(store)?.products[item.key];
  if (!offer) return { ...item, status: "unknown" };
  return priceLine(item, store, {offer});
}
function referenceEstimate(items, store) {
  const rows = items.map(item => referenceLine(item, store));
  const priced = rows.filter((row) => Number.isFinite(row.cents));
  const cents = priced.reduce((sum, row) => sum + row.cents, 0);
  return { rows, cents, count: priced.length, sum: priced.length ? "≈ " + money(cents / 100) : "Нет цен" };
}
function referenceRow(row,store) {
  if (!row.quantity) return rowHTML(row);
  const offer = row.o;
  const rate = rubles(offer.unitPrice) + (offer.unit === "kg" ? " / кг" : " / уп.");
  const need = row.key === "egg" ? " · для меню " + Math.ceil(row.g / 50) + " шт." : "";
  return `<li><div><b>${$(FOOD[row.key][0])}</b><small>${$(row.quantity + need)}</small><small>${$(storePriceNote(store,row))}</small><small><a href="${$(offer.url)}" target="_blank" rel="noopener noreferrer">${$(offer.title)}</a></small>${offer.note ? "<small>" + $(offer.note) + "</small>" : ""}</div><div class="price-numbers"><strong>${money(row.cents / 100)}</strong><small>${rate}</small></div></li>`;
}
function referenceMarket(items, mini, open, store) {
  if (store === "perekrestok" && perekEnabled && perekAddress && perekResult?.complete && perekResult.expiresAt > Date.now())
    return perekBasketPanel(items, mini, open);
  const shelf = storeShelf(store);
  const { name, address, checkedOn } = shelf;
  const date = new Intl.DateTimeFormat("ru-RU", {
    day: "numeric", month: "long", year: "numeric", timeZone: "UTC",
  }).format(new Date(checkedOn + "T00:00:00Z"));
  const q = referenceEstimate(items, store);
  const full = budgetScorer({stores:[store],priceCity:{id:store.includes("/")?store.split("/")[0]:"moscow"}})(Object.fromEntries(items.map(({key,g})=>[key,g])));
  const total = "≈ "+money(full.cents/100);
  const source = $(shelf.city) + " · " + $(shelf.source) + " · проверено " + date;
  const averaged = full.city + (full.local || 0) + (full.regional || 0) + (full.national || 0);
  const estimated = full.count - full.known - full.benchmark - averaged;
  const count = ["Цена магазина: "+full.known, averaged && "средние цены: "+averaged,
    full.benchmark && "другая витрина: "+full.benchmark, estimated && "базовая оценка: "+estimated].filter(Boolean).join(" · ");
  const partner = store === "perekrestok" && perekEnabled ? perekBasketPanel(items, mini, false) : "";
  if (mini) return `<div class="reference-week"><div><strong>${$(name)}</strong><small>${count}</small></div><b>${total}</b><small class="reference-place">${source}</small></div>${partner}`;
  return `<details class="price-market reference-market" data-store="${store}" ${open ? "open" : ""}><summary><div><strong>${$(name)}</strong><small>${source}</small></div><div class="price-numbers"><b>${total}</b><small>${count}</small></div></summary><p>Филиал — ${$(address)}. Считаем по ценам витрины «${$(shelf.source)}» за целые упаковки и вес с учётом шага заказа. Остальные позиции входят в итог по примерным ценам. Доставка отдельно.</p><ul class="price-rows">${q.rows.map(row=>Number.isFinite(row.cents) && !row.expired ? referenceRow(row,store) : estimatedRow(row,store)).join("")}</ul></details>${partner}`;
}
