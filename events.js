function render({ top = false } = {}) {
  const guided = route==="planner" || route==="guided-list";
  document.body.classList.toggle("guided-week",guided);
  if(guided){
    document.body.classList.remove("in-flow", "in-setup");
    clearPerekQuote();
    main.innerHTML='<div id="guided-week"></div>';
    const menuLaunch = (!location.hash || /(?:^#|&)tgWebApp(?:Data|Version|Platform)=/.test(location.hash))
      && new URLSearchParams(location.search).get("section") === "planner";
    const requestedPage = route === "guided-list" ? 15 : location.hash === "#week" || menuLaunch ? 14 : null;
    mountGuidedWeek(main.firstElementChild, requestedPage);
    if(top){window.scrollTo(0,0);main.focus({preventScroll:true});}
    tgBack();
    return;
  }
  rememberMenuView();
  header();
  main.innerHTML =
    route === "coupons" ? couponsPage() : route === "tastes"
      ? discoveryPage()
      : route === "start"
        ? funnelPage()
        : route === "settings"
          ? setupPage()
          : route === "recipes"
            ? recipesPage()
            : route === "list"
              ? groceries()
              : weekPage();
  if (route === "coupons" || route === "week") mountCoupons();
  if (route === "week" || route === "list") {mountQuotes();mountBudgetOffer();}
  else clearPerekQuote();
  if (top) {
    window.scrollTo({ top: 0, behavior: "instant" });
    main.focus({ preventScroll: true });
  }
  tgBack();
}
function restartMenu() {
  const next = { ...freshPlanner(), favorites: data.favorites, quizRun: crypto.randomUUID() };
  try {
    localStorage.setItem(key, JSON.stringify(next));
  } catch {
    notify("Не удалось сбросить меню. Проверьте доступ браузера к хранилищу.");
    return;
  }
  try {
    clearFlowDraft();
    for (const mode of ["family", "personal"]) {
      sessionStorage.removeItem("zastol-quiz-2" + mode);
      sessionStorage.removeItem("kbr-syt-tasting-" + mode);
    }
  } catch {}
  history.replaceState(null, "", "#start");
  location.reload();
}
function changeWeek(delta) {
  pinnedView=true;
  offset = settings().startDate ? Math.max(0,offset+delta) : offset+delta;
  day = currentDay(offset);
  if(history.state?.menuCopy) history.replaceState({...history.state,weekOffset:offset},"",location.href);
  if(data.quizDone && !data.savedWeeks?.[plannedDate()] && protectMenus())persist();
  render();
}
function markFavorite(id) {
  const r = byId(id);
  if (!r) return;
  const saved = fav(r);
  data.favorites = saved
    ? data.favorites.filter((x) => x !== id)
    : [...data.favorites, id];
  if(data.guidedWeek){
    const week=data.guidedWeek;
    week.favorites=week.favorites.filter(item=>item!==id);
    if(!saved){
      week.favorites.push(id);
      week.skipped=week.skipped.filter(item=>item!==id);
    }
  }
  persist();
  render();
  if (sheet.open && openInfo?.kind === "recipe") {
    const sc = sheet.querySelector(".dialog-scroll")?.scrollTop || 0;
    renderSheet();
    sheet.querySelector(".dialog-scroll").scrollTop = sc;
  }
  notify(saved ? "Убрано из избранного" : "Сохранено в избранное");
}
function replaceMeal(id, d, slot, oneDayAnalog = false, preview = null) {
  const recipe = byId(id);
  if (!canPlace(settings(), recipe, slot)) return;
  if (oneDayAnalog ? !dishSimilarity(plan().days[d].meals[slot].r, recipe) : !eligible(settings(), recipe)) return;
  const key="day:"+d+"-"+slot;
  const p=plan(),old=p?.days[d]?.meals[slot];
  if(!old || old.r.id===id || p.days[d].meals.some((m,i)=>i!==slot && m.r.id===id)) {
    notify("Выберите другое блюдо для этого дня.");return;
  }
  const updated=preview||swapOne(weekProfile(),p,{d,slot,from:old.r.id},recipe);
  protectMenus();
  setSavedWeek(updated);
  const record=weekData();
  record.replacements[key]=id;
  if(record.budgetEdits) record.budgetEdits=record.budgetEdits.filter(e=>e.d!==d || e.slot!==slot);
  if (weekData().nutritionSwaps) delete weekData().nutritionSwaps[d+"-"+slot];
  day = d;
  persist();
  const move = route !== "week";
  if (move && history.state?.mealSheet)
    addEventListener("popstate", () => navTo("week"), { once: true });
  else if (move) navTo("week");
  dismissSheet();
  render();
  notify("Меню и список продуктов обновлены");
}
async function copyList() {
  const p=plan(), store=weeklyQuote(p).store;
  const groups = groceryGroups(p)
    .map((g) => ({ ...g, items: g.items.filter(x=>outstandingGrams(weekData(),x.k,x.g)>0) }))
    .filter((g) => g.items.length);
  const str = [
    "Буду это · " + rangeText(),
    ...groups.map(
      (g) =>
        g.label +
        "\n" +
        g.items.map((x) => "□ " + FOOD[x.k][0] + " — " + shoppingAmount(x.k,outstandingGrams(weekData(),x.k,x.g),store)).join("\n"),
    ),
  ].join("\n\n");
  try {
    await navigator.clipboard.writeText(str);
    notify("Список продуктов скопирован");
  } catch {
    const host = document.getElementById("copy-fallback");
    if (!host) return;
    host.innerHTML =
      '<label class="field">Текст для копирования<textarea readonly></textarea></label>';
    const a = host.querySelector("textarea");
    a.value = str;
    a.focus();
    a.select();
  }
}
function makeChoice(el) {
  const k = el.dataset.key,
    value = el.dataset.value,
    detail = Boolean(el.closest("details")?.open);
  if (Array.isArray(draft[k])) {
    const v = k === "cook" ? Number(value) : value;
    draft[k] = draft[k].includes(v)
      ? draft[k].filter((x) => x !== v)
      : [...draft[k], v];
    if (k === "cook") draft.cook.sort((a, b) => a - b);
  } else
    draft[k] = ["activity", "maxMinutes"].includes(k) ? Number(value) : value;
  render();
  if (detail) main.querySelector(".extra")?.setAttribute("open", "");
  main
    .querySelector(
      `[data-action="chip"][data-key="${k}"][data-value="${CSS.escape(value)}"]`,
    )
    ?.focus({ preventScroll: true });
}
function finishSetup() {
  draft.strictTaste = true;
  draft.tasteAnchor ??= weekSeed(0);
  const hint=selectionHint(selectedCounts(tastePool(draft),draft.votes));
  if (hint) {
    document.getElementById("setup-error").textContent = hint;
    return;
  }
  if (draft.mode === "personal")
    draft.plainPortion = draft.targetMode === "portion";
  const old=data[draft.mode];
  const portionsChanged=portionFieldsToSave.some(k=>JSON.stringify(old[k])!==JSON.stringify(draft[k]));
  protectMenus();
  data.quizDone = true;
  data.mode = draft.mode;
  if(old.fromQuiz || Object.keys(data.weeks).some(key=>key.startsWith(draft.mode+"/"))) protectMenus();
  if(data.savedWeeks?.[plannedDate()]){
    if(draft.budget!==spendingProfile().budget)weekData().budgetLimit=draft.budget;
    draft.budget=old.budget;
    draft.budgetChosen=old.budgetChosen;
  }
  useStockForPlanning(draft,weekSeed(),weekData().pantry);
  if(portionsChanged)protectPortionPolicies();
  data[draft.mode] = structuredClone(draft);
  clearDiscovery(draft.mode);
  for (const [week, record] of Object.entries(data.weeks)) {
    if (!week.startsWith(draft.mode + "/") || data.savedWeeks?.[week]) continue;
    for (const [cell, id] of Object.entries(record.replacements)) {
      const oneDay = cell.startsWith("day:");
      const [start, slot] = cell.replace(/^day:/, "").split("-").map(Number);
      if (
        (!oneDay && groupStart(draft, start) !== start) ||
        !(oneDay ? manualCandidate(draft, byId(id), slot) : candidates(draft, slot).some(r=>r.id===id))
      )
        delete record.replacements[cell];
    }
  }

  draft = null;
  persist();
  miniStats.built();
  navTo("week");
  notify(portionsChanged?"Новые порции сохранены для будущих меню":"Настройки сохранены");
}
function syncDraft(el) {
  if (!draft || !el.dataset.field || !el.validity.valid || !el.value) return;
  draft[el.dataset.field] = Number(el.value);
  if(el.dataset.field==="budget") draft.budgetChosen=true;
  const box = document.getElementById("draft-energy");
  if (box) box.innerHTML = energyInfo();
}
document.addEventListener("click", (e) => {
  const btn = e.target.closest("button[data-action]");
  if (!btn || btn.disabled) return;
  const { action, day: d, slot, id, value } = btn.dataset;
  if(action.startsWith("copy-")) {void handleCopyAction(action);return;}
  if (
    handleSweetAction(action,btn) ||
    handleTasteAction(action, btn) ||
    handleFlowAction(action, value, btn) ||
    handleShopAction(action, value, btn)
  )
    return;
  switch (action) {
    case "resume-draft":
      if(route==="start" && resumeDraft){resumeDraft=false;rememberFlow();render({top:true});}
      break;
    case "carry-use":
    case "carry-edit": {
      if(btn.dataset.week!==weekKey() || !FOOD[id])break;
      const offer=carrySuggestion(id);
      if(!offer)break;
      if(action==="carry-edit")openSheet({kind:"carry",id,offer,date:weekKey()});
      else if(!offer.unknown && (offer.review || !Object.hasOwn(weekData().pantry,id)))acceptCarry(id,weekKey(),offer.date,offer.available,"linked");
      break;
    }
    case "purchase-edit":
      if(weekData().cart?.[id])openSheet({kind:"purchase",id});break;
    case "stock":
      if(FOOD[id])openSheet({kind:"stock",id});break;
    case "shopping-mode":
      data.shoppingMode=value; persist(); render(); break;
    case "dessert-open":
      openSheet({kind:"dessert"}); break;
    case "dessert-pick":
      setDayDessert(id); break;
    case "dessert-remove":
      setDayDessert(null); break;
    case "nutrition-swap-preview": {
      const p=plan(), offer=dayNutritionOffer(p,day);
      if(offer) openSheet({kind:"nutrition-swap",offer,plan:p,week:weekKey()});
      break;
    }
    case "nutrition-swap-apply":
      confirmNutritionSwap();
      break;
    case "portion-edit":
      if(portionCount(weekProfile()))openSheet({kind:"portion-edit",off:offset,date:plannedDate()});break;
    case "future-portions":
      if(portionCount(settings()))openSheet({kind:"portion-edit",future:true});break;
    case "portion-off":
      if(openInfo?.future)saveFutureGoals(null);break;
    case "portion-apply": confirmWeekPortions();break;
    case "budget-edit":
      openSheet({kind:"budget-edit",value:hasBudget(spendingProfile())?spendingProfile().budget:null,priceCity:currentPriceCity()});break;
    case "budget-apply":
      applyBudgetOffer();break;
    case "budget-keep":
    case "budget-review":
      if(budgetSuggestion) {budgetSuggestion.kept=action==="budget-keep";mountBudgetOffer();}
      break;
    case "budget-preset": {
      const field=btn.closest(".budget-fields").querySelector("input");
      field.value=value;field.dispatchEvent(new Event("input",{bubbles:true}));break;
    }
    case "choose-directory-city": {
      const field=btn.closest("[data-custom-price-city]").querySelector("input");
      field.value=value;
      field.focus();
      field.dispatchEvent(new Event("input",{bubbles:true}));
      break;
    }
    case "restart-menu":
      openSheet({kind: "restart"});
      break;
    case "confirm-restart":
      restartMenu();
      break;
    case "like-recipe": {
      const recipe = byId(id);
      if (!recipe || !allowed(settings(), recipe) || !fitsCuisines(settings(), recipe)) break;
      protectMenus();
      settings().votes[id] = 1;
      clearDiscovery(data.mode);
      persist();
      render();
      renderSheet();
      notify("Вкус сохранён для новых недель");
      break;
    }
    case "discover":
      if (sheet.open) {
        dismissSheet(false);
        history.replaceState(null, "", location.href);
      }
      discovery = null;
      navTo("tastes");
      break;
    case "save-tastes":
      saveDiscovery();
      break;
    case "jump-week":
      changeWeek(Number(value) - offset);
      if(openInfo?.kind==="all-week") renderSheet();
      break;
    case "settings":
      if (sheet.open) {
        dismissSheet(false);
        history.replaceState(null, "", location.href);
      }
      startDraft();
      navTo("settings");
      break;
    case "week":
    case "list":
    case "recipes":
      navTo(action);
      break;
    case "day":
      pinnedView=true;day = Number(d);
      render();
      break;
    case "prev":
      changeWeek(-1);
      break;
    case "next":
      changeWeek(1);
      break;
    case "thisweek":
      changeWeek(openingWeek(settings())-offset);
      break;
    case "recipe":
      openSheet({
        kind: "recipe",
        id,
        slot: slot == null ? null : Number(slot),
        batch: false,
      });
      break;
    case "heart":
      markFavorite(id);
      break;
    case "swap":
      openSheet({ kind: "swap", slot: Number(slot) });
      break;
    case "choose-swap": {
      const p=plan(),cell=Number(slot),old=p.days[day].meals[cell].r;
      const next=swapOne(weekProfile(),p,{d:day,slot:cell,from:old.id},byId(id));
      if(next)openSheet({kind:"manual-preview",id,day,slot:cell,p,date:weekKey(),next});
      break;
    }
    case "manual-apply": {
      const i=openInfo;
      if(i?.kind==="manual-preview" && i.p===plan() && i.date===weekKey() && i.day===day)
        replaceMeal(i.id,i.day,i.slot,true);
      break;
    }
    case "place":
      openSheet({
        kind: "place",
        id,
        day,
        slot: placementSlots(byId(id))[0],
      });
      break;
    case "place-day":
      openInfo.day = Number(d);
      renderSheet();
      break;
    case "place-slot":
      openInfo.slot = Number(slot);
      renderSheet();
      break;
    case "confirm-place":
      replaceMeal(openInfo.id, openInfo.day, openInfo.slot);
      break;
    case "batch":
      openInfo.batch = value === "all";
      renderSheet();
      break;
    case "taste-cuisines": {
      const {profile, votes} = tasteContext();
      openSheet({kind: "taste-cuisines", selection: [...(profile.cuisines || [])], available: RECIPES.filter(r => allowed(profile, r)), votes});
      break;
    }
    case "taste-cuisines-clear":
      if (openInfo?.kind === "taste-cuisines") {
        openInfo.selection = [];
        sheet.querySelectorAll("[data-taste-cuisine]").forEach(input => { input.checked = false; });
        updateCuisineSummary();
      }
      break;
    case "taste-cuisines-apply":
      if (openInfo?.kind === "taste-cuisines") {
        const ctx = tasteContext();
        const target = route === "settings" ? draft : ctx.state;
        const selection = openInfo.selection;
        const previous = ctx.profile.cuisines || [];
        if (selection.length !== previous.length || selection.some(key => !previous.includes(key))) {
          target.cuisines = [...selection];
          ctx.state.deck = null;
          persistTasting();
        }
        dismissSheet();
        render();
        main.querySelector('[data-action="taste-cuisines"]')?.focus({preventScroll: true});
      }
      break;
    case "close":
      dismissSheet();
      break;
    case "all-week":
      openSheet({ kind: "all-week" });
      break;
    case "overview-day":
      day = Number(d);
      dismissSheet();
      render();
      break;
    case "prep-open-date":
      day=Number(d);
      render();
      openSheet({kind:"prep-day"});
      break;
    case "reminders":
      openSheet({kind:"reminders",flags:0});
      break;
    case "reminder-send":
      sendReminderPlan();
      break;
    case "reminder-copy": {
      const field=sheet.querySelector(".reminder-command");
      try {navigator.clipboard.writeText(field.value).then(()=>notify("Команда скопирована"),()=>field.select());}
      catch {field.select();}
      break;
    }
    case "prep-preview": {
      const offer=batchCandidates(plan(),prepWeek()).find(x=>x.d===Number(d) && x.slot===Number(slot));
      if(offer)openSheet({kind:"prep-offer",...offer,date:weekKey()});break;
    }
    case "prep-apply": {
      const i=openInfo;
      if(i?.kind!=="prep-offer" || i.week!==plan() || i.date!==weekKey())break;
      const actual=advanceCookingTime(i.next,i.d,i.slot);
      if(!actual || actual.cook!==i.timing.cook || actual.storage!==i.timing.storage){
        openSheet({kind:"prep"});notify("План готовки изменился. Посмотрите доступные даты.");break;
      }
      replaceMeal(i.r.id,i.d,i.slot,false,i.next);break;
    }
    case "prep-day":
      openSheet({kind:"prep-day"});
      break;
    case "prep-recipe":
      openSheet({kind:"recipe",id,prepId:id});
      break;
    case "prep":
      openSheet({ kind: "prep" });
      break;
    case "nutrition":
      openSheet({ kind: "nutrition" });
      break;
    case "copy":
      void copyList();
      break;
    case "more-recipes": {
      const firstNew = libraryLimit;
      libraryLimit += 36;
      const results = document.getElementById("library-results");
      results.innerHTML = libraryResults();
      results.querySelectorAll(".photolink")[firstNew]?.focus({preventScroll:true});
      break;
    }
    case "book-meal":
      bookFilters={...bookFilters,meal:value}; libraryLimit=36; render();
      main.querySelector('[data-action="book-meal"][aria-pressed="true"]').focus({preventScroll:true});
      break;
    case "book-filters":
      openSheet({kind:"book-filters",selection:{...bookFilters}});
      break;
    case "book-option": {
      if(openInfo?.kind!=="book-filters") break;
      const group=btn.dataset.key;
      openInfo.selection[group]=value;
      for(const el of btn.parentElement.querySelectorAll("button")) el.setAttribute("aria-pressed",String(el===btn));
      refreshBookDraft(openInfo.selection);
      break;
    }
    case "book-reset-draft":
      if(openInfo?.kind==="book-filters") {
        openInfo.selection={...bookDefaults,meal:openInfo.selection.meal};
        renderSheet();
        sheet.querySelector('[data-action="book-reset-draft"]').focus({preventScroll:true});
      }
      break;
    case "book-apply":
      if(openInfo?.kind!=="book-filters") break;
      bookFilters={...openInfo.selection}; libraryLimit=36; dismissSheet(); render();
      main.querySelector('[data-action="book-filters"]').focus({preventScroll:true});
      break;
    case "book-remove":
      bookFilters={...bookFilters,[value]:bookDefaults[value]}; libraryLimit=36; render();
      main.querySelector('[data-action="book-filters"]').focus({preventScroll:true});
      break;
    case "clear-search":
      bookFilters={...bookDefaults}; search=""; libraryLimit=36; render();
      main.querySelector("#recipe-search").focus({preventScroll:true});
      break;
    case "chip":
      makeChoice(btn);
      break;
    case "draft-mode":
      if (draft.mode !== value) {
        draft = structuredClone(data[value]);
        settingsTasting = null;
        render();
      }
      break;
    case "counter": {
      const k = btn.dataset.key;
      draft[k] = Math.max(
        k === "adults" ? 1 : 0,
        Math.min(k === "adults" ? 12 : 8, draft[k] + Number(btn.dataset.delta)),
      );
      render();
      break;
    }
    case "exit-setup":
      draft = null;
      navTo("week");
      break;
    case "prev-step":
      step--;
      render({ top: true });
      break;
  }
});
main.addEventListener("submit", (e) => {
  if (e.target.id === "flow-form") {
    e.preventDefault();
    submitFlow();
    return;
  }
  if (e.target.id !== "setup-form") return;
  e.preventDefault();
  if (step === 3 && !draft.cook.length) {
    document.getElementById("setup-error").textContent =
      "Выберите хотя бы один день готовки.";
    return;
  }
  if (step === 3) draft.budgetChosen = true;
  if (step === 4) finishSetup();
  else {
    step++;
    render({ top: true });
  }
});
sheet.addEventListener("change", e=>{
  if(e.target.hasAttribute("data-menu-copy-file")) {void readMenuCopyFile(e.target);return;}
  if (e.target.hasAttribute("data-reminder-flag") && openInfo?.kind==="reminders") {
    const flag=Number(e.target.dataset.reminderFlag);
    openInfo.flags=e.target.checked?openInfo.flags|flag:openInfo.flags&~flag;
    delete openInfo.command;
    renderSheet();
    sheet.querySelector('[data-reminder-flag="'+flag+'"]').focus({preventScroll:true});
    return;
  }
  if (e.target.hasAttribute("data-prep-done") && openInfo?.kind==="prep-day") {
    const record=weekData(), tasks=prepWeek()?.[day];
    if (!tasks) return;
    record.prepDone ||= {};
    if (e.target.checked) record.prepDone[day]=prepSignature(tasks);
    else delete record.prepDone[day];
    persist();
    render();renderSheet();
    return;
  }
  if (openInfo?.kind === "taste-cuisines" && e.target.hasAttribute("data-taste-cuisine")) {
    openInfo.selection = toggleValue(openInfo.selection, e.target.value);
    updateCuisineSummary();
    return;
  }
  if(e.target.id!=="book-cuisine" || openInfo?.kind!=="book-filters") return;
  openInfo.selection.cuisine=e.target.value;
  sheet.querySelector("[data-book-flag]").innerHTML=cuisineFlag(e.target.value);
  refreshBookDraft(openInfo.selection);
});
sheet.addEventListener("input",e=>{
  if (e.target.id === "taste-cuisine-search") {
    const query = e.target.value.trim().toLocaleLowerCase("ru");
    let visible = 0;
    for (const row of sheet.querySelectorAll(".cuisine-list label")) {
      row.hidden = !row.textContent.toLocaleLowerCase("ru").includes(query);
      if (!row.hidden) visible++;
    }
    sheet.querySelector(".cuisine-no-match").hidden = visible > 0;
    return;
  }
  const {nutrient,bound}=e.target.dataset;
  if(!nutrient || openInfo?.kind!=="book-filters") return;
  const selection=openInfo.selection;
  selection[nutrient]={...selection[nutrient],[bound]:e.target.value.trim()};
  refreshBookDraft(selection);
});
sheet.addEventListener("submit",e=>{
  if(e.target.id==="purchase-form"){
    e.preventDefault();
    const k=e.target.dataset.key,w=weekData(),old=w.purchases?.[k],qty=Number(e.target.elements.qty.value);
    if(!w.cart?.[k] || !e.target.reportValidity() || !(qty>0))return;
    const store=old?.store??weeklyQuote(plan()).store;
    const entered=qty*stockUnit(k).grams,own=cataloguePurchase(k,entered,store),row=own||estimatedPurchase(k,entered,store);
    const byWeight=old?.weightSale??row.weightSale;
    const grams=byWeight?qty*(old?old.grams/old.weight:row.edibleGrams/row.orderGrams):entered;
    const cents=byWeight?Math.round(qty*(old?old.cents/old.weight:row.cents/row.orderGrams)):row.cents;
    w.prepReceipts??={...w.cart};
    (w.purchases||={})[k]={grams,weight:byWeight?qty:grams,cents,store,source:old?.source||priceOrigin(row,store,!!own),
      weightSale:byWeight,label:byWeight?qty+" г":weeklyNeed(k,grams)};
    w.cart[k]=grams;(w.paidStock||={})[k]=grams;
    refreshCarriedStock(k);
    persist();dismissSheet();render();return;
  }
  if(e.target.id==="stock-form"){
    e.preventDefault();
    const k=e.target.dataset.key,value=Number(e.target.elements.stock.value);
    if(!FOOD[k] || !Number.isFinite(value) || value<0 || !e.target.reportValidity())return;
    if(weekData().pantryBeforeCheck)delete weekData().pantryBeforeCheck[k];
    const w=weekData(),grams=Math.round(value*stockUnit(k).grams*100)/100;
    if(w.carryFrom?.[k])setOpeningStock(w,k,w.carryFrom[k],grams,"manual");
    else w.pantry[k]=grams;
    refreshCarriedStock(k);
    persist();dismissSheet();render();notify("Остаток сохранён. Список покупок обновлён.");return;
  }
  if(e.target.id!=="budget-form")return;
  e.preventDefault(); const n=Number(e.target.elements["weekly-budget"].value);
  if(!budgetRange(n))return;
  const fields=e.target.elements;
  const priceCity=normalizePriceCity({id:fields["price-city"].value,name:fields["price-city-name"].value});
  protectMenus();
  weekData().budgetLimit=n;
  settings().priceCity=priceCity;
  persist();dismissSheet();render();
  notify(priceEnglish()?"Budget and city saved":"Бюджет и город сохранены");
});
function refreshCityShopPicker(form,city) {
  const wrapper=form.querySelector("[data-flow-stores]");
  wrapper.hidden=!hasCityShops(city);
  wrapper.querySelector(".shop-list").outerHTML=shopPicker(getFlow().stores,"flow-store",city);
}
document.addEventListener("change",e=>{
  if(e.target.name!=="price-city") return;
  const box=e.target.closest(".budget-fields");
  const custom=box.querySelector("[data-custom-price-city]");
  const name=custom.querySelector("input");
  const id=e.target.value;
  const city={id,...(id==="other" && {name:name.value})};
  custom.hidden=id!=="other";
  name.disabled=custom.hidden;
  const selected=normalizePriceCity(city);
  box.querySelector("[data-price-city-source]").textContent=priceCityHint(selected);
  if(!custom.hidden) updateCitySuggestions(box,name.value);
  const form=box.closest("#flow-form");
  if(form){
    refreshCityShopPicker(form,selected);
    getFlow().priceCity=city;
    rememberFlow();
  }else if(openInfo?.kind==="budget-edit") openInfo.priceCity=city;
});
document.addEventListener("input",e=>{
  if(e.target.name==="price-city-name"){
    const city=normalizePriceCity({id:"other",name:e.target.value});
    const box=e.target.closest(".budget-fields");
    box.querySelector("[data-price-city-source]").textContent=priceCityHint(city);
    updateCitySuggestions(box,e.target.value);
    const form=box.closest("#flow-form");
    if(form){
      refreshCityShopPicker(form,city);
      getFlow().priceCity.name=e.target.value;
      rememberFlow();
    }else if(openInfo?.kind==="budget-edit") openInfo.priceCity.name=e.target.value;
    return;
  }
  if(e.target.name!=="weekly-budget")return;
  const box=e.target.closest(".budget-fields"),n=e.target.value===""?null:Number(e.target.value);
  const isFlow=!!box.closest("#flow-form");
  if(isFlow){getFlow().budget=n;rememberFlow();}else if(openInfo?.kind==="budget-edit"){openInfo.value=n;}
  box.querySelector("[data-budget-day]").textContent=budgetDaily(n,isFlow?flowPortions(getFlow()):servings(weekProfile()));
  for(const pick of box.querySelectorAll("[data-action=budget-preset]"))pick.setAttribute("aria-pressed",String(Number(pick.dataset.value)===n));
});
main.addEventListener("input", (e) => {
  const field = e.target.name?.match(/^goal-([01])-([0-3])-([01])$/);
  if (field && e.target.closest("#flow-form")) {
    const [,person,metric,bound] = field;
    flowGoalDraft(getFlow()).rows[person][metric][bound] = e.target.value;
    main.querySelector("#flow-error").textContent = "";
    rememberFlow();
    return;
  }
  if (e.target.id === "recipe-search") {
    search = e.target.value;
    updateBookResults();
  } else syncDraft(e.target);
});
main.addEventListener("toggle", e => {
  if (!e.target.matches(".flow-goals") || !main.contains(e.target)) return;
  flowGoalDraft(getFlow()).open = e.target.open;
  rememberFlow();
}, true);
main.addEventListener("invalid", e => {
  const panel = e.target.closest(".flow-goals");
  if (panel) panel.open = true;
}, true);
main.addEventListener("change", (e) => {
  if (e.target.matches("[data-goal-ranges]")) {
    const draft = flowGoalDraft(getFlow());
    draft.ranges = e.target.checked;
    draft.open = true;
    rememberFlow();
    render();
    main.querySelector("[data-goal-ranges]").focus({preventScroll:true});
    return;
  }
  const cartKey=e.target.dataset.cart;
  if(cartKey){
    const w=weekData(); w.cart ||= {};
    if(e.target.checked){
      addPurchase(cartKey);
    }else {delete w.cart[cartKey];if(w.prepReceipts)delete w.prepReceipts[cartKey];if(w.purchases)delete w.purchases[cartKey];if(w.paidStock)delete w.paidStock[cartKey];}
    refreshCarriedStock(cartKey);
    persist(); render(); return;
  }
  if (!e.target.dataset.pantry) return;
  const k = e.target.dataset.pantry;
  const w=weekData();
  if(e.target.checked){
    (w.pantryBeforeCheck||={})[k]=w.pantry[k]??null;
    w.pantry[k]=neededGrams(shoppingCounts(plan())[k]||0);
  }else if(!Object.hasOwn(w.pantryBeforeCheck||{},k) && Object.hasOwn(w.pantry,k)){
    e.target.checked=true;
    openSheet({kind:"stock",id:k});
    return;
  }else{
    const previous=w.pantryBeforeCheck?.[k];
    if(previous==null)delete w.pantry[k];else w.pantry[k]=previous;
    if(w.pantryBeforeCheck)delete w.pantryBeforeCheck[k];
  }
  refreshCarriedStock(k);
  persist();
  render();
  main.querySelector(`[data-pantry="${k}"]`)?.focus({ preventScroll: true });
});
sheet.addEventListener("cancel", (e) => {
  e.preventDefault();
  dismissSheet();
});
sheet.addEventListener("click", (e) => {
  if (e.target === sheet) {
    const b = sheet.getBoundingClientRect();
    if (
      e.clientX < b.left ||
      e.clientX > b.right ||
      e.clientY < b.top ||
      e.clientY > b.bottom
    )
      dismissSheet();
  }
});
addEventListener("storage", event => {
  if (event.key !== key || !event.newValue) return;
  const latest = loadData();
  if (latest.quizDone && !data.quizDone) { location.reload(); return; }
  if (latest.quizRun===data.quizRun) { location.reload(); return; }
  if (latest.quizRun !== data.quizRun) {
    history.replaceState(null, "", "#start");
    location.reload();
  }
});
addEventListener("popstate", () => {
  if (sheet.open && !history.state?.mealSheet) dismissSheet(false);
  if (location.hash === "#classic-start" && !data.quizDone && history.state?.foodQuiz && history.state.snapshot && history.state.snapshot.run === data.quizRun) {
    if (route === "start" && flow?.stage === history.state.snapshot.stage) {
      // Returning from the cuisine picker keeps the same card, keyboard focus and scroll.
      rememberFlow();
      return;
    }
    flow = restoreFlow({
      ...(flow && flow.stage >= 0
        ? flow
        : structuredClone(history.state.snapshot)),
      stage: history.state.snapshot.stage,
    });
    route = "start";
    rememberFlow();
    render({ top: true });
  }
});
addEventListener("hashchange", () => {
  const next = readRoute();
  if (next !== route) {
    if (["recipes", "coupons"].includes(next)) main.firstElementChild?.remember?.();
    if (sheet.open) dismissSheet(false);
    if (next !== "settings") draft = null;
    route = next;
    if(data.quizDone && savedSections.includes(next))pinnedView=true;
    render({ top: true });
  }
});
function appBack() {
  if (sheet.open) {
    dismissSheet();
    return;
  }
  if(route==="planner" || route==="guided-list"){main.firstElementChild?.goBack();return;}
  if (route === "start" && getFlow().stage > 0) {
    previousFlowStep();
    return;
  }
  if (route === "settings" && step > 1) {
    step--;
    render({ top: true });
    return;
  }
  navTo(primaryMenuRoute());
}
function tgBack() {
  const t = window.Telegram?.WebApp;
  if (!document.body.classList.contains("telegram-mini") || !t?.isVersionAtLeast("6.1")) return;
  t.BackButton?.offClick(appBack);
  t.BackButton?.onClick(appBack);
  if (
    sheet.open ||
    (route === "planner" || route === "guided-list"
      ? main.firstElementChild?.canGoBack
      : route !== "week" && (route !== "start" || getFlow().stage > 0))
  )
    t.BackButton?.show();
  else t.BackButton?.hide();
}
function bindTelegram() {
  const t = window.Telegram?.WebApp;
  if (!t || !(t.initData || (t.platform && t.platform !== "unknown"))) return;
  document.body.classList.add("telegram-mini");
  t.ready();
  miniStats.opened();
  t.expand();
  if (t.isVersionAtLeast("6.9")) {
    t.setHeaderColor("#fafbf7");
    t.setBackgroundColor("#fafbf7");
  }
  if (t.isVersionAtLeast("7.10")) t.setBottomBarColor("#fafbf7");
  tgBack();
}
route = restoreMenuView(readRoute());
const legacy = location.hash.match(/^#(family|personal)\/(week|[123])$/);
if (legacy) {
  data.mode = legacy[1];
  if (route === "settings") {
    startDraft();
    step = Number(legacy[2]);
  }
}
if(data.quizDone && protectMenus())persist({migration:true});
render();
bindTelegram();
if(data.quizDone && new URLSearchParams(location.search).get("section")==="reminders" && plan()) openSheet({kind:"reminders",flags:0});
