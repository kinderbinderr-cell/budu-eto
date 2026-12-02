function mountGuidedWeek(host, requestedPage) {
  const root = host.attachShadow({ mode: "open" });
  root.innerHTML =
    '<link rel="stylesheet" href="week/week.css?v=bottom-sections-1"><div class="shell"><header></header><main tabindex="-1"></main><div class="section-links"><a data-classic href="#' +
    (data.quizDone ? "saved-week" : "classic-start") +
    '">' +
    (data.quizDone ? "Мои прежние недели" : "Другие варианты меню") +
    "</a></div><footer></footer></div>";
  const {
    catalog,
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
  } = weeklyEngine;
  const stores = weeklyPrices.stores;
  const profile = settings();
  const previous = data.quizDone
    ? {
        adults: profile.mode === "personal" ? 1 : profile.adults,
        kids: profile.mode === "personal" ? 0 : profile.small,
        childSize: "1/2",
        diet: profile.diet,
        allergens: (profile.exclude || []).filter((id) =>
          availableTags.includes(id),
        ),
        dislikes: (profile.exclude || []).filter(
          (id) => Object.hasOwn(FOOD, id) && !availableTags.includes(id),
        ),
        gear: [...profile.equipment],
        budget: Math.max(
          500,
          Math.min(50000, profile.budget || initial.budget),
        ),
        city:
          profile.priceCity?.id in priceCities &&
          profile.priceCity.id !== "other"
            ? profile.priceCity.id
            : "russia",
        skipped: Object.keys(profile.votes || {}).filter(
          (id) => profile.votes[id] === -1,
        ),
      }
    : {};
  const s = Object.assign(
    JSON.parse(JSON.stringify(initial)),
    previous,
    data.guidedWeek,
  );
  s.active = true;
  const votes = Object.entries(profile.votes || {})
    .filter(([, vote]) => vote === 1)
    .map(([id]) => id);
  s.favorites = [
    ...new Set(
      data.guidedWeek ? s.favorites : [...(data.favorites || []), ...votes],
    ),
  ];
  s.skipped = s.skipped.filter((id) => !s.favorites.includes(id));
  root.querySelector("[data-classic]").addEventListener("click", () => {
    s.active = false;
    save();
  });
  if (s.page === 13) s.page = 14;
  if (requestedPage && s.page >= 14) s.page = requestedPage;
  function selectOptions(entries, value) {
    return entries.map(([id, label]) =>
      '<option value="' + $(id) + '"' + (id === value ? " selected" : "") + ">" + $(label) + "</option>",
    ).join("");
  }
  function citySelect() {
    const cities = Object.entries(priceCities)
      .filter(([id]) => id !== "other")
      .map(([id, names]) => [id, names[0]]);
    return '<label class="control">Город для расчёта<select id="week-city">' +
      selectOptions(cities, s.city) + "</select></label>";
  }
  function storeScreen() {
    const shelf = weeklyPrices.storeId(s);
    const outlet =
      s.store === "magnit" && s.city === "moscow"
        ? '<label class="control">Магазин<select id="week-outlet">' +
          selectOptions([
            ...(storeShelf("eda_magnit") ? [["eda_magnit", "Яндекс Еда · " + storeShelf("eda_magnit").address]] : []),
            ...Object.entries(shopLocations)
          ], shelf) +
          "</select></label>"
        : "";
    const caption = s.city === "moscow" && s.store === "tvoydom"
      ? "Собственная онлайн-витрина Твоего Дома. Московский каталог Яндекс Еды пока не подтверждён."
      : s.city === "moscow" && s.store === "svetofor"
      ? "Московский каталог Яндекс Еды пока не подтверждён. Для расчёта используем средние цены и оценки."
      : shelf ? shopCaption(shelf) + (storeShelf(shelf)?.source === "Магнит" ? ". На сайте Магнита выберите этот филиал, чтобы увидеть его цены." : "")
      : priceCityHint({id: s.city}) + ". Для продуктов без наблюдений используем доступную оценку.";
    return (
      citySelect() +
      '<div class="tilegrid stores">' +
      Object.entries(stores)
        .filter(([id]) => !Object.hasOwn(cityRetail.localStores,id) || s.store === id || weeklyPrices.storeId({...s,store:id}))
        .sort(([a],[b]) => s.city === "moscow" ? 0 : Number(!!weeklyPrices.storeId({...s,store:b})) - Number(!!weeklyPrices.storeId({...s,store:a})))
        .map(([v, title]) =>
          tile(
            "single",
            "store." + v,
            title,
            v === s.store,
            s.city === "moscow" && !Object.hasOwn(cityRetail.localStores,v) ? "" : weeklyPrices.storeId({...s,store:v}) ? "Цены филиала" : "Средние и оценки",
            (["globus", "tvoydom"].includes(v) || Object.hasOwn(cityRetail.localStores,v))
              ? fig("bag")
              : '<img alt="" src="week/stores/' + v + '.png">',
            "store",
          ),
        )
        .join("") +
      "</div>" +
      outlet +
      (s.store ? note($(caption)) : "")
    );
  }
  ("use strict");
  const kitchenOptions = [
    ["hob", "Плита", "Сковорода и кастрюля", "hob"],
    ["oven", "Духовка", "Запеканки и выпечка", "oven"],
    ["multicooker", "Мультиварка", "Каши, плов и чечевица", "pot"],
    ["microwave", "Микроволновка", "Порционные каши", "clock"],
    ["toaster", "Тостер", "Подсушить хлеб для тостов", "sun"],
    ["blender", "Блендер", "Яблочно-творожный мусс", "fork"],
    ["grill", "Электрогриль", "Горячие тосты с томатами или фасолью", "fire"],
    ["press", "Сэндвичница", "Горячий хлеб для тостов", "hob"],
  ];
  const dietOptions = [
    ["all", "Ем всё", "Все типы блюд", "fork"],
    ["veget", "Вегетарианское", "Без мяса и рыбы", "leaf"],
    ["vegan", "Растительное", "Без продуктов животного происхождения", "leaf"],
    ["pesc", "С рыбой", "Без мяса и птицы", "fork"],
    ["poultry", "Без красного мяса", "Птица, рыба и овощные блюда", "fork"],
    ["noMilk", "Без молочного", "Убираем молочные ингредиенты", "sliders"],
    ["noGluten", "Без глютена", "По меткам ингредиентов", "sliders"],
    ["protein", "Больше белка", "От 16 г на полную порцию", "fire"],
    ["med", "Средиземноморские кухни", "Греция, Италия и соседи", "leaf"],
    ["domestic", "Домашняя кухня", "Повседневные и русские рецепты", "pot"],
  ];
  const styleOptions = [
    ["home", "Разнообразно", "Разные блюда в течение недели", "fork"],
    ["quick", "Быстро и просто", "Сначала самые быстрые рецепты", "clock"],
    ["batch", "Готовлю впрок", "Одно меню на два дня", "week"],
    ["hands", "В духовке", "Чаще выбирать запечённое", "oven"],
    ["fresh", "Свежее и лёгкое", "Сначала блюда без нагрева", "leaf"],
    ["family", "Любимая классика", "Знакомая домашняя кухня", "pot"],
    [
      "fiber",
      "Больше овощей и круп",
      "Чаще брать блюда с овощами и бобовыми",
      "leaf",
    ],
    ["world", "Как в путешествии", "Больше блюд разных стран", "book"],
  ];
  const foodGroups = [
    "Овощи и фрукты",
    "Мясо, рыба и яйца",
    "Молочные",
    "Бакалея",
  ];
  const baseGroups = [
    "apple banana potato carrot tomato cucumber cabbage zucchini onion tomato paste dill raspberry basil mushroom parsley pumpkin lemon garlic",
    "chicken fish salmon egg",
    "curd yogurt milk butter",
  ].map((str) => str.split(" "));
  function groupOf(k) {
    const base = baseGroups.findIndex((g) => g.includes(k));
    return catalog.groups[k] ?? (base < 0 ? 3 : base);
  }
  function choiceCountText() {
    const likes = s.favorites.length;
    return likes
      ? quantity(
          likes,
          "блюдо в избранном",
          "блюда в избранном",
          "блюд в избранном",
        )
      : "Можно выбрать несколько блюд";
  }
  let tasteTab = "all",
    tasteKind = "all",
    tasteCuisine = "",
    tasteLimit = 12,
    foodGroup = "all";
  function tastePool() {
    const profile = { ...s, skipped: [] },
      kinds = tasteKind === "all" ? s.meals : [tasteKind];
    return catalog.recipes.filter((r) =>
      kinds.some((k) => matches(r, profile, k)),
    );
  }
  function tasteCards() {
    const q = search.trim().toLocaleLowerCase("ru");
    const pool = tastePool().filter(
      (r) =>
        (tasteTab === "likes"
          ? s.favorites.includes(r.id)
          : tasteTab === "skip"
            ? s.skipped.includes(r.id)
            : !s.skipped.includes(r.id)) &&
        (!tasteCuisine || r.cuisines.includes(tasteCuisine)) &&
        (!q || r.title.toLowerCase().includes(q)),
    );
    const cards = pool
      .slice(0, tasteLimit)
      .map((r) => {
        const liked = s.favorites.includes(r.id),
          hidden = s.skipped.includes(r.id);
        return (
          '<article class="taste-card"><img loading="lazy" src="assets/dishes/' +
          (r.photo || r.id) +
          '-small.avif" alt=""><div><small>' +
          r.minutes +
          " мин · " +
          (catalog.cuisines[r.cuisines[0]] || "Домашняя") +
          "</small><strong>" +
          r.title +
          '</strong></div><div class="taste-actions">' +
          '<button type="button" class="heart" data-a="like" data-v="' +
          r.id +
          '" aria-pressed="' +
          liked +
          '" aria-label="' +
          (liked ? "Убрать из избранного" : "Хочу в меню") +
          " · " +
          r.title +
          '">' +
          icon("heart", 17) +
          (liked ? "Выбрано" : "Хочу в меню") +
          "</button>" +
          '<button type="button" class="skip" data-a="skipDish" data-v="' +
          r.id +
          '" aria-pressed="' +
          hidden +
          '" aria-label="' +
          (hidden ? "Вернуть" : "Не хочу") +
          " · " +
          r.title +
          '">' +
          icon(hidden ? "undo" : "minus", 16) +
          "</button></div>" +
          photoSource(r) +
          "</article>"
        );
      })
      .join("");
    return (
      '<p class="pricehint">' +
      quantity(
        pool.length,
        "подходящее блюдо",
        "подходящих блюда",
        "подходящих блюд",
      ) +
      '</p><div class="taste-grid">' +
      cards +
      "</div>" +
      (pool.length > tasteLimit
        ? btn(
            "more",
            "Показать ещё " + Math.min(12, pool.length - tasteLimit),
            "",
            "action ghost",
          )
        : "") +
      (!pool.length
        ? note(
            tasteTab === "likes"
              ? "В этом наборе пока нет выбранных блюд. Откройте «Все блюда» или измените фильтры."
              : tasteTab === "skip"
                ? "Здесь появятся блюда, для которых вы нажали «Не хочу»."
                : "Попробуйте другую кухню, уберите поисковый запрос или измените ограничения.",
          )
        : "")
    );
  }
  function tastePage() {
    const traditions = new Set(tastePool().flatMap((r) => r.cuisines));
    return (
      '<div class="chips filters">' +
      [
        ["all", "Все блюда"],
        ["likes", "Хочу в меню · " + s.favorites.length],
        ["skip", "Не хочу · " + s.skipped.length],
      ]
        .map(([v, t]) => chip("tasteTab", v, t, tasteTab === v))
        .join("") +
      "</div>" +
      '<input class="search" id="search" type="search" aria-label="Найти блюдо" placeholder="Например, сырники или суп"><div class="taste-selects"><label>Приём пищи<select id="tasteKind"><option value="all">Все выбранные</option>' +
      s.meals
        .map(
          (k) =>
            '<option value="' +
            k +
            '" ' +
            (tasteKind === k ? "selected" : "") +
            ">" +
            meals[k] +
            "</option>",
        )
        .join("") +
      '</select></label><label>Кухня<select id="tasteCuisine"><option value="">Все кухни</option>' +
      Object.entries(catalog.cuisines)
        .filter(([id]) => traditions.has(id))
        .map(
          ([id, t]) =>
            '<option value="' +
            id +
            '" ' +
            (tasteCuisine === id ? "selected" : "") +
            ">" +
            t +
            "</option>",
        )
        .join("") +
      '</select></label></div><div id="tasteCards">' +
      tasteCards() +
      "</div>"
    );
  }

  function photoSource(r) {
    const c = r.photoCredit;
    if (!c?.source) return "";
    const escape = (t) =>
      String(t || "")
        .replaceAll("&", "&amp;")
        .replaceAll('"', "&quot;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;");
    return (
      '<details class="source"><summary>' +
      (c.illustrative ? "Пример подачи" : "О фото") +
      "</summary><small>" +
      escape(c.author) +
      ' · <a href="' +
      escape(c.source) +
      '" target="_blank" rel="noopener">Источник</a> · <a href="' +
      escape(c.licenseUrl) +
      '" target="_blank" rel="noopener">' +
      escape(c.license) +
      "</a></small></details>"
    );
  }

  let swapLimit = 12;
  let picker = null,
    editStock = null,
    stockFilter = "",
    search = "",
    timer = 0;
  const main = root.querySelector("main"),
    foot = root.querySelector("footer"),
    head = root.querySelector("header");
  const titles = [
    "Где покупаете продукты?",
    "Кто будет за столом?",
    "Какие приёмы пищи нужны?",
    "В какие дни едите дома?",
    "Что есть на кухне?",
    "Как вы питаетесь?",
    "Как удобнее готовить?",
    "Показывать калории?",
    "Что исключить из-за аллергии?",
    "Что вы не любите?",
    "Какие блюда вам нравятся?",
    "Что уже есть дома?",
    "Сколько потратим за неделю?",
    "Собираем вашу неделю",
    "Ваше меню готово",
    "Список покупок",
  ];
  const subtitles = [
    "Выберите сеть для расчёта корзины.",
    "Укажите состав семьи и размер детской порции.",
    "В покупках останутся продукты для выбранных блюд.",
    "Выберите дни, на которые нужен план.",
    "Оставьте технику, которой пользуетесь.",
    "Выбранный тип питания действует на всю неделю.",
    "Выберите, что важнее для этой недели.",
    "Можно видеть ккал на одну полную порцию рядом с блюдом.",
    "Отметьте группы продуктов, которые нужно убрать из подбора.",
    "Можно исключить отдельные ингредиенты во всех блюдах.",
    "Смахните фото вправо — хочу в меню, влево — не хочу. Можно нажимать кнопки. Выбранные блюда поставим первыми.",
    "Отметьте продукты, которых хватит на весь план. Точный остаток можно указать в списке покупок.",
    "Двигайте ползунок. Меню подбирается с учётом лимита и уже имеющихся продуктов.",
  ];
  const mealInfo = {
    b: ["sun", "Начало дня"],
    l: ["cloud", "Дневной приём пищи"],
    d: ["moon", "Вечером дома"],
    s: ["heart", "Половина обычной порции"],
  };
  const allergyNames = {
    milk: "Молочное",
    egg: "Яйца",
    gluten: "Глютен",
    fish: "Рыба",
    legumes: "Бобовые",
    mustard: "Горчица",
    nuts: "Орехи",
    sesame: "Кунжут",
    celery: "Сельдерей",
    molluscs: "Моллюски",
  };
  const foodName = (k) => catalog.foods[k][0];
  const forms = new Intl.PluralRules("ru");
  function quantity(n, one, few, many) {
    return num(n) + " " + { one, few, many, other: few }[forms.select(n)];
  }

  const common = [
    "rice",
    "buck",
    "pasta",
    "oats",
    "flour",
    "oil",
    "salt",
    "egg",
    "milk",
    "potato",
    "onion",
    "carrot",
  ];
  const save = () => {
    data.guidedWeek = s;
    persist();
  };
  const btn = (a, label, v = "", cls = "mini", disabled = false) =>
    '<button type="button" class="' +
    cls +
    '" data-a="' +
    a +
    '" data-v="' +
    v +
    '" ' +
    (disabled ? "disabled" : "") +
    ">" +
    label +
    "</button>";
  function tile(a, v, title, on, desc = "", image = "", cls = "") {
    return (
      '<button type="button" class="choice ' +
      cls +
      '" data-a="' +
      a +
      '" data-v="' +
      v +
      '" aria-pressed="' +
      on +
      '">' +
      image +
      "<strong>" +
      title +
      "</strong>" +
      (desc ? "<small>" + desc + "</small>" : "") +
      "</button>"
    );
  }
  const chip = (a, v, title, on) =>
    '<button class="chip" data-a="' +
    a +
    '" data-v="' +
    v +
    '" aria-pressed="' +
    on +
    '">' +
    title +
    "</button>";
  const note = (t) => '<div class="note">' + t + "</div>";
  const grid = (content) => '<div class="tilegrid">' + content + "</div>";
  const heading = (p) =>
    "<h1>" +
    titles[p] +
    "</h1>" +
    (subtitles[p] ? '<p class="lead">' + subtitles[p] + "</p>" : "");
  const fig = (name) => '<span class="fig">' + icon(name, 25) + "</span>";
  function nav(page) {
    clearTimeout(timer);
    picker = null;
    editStock = null;
    stockFilter = "";
    search = "";
    tasteKind = "all";
    tasteTab = "all";
    tasteCuisine = "";
    tasteLimit = 12;
    foodGroup = "all";
    swapLimit = 12;
    const confirmedPlan = page === 13 ? buildPlan(s) : null;
    if (confirmedPlan) pinMenu(confirmedPlan);
    s.page = page;
    if (page === 14 || page === 15 || (location.hash === "#list" && page < 14)) {
      route = page === 15 ? "guided-list" : "planner";
      history.replaceState(history.state, "", page === 15 ? "#list" : page === 14 ? "#week" : "#planner");
    }
    save();
    if (confirmedPlan) miniStats.built(confirmedPlan);
    render();
    window.scrollTo(0, 0);
    main.focus({ preventScroll: true });
  }
  function selection(arr, v) {
    return arr.includes(v) ? arr.filter((x) => x !== v) : [...arr, v];
  }
  function countRow(field, label, hint, min, max) {
    return (
      '<div class="row split"><div><b>' +
      label +
      "</b><small>" +
      hint +
      '</small></div><div class="stepper">' +
      btn(
        "count",
        icon("minus", 15),
        field + "-down",
        "mini",
        s[field] <= min,
      ) +
      "<b>" +
      s[field] +
      "</b>" +
      btn("count", icon("plus", 15), field + "-up", "mini", s[field] >= max) +
      "</div></div>"
    );
  }
  function picks(field, options) {
    return grid(
      options
        .map(([v, title, hint, ic]) =>
          tile("single", field + "." + v, title, s[field] === v, hint, fig(ic)),
        )
        .join(""),
    );
  }
  function foodsList(page) {
    const all = Object.keys(catalog.foods);
    const keys = (
      page === 11
        ? [...new Set([...common, ...all])]
        : all.sort((a, b) => foodName(a).localeCompare(foodName(b), "ru"))
    ).filter(
      (k) =>
        (foodGroup === "all" || String(groupOf(k)) === foodGroup) &&
        foodName(k).toLowerCase().includes(search.toLowerCase()),
    );
    return (
      '<div class="chips">' +
      keys
        .map((k) =>
          chip(
            page === 11 ? "stock" : "multi",
            page === 11 ? k : "dislikes." + k,
            foodName(k),
            page === 11 ? Boolean(s.stock[k]) : s.dislikes.includes(k),
          ),
        )
        .join("") +
      "</div>" +
      (keys.length ? "" : '<p class="dim">Совпадений нет.</p>')
    );
  }
  function sliderMax(value) {
    return Math.max(15000, Math.ceil(value / 5000) * 5000);
  }
  function budgetSummary(plan) {
    const count = portionCount(s),
      delta = s.budget - plan.total;
    if (plan.missing) {
      const kinds = Object.entries(plan.pools)
        .filter(([, pool]) => !pool.length)
        .map(([k]) => meals[k].toLowerCase());
      return (
        '<div class="empty" role="status">Для выбранных условий нет блюд на ' +
        kinds.join(", ") +
        ". Проверьте технику, тип питания или выбранные приёмы пищи.</div>" +
        btn("edit", "Проверить ответы", "2", "textbtn")
      );
    }
    return (
      '<div class="quote" aria-live="polite"><small>Расчётная корзина</small><div class="big">' +
      rub(plan.total) +
      '</div><div class="balance">' +
      (delta >= 0 ? "Запас до лимита " : "Выше лимита на ") +
      rub(Math.abs(delta)) +
      '</div></div><div class="line"><span>Порций за неделю</span><strong>' +
      num(count) +
      '</strong></div><div class="line"><span>Закупка в среднем на порцию</span><strong>' +
      rub(Math.round(plan.total / Math.max(0.01, count))) +
      "</strong></div>" +
      (delta < 0 && s.page === 12
        ? note("Чтобы ещё снизить сумму, отметьте продукты, которые уже есть дома, или измените выбранные блюда.") +
          btn("edit", "Отметить запасы дома", "11", "textbtn")
        : "")
    );
  }
  function quiz(p) {
    switch (p) {
      case 0:
        return storeScreen();
      case 1:
        return (
          '<div class="chips">' +
          [
            ["one", "Для себя"],
            ["two", "Для двоих"],
            ["family", "С детьми"],
          ]
            .map(([v, t]) => btn("familyPreset", t, v, "chip"))
            .join("") +
          "</div>" +
          countRow("adults", "Взрослые", "Полная порция", 0, 10) +
          countRow("kids", "Дети", "Размер порции выбираете вы", 0, 10) +
          (s.kids
            ? '<h2>Детская порция</h2><div class="chips">' +
              [
                ["1/2", "Половина"],
                ["2/3", "Две трети"],
                ["1", "Полная"],
              ]
                .map(([v, t]) =>
                  chip("single", "childSize." + v, t, s.childSize === v),
                )
                .join("") +
              "</div>"
            : "") +
          note(
            "На один приём пищи: <b>" +
              num(portions(s)) +
              " полных порций</b>.",
          )
        );
      case 2:
        return grid(
          Object.entries(meals)
            .map(([v, t]) =>
              tile(
                "multi",
                "meals." + v,
                t,
                s.meals.includes(v),
                mealInfo[v][1],
                fig(mealInfo[v][0]),
              ),
            )
            .join(""),
        );
      case 3:
        return (
          '<div class="chips filters">' +
          [
            ["all", "Вся неделя"],
            ["work", "Будни"],
            ["end", "Выходные"],
          ]
            .map(([v, t]) => btn("dayPreset", t, v, "chip"))
            .join("") +
          '</div><div class="days">' +
          weekdays
            .map(
              (t, i) =>
                '<button class="day" data-a="day" data-v="' +
                i +
                '" aria-pressed="' +
                s.days.includes(i) +
                '">' +
                t +
                "</button>",
            )
            .join("") +
          "</div>" +
          note(
            "Дней дома: <b>" +
              s.days.length +
              "</b><br>Порций за неделю: <b>" +
              num(portionCount(s)) +
              "</b>.",
          ) +
          '<p class="dim">Режим готовки впрок можно выбрать на шаге «Как удобнее готовить?».</p>'
        );
      case 4:
        return (
          grid(
            kitchenOptions
              .map(([v, t, d, i]) =>
                tile("multi", "gear." + v, t, s.gear.includes(v), d, fig(i)),
              )
              .join(""),
          ) + note("Блюда без нагрева доступны всегда.")
        );
      case 5:
        return picks("diet", dietOptions);
      case 6:
        return picks("style", styleOptions);
      case 7:
        return (
          grid(
            [
              ["no", "Без подсчётов", "Блюда и время готовки"],
              ["yes", "Показать ккал", "На порцию в готовом меню"],
              ["macros", "Калории и БЖУ", "Белки, жиры и углеводы в граммах"],
              [
                "goal",
                "У меня есть цель",
                "Свой ориентир на запланированные приёмы за день",
              ],
            ]
              .map(([v, t, d]) =>
                tile(
                  "cal",
                  v,
                  t,
                  (!s.cal
                    ? "no"
                    : s.calDetail === "kcal"
                      ? "yes"
                      : s.calDetail) === v,
                  d,
                  fig(v === "no" ? "fork" : "fire"),
                ),
              )
              .join(""),
          ) +
          (s.calDetail === "goal"
            ? '<label class="control">Ваш ориентир, ккал за день<input type="number" inputmode="numeric" id="kcalGoal" min="1" max="9999" step="1" placeholder="Введите свою цель" value="' +
              (s.kcalGoal || "") +
              '"></label><p class="dim">Для одной полной порции взрослого. Учитываем только отмеченные приёмы пищи. В меню покажем получившуюся сумму.</p>'
            : "")
        );
      case 8:
        return (
          '<div class="chips">' +
          chip("clear", "allergens", "Нет ограничений", !s.allergens.length) +
          availableTags
            .map((v) =>
              chip(
                "multi",
                "allergens." + v,
                allergyNames[v] || v,
                s.allergens.includes(v),
              ),
            )
            .join("") +
          '</div><p class="pricehint">Фильтр проверяет ингредиенты рецепта. При аллергии сверяйте состав на упаковке.</p>'
        );
      case 10:
        return tastePage();
      case 9:
      case 11:
        return (
          '<div class="chips foodgroups">' +
          [["all", "Все"], ...foodGroups.map((g, i) => [String(i), g])]
            .map(([v, t]) => chip("foodGroup", v, t, foodGroup === v))
            .join("") +
          "</div>" +
          '<input class="search" id="search" type="search" aria-label="Найти продукт" placeholder="Найти продукт"><div id="foods">' +
          foodsList(p) +
          "</div>"
        );
      case 12:
        return (
          '<label class="control">Лимит на неделю, ₽<input type="number" id="limit" inputmode="numeric" min="500" max="50000" step="1" value="' +
          s.budget +
          '"></label><label class="control"><span class="sr">Изменить лимит</span><input type="range" id="range" min="500" max="' +
          sliderMax(s.budget) +
          '" step="1" value="' +
          s.budget +
          '"></label><div class="line dim prehead"><span>500 ₽</span><span id="range-max">' +
          rub(sliderMax(s.budget)) +
          '</span></div><div id="budget-summary">' +
          budgetSummary(buildPlan(s)) +
          '</div><p class="pricehint">Сумма учитывает упаковки и запасы дома. Источник и дата цены — у продукта в списке покупок.</p>' +
          btn("edit", "Выбрать любимые блюда", "10", "textbtn")
        );
    }
  }
  function swapBox(plan) {
    const entry = plan.entries.find((e) => e.key === picker);
    const alts = plan.pools[entry.kind].filter((r) => r !== entry.recipe);
    return (
      '<h1>Заменить блюдо</h1><p class="lead">' +
      week[entry.day] +
      " · " +
      meals[entry.kind] +
      "</p><p>Сейчас: <b>" +
      entry.recipe.title +
      "</b>. Корзина " +
      rub(plan.total) +
      ".</p>" +
      alts
        .slice(0, swapLimit)
        .map((r) => {
          const total = sum(
            bill(adjustTotals(ingredients(plan.entries, s), entry, r), s),
          );
          return dish(
            r,
            meals[entry.kind],
            btn("replace", rub(total) + " " + icon("right", 12), r.id, "mini"),
            entry.kind,
          );
        })
        .join("") +
      (alts.length > swapLimit
        ? btn("moreSwaps", "Ещё варианты", "", "action ghost")
        : "") +
      (alts.length ? "" : note("Для этих условий других блюд нет.")) +
      '<p class="pricehint">Возле каждого блюда указана сумма всей корзины после замены.</p>'
    );
  }
  function dish(r, label, button, kind) {
    const k = kind === "s" ? 0.5 : 1;
    return (
      '<div class="dish"><img loading="lazy" src="assets/dishes/' +
      (r.photo || r.id) +
      '-small.avif" alt=""><div><small>' +
      label +
      "</small><b>" +
      btn("recipe", r.title, r.id + "." + kind, "recipe-link") +
      (s.favorites.includes(r.id) ? " · ♥" : "") +
      "</b><small>" +
      r.minutes +
      " мин" +
      (s.cal
        ? " · " +
          Math.round(r.kcal * k) +
          " ккал" +
          (["macros", "goal"].includes(s.calDetail)
            ? " · " +
              r.macros
                .map((g, i) => ["Б", "Ж", "У"][i] + " " + Math.round(g * k))
                .join(" / ") +
              " г"
            : "")
        : "") +
      "</small></div>" +
      button +
      "</div>"
    );
  }
  function menu(plan) {
    if (picker) return swapBox(plan);
    const n = plan.lines.filter((x) => x.weight > 0).length;
    const picked = new Set(
      plan.entries
        .filter((e) => e.recipe && s.favorites.includes(e.recipe.id))
        .map((e) => e.recipe.id),
    );
    const likedNote = s.favorites.length
      ? note(
          "Из выбранных блюд в этой неделе: <b>" +
            picked.size +
            " из " +
            s.favorites.length +
            "</b>. Число зависит от порций меню, выбранных дней и ограничений.",
        )
      : "";
    return (
      heading(14) +
      '<p class="lead">' +
      $(priceCityName({id: s.city})) + " · " + stores[s.store] +
      " · " +
      s.days.length +
      " дн. · " +
      quantity(portionCount(s), "порция", "порции", "порций") +
      "</p>" +
      budgetSummary(plan) +
      likedNote +
      btn(
        "list",
        "Список покупок · " + n + " " + icon("bag"),
        "",
        "action ghost",
      ) +
      '<div class="linkpair">' +
      btn("edit", "Выбрать любимые блюда", "10", "textbtn") +
      btn("rebudget", "Изменить лимит", "", "textbtn") +
      btn("edit", "Запасы дома", "11", "textbtn") +
      btn("edit", "Изменить ответы", "0", "textbtn") +
      "</div>" +
      [...s.days]
        .sort((a, b) => a - b)
        .map(
          (d) =>
            '<section class="daygroup"><h2>' +
            week[d] +
            "</h2>" +
            (s.calDetail === "goal"
              ? "<small>" +
                Math.round(
                  plan.entries
                    .filter((e) => e.day === d && e.recipe)
                    .reduce(
                      (n, e) => n + e.recipe.kcal * (e.kind === "s" ? 0.5 : 1),
                      0,
                    ),
                ) +
                " ккал за день · ориентир " +
                s.kcalGoal +
                " ккал</small>"
              : "") +
            plan.entries
              .filter((e) => e.day === d)
              .map((e) =>
                e.recipe
                  ? dish(
                      e.recipe,
                      meals[e.kind],
                      btn("swap", icon("swap"), e.key, "mini"),
                      e.kind,
                    )
                  : '<p class="empty">Нет варианта для ' +
                    meals[e.kind].toLowerCase() +
                    "</p>",
              )
              .join("") +
            "</section>",
        )
        .join("")
    );
  }
  function shopping(plan) {
    const need = plan.lines.filter((x) => x.weight > 0);
    const left = need.filter((x) => !s.checked.includes(x.k));
    const rows = (stockFilter === "home" ? plan.lines : need).sort((a, b) =>
      foodName(a.k).localeCompare(foodName(b.k), "ru"),
    );
    return (
      heading(15) +
      citySelect() +
      '<p class="lead">' +
      stores[s.store] +
      " · " +
      need.length +
      ' позиций</p><div class="quote"><small>Вся закупка</small><div class="big">' +
      rub(plan.total) +
      "</div><span>Осталось взять на " +
      rub(sum(left)) +
      '</span></div>' +
      btn("rebudget", "Подобрать меню дешевле", "", "textbtn") +
      '<div class="chips filters">' +
      chip("filter", "buy", "В магазине", stockFilter !== "home") +
      chip("filter", "home", "Проверить дома", stockFilter === "home") +
      "</div>" +
      rows
        .map((line) => {
          const k = line.k;
          if (stockFilter !== "home")
            return (
              '<div class="product"><label><input type="checkbox" data-check="' +
              k +
              '" ' +
              (s.checked.includes(k) ? "checked" : "") +
              "><span><b>" +
              foodName(k) +
              "</b><small>" +
              line.label +
              '</small></span></label><span class="amt">' +
              rub(line.cost) +
              '</span><small class="source-price">' +
              weeklyPrices.source(line.quote) +
              "</small></div>"
            );
          return (
            '<div class="row"><div class="split"><div><b>' +
            foodName(k) +
            "</b><small>Нужно " +
            num(Math.ceil(line.need)) +
            " г · дома " +
            num(Math.ceil(stockWeight(s, k, line.need))) +
            " г</small></div>" +
            btn("editStock", "Остаток", k) +
            "</div>" +
            (editStock === k
              ? '<form id="stockform"><label class="qty">Есть дома, г <input id="grams" type="number" inputmode="numeric" min="0" max="999999" step="1" value="' +
                Math.ceil(stockWeight(s, k, line.need)) +
                '"></label><button class="mini">Сохранить</button></form>'
              : "") +
            "</div>"
          );
        })
        .join("") +
      (!rows.length ? note("Всё нужное уже есть дома.") : "") +
      '<p class="pricehint">Галочка отмечает взятое в магазине, остаток дома пересчитывает закупку.</p>'
    );
  }
  function valid() {
    switch (s.page) {
      case 0:
        return !!s.store;
      case 1:
        return portions(s) > 0;
      case 2:
        return !!s.meals.length;
      case 3:
        return !!s.days.length;
      case 7:
        return (
          s.calDetail !== "goal" ||
          (Number.isInteger(s.kcalGoal) && s.kcalGoal > 0 && s.kcalGoal <= 9999)
        );
      case 12:
        return s.budget >= 500 && s.budget <= 50000 && !buildPlan(s).missing;
      default:
        return true;
    }
  }
  function render() {
    let p = s.page;
    const resultPlan =
      p >= 13 && !weeklyPrices.pending(s) ? buildPlan(s) : null;
    if (resultPlan?.missing) {
      s.page = p = 12;
      picker = null;
      save();
    }
    document.getElementById("dock").innerHTML = navHTML(true, p === 15 ? "list" : "week");
    root.querySelector(".section-links").hidden = p !== 0 && p !== 14;
    head.innerHTML =
      '<div class="bar">' +
      (p > 0 && p !== 13 ? btn("back", icon("left"), "", "back") : "") +
      '<span class="brand">' +
      icon("brand", 28) +
      'Буду это</span><span class="metadata">' +
      (p < 13 ? "Шаг " + (p + 1) + " из 13" : "Моя неделя") +
      "</span></div>" +
      (p < 13
        ? '<div class="track"><span style="width:' +
          ((p + 1) / 13) * 100 +
          '%"></span></div>'
        : "");
    if (p >= 12 && weeklyPrices.pending(s)) {
      main.innerHTML = '<p role="status">Загружаем цены магазина…</p>';
      foot.innerHTML = "";
      return;
    }
    if (p < 13) {
      main.innerHTML = heading(p) + quiz(p);
      foot.innerHTML =
        (p === 10
          ? '<small class="vote-count" aria-live="polite">' +
            choiceCountText() +
            "</small>"
          : "") +
        btn(
          "next",
          (p === 12
            ? "Собрать меню"
            : p === 0
              ? (s.store ? "Продолжить" : "Выбрать магазин")
              : p === 9 && !s.dislikes.length
                ? "Пропустить"
                : "Дальше") +
            " " +
            icon("arrow", 18),
          "",
          "action",
          !valid(),
        );
    }
    if (p === 0)
      main.insertAdjacentHTML(
        "beforeend",
        btn("restore", "Восстановить меню из копии", "", "textbtn"),
      );
    if (p === 13) {
      main.innerHTML =
        '<div class="loader">' +
        icon("pot", 56) +
        "<h1>" +
        titles[p] +
        '</h1><p>Сверяем продукты, упаковки и бюджет.</p><div class="loadingbar"></div></div>';
      foot.innerHTML = "";
      clearTimeout(timer);
      timer = setTimeout(() => {
        if (host.isConnected) nav(14);
      }, 420);
    }
    if (p === 14) {
      main.innerHTML = menu(resultPlan);
      foot.innerHTML = btn(
        picker ? "cancelSwap" : "list",
        picker ? "Назад к меню" : "Открыть список покупок",
        "",
        "action",
      );
    }
    if (p === 15) {
      main.innerHTML = shopping(resultPlan);
      foot.innerHTML = btn("back", "Вернуться к меню", "", "action");
    }
    host.canGoBack = p > 0 && p !== 13;
    tgBack();
    root
      .querySelectorAll('[data-a="back"]')
      .forEach((b) => b.setAttribute("aria-label", "Назад"));
    root
      .querySelectorAll('[data-a="swap"]')
      .forEach((b) => b.setAttribute("aria-label", "Заменить блюдо"));
    root
      .querySelectorAll('[data-a="count"]')
      .forEach((b) =>
        b.setAttribute(
          "aria-label",
          { adults: "Взрослые", kids: "Дети" }[b.dataset.v.split("-")[0]] +
            " " +
            (b.dataset.v.endsWith("up") ? "плюс один" : "минус один"),
        ),
      );
  }
  let swipeStart = null;
  main.addEventListener("pointerdown", (event) => {
    const card = event.target.closest(".taste-card");
    if (!card || !event.target.matches("img") || !event.isPrimary) return;
    swipeStart = {
      card,
      x: event.clientX,
      y: event.clientY,
      id: event.pointerId,
    };
    event.target.setPointerCapture(event.pointerId);
  });
  main.addEventListener("pointercancel", () => {
    swipeStart = null;
  });
  main.addEventListener("pointerup", (event) => {
    const swipe = swipeStart;
    swipeStart = null;
    if (!swipe || swipe.id !== event.pointerId) return;
    const dx = event.clientX - swipe.x,
      dy = event.clientY - swipe.y;
    if (Math.abs(dx) < 45 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
    const vote = swipe.card.querySelector(dx > 0 ? ".heart" : ".skip");
    if (vote.getAttribute("aria-pressed") !== "true") vote.click();
  });
  function reviseBudget() {
    // Older saved weeks only kept the whole confirmed menu in swaps.
    s.swaps = { ...s.manualSwaps };
    s.checked = [];
  }
  function pinMenu(plan) {
    s.swaps = Object.fromEntries(
      plan.entries.filter((e) => e.recipe).map((e) => [e.key, e.recipe.id]),
    );
  }
  root.addEventListener("click", (ev) => {
    const b = ev.target.closest("[data-a]");
    if (!b) return;
    const a = b.dataset.a,
      v = b.dataset.v || "",
      [field, val] = v.split(".");
    if (a === "restore") {
      openSheet({ kind: "copy-restore" });
      return;
    }
    if (a === "recipe") {
      openSheet({
        kind: "guided-recipe",
        id: field,
        scale: portions(s) * (val === "s" ? 0.5 : 1),
      });
      return;
    }
    if (a === "next") {
      if (valid()) nav(s.page + 1);
      return;
    }
    if (a === "back") {
      if (picker) {
        picker = null;
        render();
        return;
      }
      nav(s.page === 15 ? 14 : s.page === 14 ? 12 : Math.max(0, s.page - 1));
      return;
    }
    if (a === "rebudget") {
      const confirmed = buildPlan(s);
      if (confirmed.total > s.budget) {
        const adjusted = buildPlan({ ...s, swaps: { ...s.manualSwaps } });
        if (adjusted.total < confirmed.total) reviseBudget();
      }
      nav(12);
      return;
    }
    if (a === "edit") {
      nav(Number(v));
      return;
    }
    if (a === "list") {
      nav(15);
      return;
    }
    if (a === "swap") {
      swapLimit = 12;
      picker = v;
      render();
      window.scrollTo(0, 0);
      return;
    }
    if (a === "cancelSwap") {
      picker = null;
      render();
      window.scrollTo(0, 0);
      return;
    }
    if (a === "replace") {
      const plan = buildPlan(s);
      pinMenu(plan);
      s.swaps[picker] = v;
      s.manualSwaps = { ...s.manualSwaps, [picker]: v };
      picker = null;
      s.checked = [];
      save();
      render();
      window.scrollTo(0, 0);
      return;
    }
    if (a === "editStock") {
      editStock = editStock === v ? null : v;
      render();
      root.querySelector("#grams")?.focus();
      return;
    }
    if (a === "filter") {
      stockFilter = v;
      editStock = null;
      render();
      return;
    }
    if (a === "tasteTab" || a === "more" || a === "like" || a === "skipDish") {
      if (a === "tasteTab") {
        tasteTab = v;
        tasteLimit = 12;
      }
      if (a === "more") tasteLimit += 12;
      if (a === "like") {
        s.favorites = selection(s.favorites, v);
        s.skipped = s.skipped.filter((id) => id !== v);
      }
      if (a === "skipDish") {
        s.skipped = selection(s.skipped, v);
        s.favorites = s.favorites.filter((id) => id !== v);
      }
      if (a === "like" || a === "skipDish") {
        if (v !== "appleCurdMousse") {
          data.favorites = data.favorites.filter((id) => id !== v);
          if (s.favorites.includes(v)) data.favorites.push(v);
        }
        s.swaps = {};
        s.manualSwaps = {};
        s.checked = [];
        save();
      }
      render();
      root.querySelector("#search").value = search;
      return;
    }
    if (a === "moreSwaps") {
      swapLimit += 12;
      render();
      return;
    }
    if (a === "foodGroup") {
      foodGroup = v;
      render();
      root.querySelector("#search").value = search;
      return;
    }
    if (a === "dayPreset") {
      s.days = {
        all: [0, 1, 2, 3, 4, 5, 6],
        work: [0, 1, 2, 3, 4],
        end: [5, 6],
      }[v];
    }
    if (a === "familyPreset") {
      [s.adults, s.kids] = { one: [1, 0], two: [2, 0], family: [2, 2] }[v];
    }
    if (a === "single") {
      s[field] = val;
      if (field === "store") loadOutlet();
    }
    if (a === "multi") s[field] = selection(s[field], val);
    if (a === "clear") s[v] = [];
    if (a === "day") s.days = selection(s.days, Number(v));
    if (a === "count") {
      const [f, dir] = v.split("-");
      s[f] = Math.max(0, Math.min(10, s[f] + (dir === "up" ? 1 : -1)));
    }
    if (a === "cal") {
      s.cal = v !== "no";
      s.calDetail = ["goal", "macros"].includes(v) ? v : "kcal";
    }
    if (a === "stock") {
      if (s.stock[v]) delete s.stock[v];
      else s.stock[v] = "all";
    }
    s.swaps = {};
    s.manualSwaps = {};
    s.checked = [];
    save();
    render();
    if (search && root.querySelector("#search"))
      root.querySelector("#search").value = search;
  });
  root.addEventListener("input", (ev) => {
    const t = ev.target;
    if (t.id === "search") {
      search = t.value;
      if (s.page === 10) {
        tasteLimit = 12;
        root.querySelector("#tasteCards").innerHTML = tasteCards();
      } else root.querySelector("#foods").innerHTML = foodsList(s.page);
      return;
    }
    if (t.id === "kcalGoal") {
      s.kcalGoal = t.value ? Number(t.value) : null;
      s.swaps = {};
      s.manualSwaps = {};
      s.checked = [];
      save();
      foot.querySelector("button").disabled = !valid();
      return;
    }
    if (t.id === "range" || t.id === "limit") {
      const val = Number(t.value),
        ok =
          t.value !== "" && Number.isInteger(val) && val >= 500 && val <= 50000;
      const next = foot.querySelector("button");
      if (!ok) {
        next.disabled = true;
        root.querySelector("#budget-summary").innerHTML =
          '<p class="empty">Введите от 500 до 50 000 ₽.</p>';
        return;
      }
      if (s.budget !== val) {
        s.budget = val;
        reviseBudget();
      }
      save();
      const slider = root.querySelector("#range");
      if (t.id === "limit") {
        slider.max = sliderMax(val);
        root.querySelector("#range-max").textContent = rub(Number(slider.max));
      }
      slider.value = val;
      root.querySelector("#limit").value = val;
      const plan = buildPlan(s);
      root.querySelector("#budget-summary").innerHTML = budgetSummary(plan);
      next.disabled = !!plan.missing;
    }
  });
  root.addEventListener("change", (ev) => {
    const t = ev.target;
    if (t.id === "week-city" || t.id === "week-outlet") {
      s[t.id === "week-city" ? "city" : "outlet"] = t.value;
      save();
      loadOutlet();
      render();
      root.getElementById(t.id)?.focus({ preventScroll: true });
      return;
    }
    if (t.id === "tasteKind" || t.id === "tasteCuisine") {
      if (t.id === "tasteKind") {
        tasteKind = t.value;
        tasteCuisine = "";
      } else tasteCuisine = t.value;
      tasteLimit = 12;
      render();
      root.querySelector("#search").value = search;
      return;
    }
    const k = t.dataset.check;
    if (k) {
      s.checked = selection(s.checked, k);
      save();
      render();
    }
  });
  root.addEventListener("submit", (ev) => {
    if (ev.target.id !== "stockform") return;
    ev.preventDefault();
    const n = Number(root.querySelector("#grams").value);
    if (!Number.isFinite(n) || n < 0) return;
    pinMenu(buildPlan(s));
    if (n) s.stock[editStock] = n;
    else delete s.stock[editStock];
    s.checked = s.checked.filter((k) => k !== editStock);
    editStock = null;
    save();
    render();
  });

  function loadOutlet() {
    const request = weeklyPrices.load(s);
    if (request)
      request.then(() => {
        if (host.isConnected) render();
      });
  }
  host.remember = save;
  host.goBack = () => {
    const back = root.querySelector('[data-a="back"]');
    back?.click();
  };
  if (
    data.guidedWeek && (!data.guidedWeek.active ||
    (requestedPage && s.page !== data.guidedWeek.page))
  )
    save();
  if (s.page >= 14) {
    route = s.page === 15 ? "guided-list" : "planner";
    const hash = s.page === 15 ? "#list" : "#week";
    if (location.hash !== hash) history.replaceState(history.state, "", hash);
  }
  loadOutlet();
  render();
}

function guidedRecipe(info) {
  const r = weeklyEngine.byId[info.id];
  const original = Array.isArray(r.steps)
    ? r.steps
    : r.steps.split(/(?<=[.!?])\s+(?=[А-ЯЁA-Z])/u);
  const gear = data.guidedWeek?.gear || [];
  const appliance = gear.includes(r.equip)
    ? null
    : gear.find((id) => weeklyEngine.alternatives[id]?.includes(r.id));
  const steps = guidedCookingSteps(r.id, appliance, original);
  const ingredients = r.items
    .map(
      ([k, g]) =>
        '<div class="ingredient"><span>' +
        $(FOOD[k][0]) +
        "</span><i></i><b>" +
        $(kitchenAmount(k, g * info.scale)) +
        "</b></div>",
    )
    .join("");
  return (
    '<div class="detail-cover"><img src="assets/dishes/' +
    (r.photo || r.id) +
    '-large.avif" alt=""></div><div class="sheet-body"><h2 id="sheet-title">' +
    $(r.title) +
    "</h2><p>" +
    r.minutes +
    " мин · " +
    portions(info.scale) +
    '</p><div class="sheet-section"><h3>Ингредиенты на этот приём пищи</h3>' +
    ingredients +
    '</div><div class="sheet-section"><h3>Как приготовить</h3><ol class="directions">' +
    steps.map((step) => "<li>" + $(step) + "</li>").join("") +
    "</ol></div></div>"
  );
}

function guidedCookingSteps(id, appliance, original) {
  if (!appliance) return original;
  if (["toaster", "press", "grill"].includes(appliance)) {
    const method = {
      toaster: "в тостере",
      press: "в сэндвичнице",
      grill: "на электрогриле",
    }[appliance];
    return original.map((step) =>
      step.replace(
        /Подсушите (?:ломтики хлеба|хлеб) на сухой сковороде[^,.]*/i,
        "Подсушите хлеб " + method + " до хруста",
      ),
    );
  }
  if (appliance === "microwave") {
    return [
      id === "banana"
        ? "Промойте рис."
        : "Насыпьте хлопья в глубокую посуду для СВЧ.",
      "Добавьте воду по инструкции на упаковке крупы и щепотку соли. Готовьте в глубокой посуде для СВЧ с неплотной крышкой, перемешивая и проверяя мягкость. При необходимости подливайте воду.",
      id === "banana"
        ? "Разомните банан в крем, добавьте его в рис и посыпьте корицей."
        : "Натрите часть яблока в кашу, добавьте корицу, сверху положите оставшиеся дольки.",
    ];
  }
  const variants = {
    oats: [
      "В чаше смешайте хлопья с водой по инструкции на упаковке и добавьте соль. Выберите режим каши.",
      "Добавьте тёртое яблоко и корицу. Дайте каше постоять, подайте с дольками яблока.",
    ],
    banana: [
      "Промойте рис. Положите в чашу с водой и солью и готовьте на режиме каши до мягкости.",
      "Разомните банан с корицей и вмешайте в готовую кашу.",
    ],
    buckapple: [
      "Нарежьте яблоко, прогрейте в чаше с маслом и корицей, затем переложите на тарелку.",
      "Промойте гречку, залейте двумя объёмами воды, посолите и готовьте на режиме крупы. Подавайте с яблоком.",
    ],
    carrotChickPilaf: [
      "Промойте рис и нут. Нарежьте лук и морковь. Прогрейте их с маслом, чесноком и паприкой на режиме жарки.",
      "Добавьте рис, нут, соль и воду по инструкции к режиму плова. Готовьте до мягкости риса, подавайте с петрушкой.",
    ],
    lentils: [
      "Нарежьте лук, морковь и томат. Прогрейте в чаше лук и морковь с маслом, добавьте чеснок, паприку и томат.",
      "Добавьте промытую чечевицу, соль и воду до желаемой густоты. На режиме супа доведите чечевицу до мягкости. Добавьте лимонный сок.",
    ],
    mushroomBuck: [
      "Нарежьте грибы и лук, подрумяньте с маслом на режиме жарки, затем добавьте чеснок.",
      "Добавьте промытую гречку, соль и два объёма воды. Готовьте на режиме крупы до впитывания воды, подайте с петрушкой.",
    ],
  };
  return variants[id] || original;
}
