/* ИНКУБАТОР — бронь: схема зала, расписание занятости, заявка на игру и отдельная заявка на турнир.
   Бэкенда у статического сайта нет: заявки хранятся в localStorage этого браузера,
   демо-занятость генерируется на лету, а отправить заявку можно в ВК или по телефону. */
(function () {
  "use strict";

  var DAY = 1440;
  var MAX_DAYS = 30;
  var STORE_PLAY = "ink-bookings-v1";
  var STORE_CUP = "ink-cups-v1";
  var VK_CHAT = "https://vk.ru/write-238949330";
  var SITE_URL = "https://krivoy8.github.io/inkubator-club/";

  function $(sel, root) { return (root || document).querySelector(sel); }
  function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  function pad2(n) { return (n < 10 ? "0" : "") + n; }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function fmtNum(n) { return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, " "); }

  /* ---------- Даты и время ---------- */
  function dateKey(d) { return d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate()); }
  function parseKey(k) {
    var p = String(k || "").split("-");
    if (p.length !== 3) return null;
    var d = new Date(+p[0], +p[1] - 1, +p[2]);
    return isNaN(d.getTime()) ? null : d;
  }
  function addDays(k, n) {
    var d = parseKey(k) || new Date();
    d.setDate(d.getDate() + n);
    return dateKey(d);
  }
  function validKey(k, min, max) {
    return /^\d{4}-\d{2}-\d{2}$/.test(String(k || "")) && parseKey(k) !== null && k >= min && k <= max;
  }
  function fmtMin(min) {
    var m = ((Math.round(min) % DAY) + DAY) % DAY;
    return pad2(Math.floor(m / 60)) + ":" + pad2(m % 60);
  }
  function fmtRange(start, end) {
    return fmtMin(start) + "–" + fmtMin(end) + (end > DAY ? " (+1)" : "");
  }
  function parseHM(v) {
    var m = /^(\d{1,2}):(\d{2})$/.exec(String(v || ""));
    if (!m) return null;
    var h = +m[1], mi = +m[2];
    if (h > 23 || mi > 59) return null;
    return h * 60 + mi;
  }
  /* Ближайший получасовой слот не раньше, чем через 10 минут от указанного времени */
  function nextSlotMin(fromMin) {
    return Math.ceil((fromMin + 10) / 30) * 30;
  }
  function fmtDateLong(k) {
    var d = parseKey(k);
    if (!d) return k;
    try {
      return new Intl.DateTimeFormat("ru-RU", { weekday: "short", day: "numeric", month: "long" }).format(d).replace(" г.", "");
    } catch (e) { return k; }
  }
  function isWeekend(k) {
    var d = parseKey(k);
    if (!d) return false;
    var w = d.getDay();
    return w === 0 || w === 6;
  }

  var bootNow = new Date();
  var TODAY_KEY = dateKey(bootNow);
  var MAX_KEY = addDays(TODAY_KEY, MAX_DAYS);
  var BOOT_NOW = bootNow.getHours() * 60 + bootNow.getMinutes();
  var NOW_MIN = BOOT_NOW;

  function refreshToday() {
    var now = new Date();
    var k = dateKey(now);
    if (k !== TODAY_KEY) {
      TODAY_KEY = k;
      MAX_KEY = addDays(TODAY_KEY, MAX_DAYS);
      if (state && state.date < TODAY_KEY) state.date = TODAY_KEY;
    }
    NOW_MIN = now.getHours() * 60 + now.getMinutes();
  }

  /* ---------- Зоны, места, длительности, цены ---------- */
  var STATIONS = [];
  var STATION = {};
  (function () {
    for (var i = 1; i <= 10; i++) {
      var id = "pc-" + i;
      var name = "ПК " + pad2(i);
      STATIONS.push(id);
      STATION[id] = { id: id, zone: "hall", name: name, short: name };
    }
    STATIONS.push("ps5");
    STATION.ps5 = { id: "ps5", zone: "ps5", name: "PlayStation 5", short: "PS5" };
    STATIONS.push("retro-sega", "retro-nes");
    STATION["retro-sega"] = { id: "retro-sega", zone: "retro", name: "Sega Mega Drive", short: "Sega" };
    STATION["retro-nes"] = { id: "retro-nes", zone: "retro", name: "NES-совместимая приставка", short: "NES" };
  })();

  var ZONES = {
    hall: {
      title: "Общий зал", mapTitle: "Общий зал · 10 ПК",
      seats: ["pc-1", "pc-2", "pc-3", "pc-4", "pc-5", "pc-6", "pc-7", "pc-8", "pc-9", "pc-10"]
    },
    ps5: { title: "Консольная зона", mapTitle: "Консольная зона · PS5", seats: ["ps5"] },
    retro: { title: "Ретро-уголок", mapTitle: "Ретро-уголок · 2 приставки", seats: ["retro-sega", "retro-nes"] },
    club: { title: "Весь клуб", mapTitle: "Весь клуб · аренда целиком", seats: ["club"] }
  };
  var MAP_ZONES = ["hall", "ps5", "retro"];

  var DURATIONS = {
    hall: [{ m: 60, label: "1 час" }, { m: 180, label: "3 часа · пакет" }, { m: 300, label: "5 часов · пакет" }],
    ps5: [{ m: 60, label: "1 час" }, { m: 180, label: "3 часа · пакет" }],
    retro: [{ m: 60, label: "1 час" }, { m: 120, label: "2 часа" }, { m: 180, label: "3 часа" }],
    club: [{ m: 60, label: "1 час" }, { m: 180, label: "3 часа" }, { m: 300, label: "5 часов" }, { m: 720, label: "12 часов" }]
  };

  /* Прайс клуба от 17.10.2026: будни/выходные, до/после 18:00 */
  var PRICES = {
    hall: {
      weekday: { before: { 60: 110, 180: 280, 300: 460 }, after: { 60: 130, 180: 320, 300: 520 } },
      weekend: { before: { 60: 130, 180: 320, 300: 520 }, after: { 60: 140, 180: 340, 300: 560 } }
    },
    ps5: {
      weekday: { before: { 60: 270, 180: 600 }, after: { 60: 290, 180: 650 } },
      weekend: { before: { 60: 290, 180: 650 }, after: { 60: 320, 180: 670 } }
    },
    club: { any: { 60: 1000, 180: 3000, 300: 5000, 720: 10000 } }
  };

  function durationLabel(zone, dur) {
    var list = DURATIONS[zone] || [], i;
    for (i = 0; i < list.length; i++) if (list[i].m === dur) return list[i].label;
    return (dur / 60) + " ч";
  }

  function estimateFor(zone, date, start, dur) {
    var out = { price: null, tariff: "", durLabel: durationLabel(zone, dur) };
    if (zone === "club") {
      out.price = PRICES.club.any[dur] != null ? PRICES.club.any[dur] : null;
      out.tariff = "аренда всего клуба";
      return out;
    }
    if (zone === "retro") { out.tariff = "ретро-уголок"; return out; }
    var table = (PRICES[zone] || {})[isWeekend(date) ? "weekend" : "weekday"];
    if (!table) return out;
    var before = start < 18 * 60;
    var row = table[before ? "before" : "after"];
    out.price = row && row[dur] != null ? row[dur] : null;
    out.tariff = (isWeekend(date) ? "выходные" : "будни") + " · " + (before ? "до 18:00" : "после 18:00");
    return out;
  }

  /* ---------- Занятость: демо-слоты + заявки пользователя ---------- */
  var FUTURE_SLOTS = [[600, 120], [840, 180], [1080, 180], [1230, 150], [1320, 120]];
  /* Сегодня: часть мест занята прямо сейчас, часть — позже. Время считается от момента загрузки страницы. */
  var TODAY_PLAN = [
    { seat: "pc-1", nowOff: -35, endOff: 55 },
    { seat: "pc-2", laterOff: 70, endOff: 200 },
    { seat: "pc-4", nowOff: -50, endOff: 120 },
    { seat: "pc-6", nowOff: -90, endOff: 35 },
    { seat: "pc-7", laterOff: 130, endOff: 300 },
    { seat: "pc-9", nowOff: -20, endOff: 85 },
    { seat: "ps5", nowOff: -30, endOff: 80 },
    { seat: "retro-sega", laterOff: 60, endOff: 180 }
  ];
  var todaySeed = null;

  function getTodaySeed(seatId) {
    if (!todaySeed) {
      todaySeed = {};
      TODAY_PLAN.forEach(function (p) {
        var start = p.nowOff != null ? Math.max(0, BOOT_NOW + p.nowOff) : BOOT_NOW + p.laterOff;
        var end = BOOT_NOW + p.endOff;
        if (p.nowOff != null && end > DAY) end = DAY + 30; // занято «до» + 30 минут после полуночи, если сейчас почти ночь
        if (end > start + 15) (todaySeed[p.seat] = todaySeed[p.seat] || []).push({ kind: "seed", start: start, end: end });
      });
    }
    return todaySeed[seatId] || [];
  }
  function hashStr(str) {
    var h = 2166136261, i;
    for (i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
  }
  function futureSeed(dayKey, seatId) {
    var h = hashStr(dayKey + "|" + seatId), out = [];
    var idx = h % FUTURE_SLOTS.length;
    if (h % 5 < 2) {
      var sl = FUTURE_SLOTS[idx];
      out.push({ kind: "seed", start: sl[0], end: sl[0] + sl[1] });
    }
    if (h % 17 === 0) {
      var j = (idx + 2) % FUTURE_SLOTS.length, s2 = FUTURE_SLOTS[j];
      var overlaps = out.some(function (o) { return s2[0] < o.end && o.start < s2[0] + s2[1]; });
      if (!overlaps) out.push({ kind: "seed", start: s2[0], end: s2[0] + s2[1] });
    }
    return out;
  }
  function getBaseEntries(dayKey, seatId) {
    var out = [], i;
    var seeds = dayKey === TODAY_KEY ? getTodaySeed(seatId) : futureSeed(dayKey, seatId);
    for (i = 0; i < seeds.length; i++) out.push({ kind: "seed", start: seeds[i].start, end: seeds[i].end });
    if (state && state.my) {
      for (i = 0; i < state.my.length; i++) {
        var b = state.my[i];
        if (b.date === dayKey && b.seat === seatId) out.push({ kind: "play", id: b.id, start: b.start, end: b.start + b.dur, title: b.name });
      }
    }
    return out;
  }
  /* Все интервалы места относительно полуночи выбранного дня: захватываем хвосты соседних суток */
  function dayEntries(seatId, dayKey) {
    var out = [], offs = [-1, 0, 1], a, i;
    for (a = 0; a < offs.length; a++) {
      var off = offs[a], key = addDays(dayKey, off), shift = off * DAY;
      var list = getBaseEntries(key, seatId);
      for (i = 0; i < list.length; i++) {
        out.push({ kind: list[i].kind, id: list[i].id, title: list[i].title, start: list[i].start + shift, end: list[i].end + shift, date: key });
      }
    }
    return out;
  }
  function entriesOnDay(seatId, dayKey) {
    return dayEntries(seatId, dayKey).filter(function (e) { return e.end > 0 && e.start < DAY; })
      .sort(function (a, b) { return a.start - b.start; });
  }
  function checkSlot(zone, seatId, dayKey, start, dur) {
    var end = start + dur, conflicts = [], ids = zone === "club" ? STATIONS : [seatId], i, j;
    for (i = 0; i < ids.length; i++) {
      var list = dayEntries(ids[i], dayKey);
      for (j = 0; j < list.length; j++) {
        var e = list[j];
        if (e.start < end && start < e.end) conflicts.push({ seat: ids[i], entry: e });
      }
    }
    conflicts.sort(function (a, b) { return a.entry.start - b.entry.start; });
    return conflicts;
  }
  function entryWindow(e) {
    if (e.start < 0) return "до " + fmtMin(e.end);
    if (e.end > DAY) return fmtMin(e.start) + "–" + fmtMin(e.end) + " (+1)";
    return fmtMin(e.start) + "–" + fmtMin(e.end);
  }
  function describeConflict(zone, conflicts) {
    if (!conflicts.length) return "";
    if (zone === "club") {
      var parts = conflicts.slice(0, 3).map(function (c) {
        return STATION[c.seat].short + " (" + entryWindow(c.entry) + ")";
      });
      return "В клубе на это время уже занято: " + parts.join(", ") +
        (conflicts.length > 3 ? " и ещё " + (conflicts.length - 3) : "") + ". Для аренды выберите другое время.";
    }
    var e = conflicts[0].entry;
    return "На выбранное время место уже занято (" + entryWindow(e) + "). Выберите другое место или время.";
  }

  /* Статус места на выбранный день и время начала: что с ним происходит именно в этот слот */
  function seatStatus(seatId, dayKey, atMin) {
    var entries = entriesOnDay(seatId, dayKey), i;
    var at = (typeof atMin === "number") ? atMin : (dayKey === TODAY_KEY ? NOW_MIN : 0);
    for (i = 0; i < entries.length; i++) {
      if (entries[i].start <= at && at < entries[i].end) {
        return entries[i].kind === "play"
          ? { cls: "is-mine", text: "ваша бронь до " + fmtMin(entries[i].end) }
          : { cls: "is-busy", text: "занят до " + fmtMin(entries[i].end) };
      }
    }
    for (i = 0; i < entries.length; i++) {
      if (entries[i].start > at) {
        var nx = entries[i];
        return nx.kind === "play"
          ? { cls: "is-mine", text: "ваша заявка с " + fmtMin(nx.start) }
          : { cls: "", text: "свободен до " + fmtMin(nx.start) };
      }
    }
    return { cls: "", text: "свободен" };
  }

  /* ---------- Хранилище ---------- */
  function loadList(key) {
    try {
      var raw = window.localStorage.getItem(key);
      var arr = raw ? JSON.parse(raw) : [];
      return Array.isArray(arr) ? arr : [];
    } catch (e) { return []; }
  }
  function saveList(key, arr) {
    try { window.localStorage.setItem(key, JSON.stringify(arr)); return true; }
    catch (e) { return false; }
  }
  function makeId(prefix, list) {
    var id = "";
    do {
      id = prefix + "-" + Math.random().toString(36).slice(2, 6).toUpperCase().replace(/[^A-Z0-9]/g, "0");
    } while (list.some(function (x) { return x.id === id; }));
    return id;
  }

  /* ---------- Состояние формы игры ---------- */
  var state = {
    zone: "hall", seat: "pc-1", date: TODAY_KEY, start: 0, dur: 60,
    my: loadList(STORE_PLAY).filter(function (b) {
      return b && b.id && b.date && VALID_SEAT(b.seat) && typeof b.start === "number" && typeof b.dur === "number";
    }),
    lastPlay: null, apps: loadList(STORE_CUP), lastCup: null
  };
  function VALID_SEAT(seatId) { return seatId === "club" || !!STATION[seatId]; }

  (function initDefaultSlot() {
    var now = new Date();
    var mins = now.getHours() * 60 + now.getMinutes();
    var rounded = nextSlotMin(mins);
    if (rounded >= DAY) { state.date = addDays(dateKey(now), 1); state.start = 0; }
    else { state.date = dateKey(now); state.start = rounded; }
    if (state.date > MAX_KEY) state.date = MAX_KEY;
  })();

  var bronDate = $("#bronDate"), playDate = $("#playDate");
  var playForm = $("#playForm"), playZone = $("#playZone"), playSeat = $("#playSeat");
  var playDur = $("#playDur"), playStart = $("#playStart"), playName = $("#playName");
  var playContact = $("#playContact"), playNote = $("#playNote"), playConsent = $("#playConsent");
  var playError = $("#playError"), playEstimate = $("#playEstimate"), playDone = $("#playDone");
  var hallMap = $("#hallMap"), hallTitle = $("#hallMapTitle"), seatInfo = $("#seatInfo");
  var seatBtns = $$(".seat", hallMap);
  var ztabs = $$(".ztab");
  var hasPlay = !!(playForm && playZone && playSeat && playDur && playDate && playStart && hallMap && seatInfo);
  var hasCup = !!$("#cupForm");

  function chooseSeat(zone) {
    if (zone === "club") return "club";
    var list = ZONES[zone].seats, i;
    for (i = 0; i < list.length; i++) {
      if (!checkSlot(zone, list[i], state.date, state.start, state.dur).length) return list[i];
    }
    return list[0];
  }

  function rebuildDurSelect() {
    var list = DURATIONS[state.zone] || DURATIONS.hall, i, ok = false;
    for (i = 0; i < list.length; i++) if (list[i].m === state.dur) ok = true;
    if (!ok) state.dur = list[0].m;
    playDur.innerHTML = "";
    for (i = 0; i < list.length; i++) {
      var o = document.createElement("option");
      o.value = String(list[i].m);
      o.textContent = list[i].label;
      playDur.appendChild(o);
    }
    playDur.value = String(state.dur);
  }

  function rebuildSeatSelect() {
    var seats = ZONES[state.zone].seats, i;
    if (seats.indexOf(state.seat) < 0) state.seat = chooseSeat(state.zone);
    playSeat.innerHTML = "";
    for (i = 0; i < seats.length; i++) {
      var sid = seats[i], o = document.createElement("option");
      o.value = sid;
      if (state.zone === "club") o.textContent = "Весь клуб целиком";
      else {
        var st = seatStatus(sid, state.date, state.start);
        o.textContent = STATION[sid].name + " · " + st.text;
      }
      playSeat.appendChild(o);
    }
    playSeat.value = state.seat;
  }

  function renderMap() {
    $$(".hz", hallMap).forEach(function (z) {
      var zone = z.getAttribute("data-zone");
      var active = state.zone === "club" ? true : state.zone === zone;
      z.classList.toggle("is-active", active);
    });
    seatBtns.forEach(function (btn) {
      var sid = btn.getAttribute("data-seat");
      if (!STATION[sid]) return;
      var st = seatStatus(sid, state.date, state.start);
      btn.classList.remove("is-busy", "is-mine", "is-active");
      if (st.cls) btn.classList.add(st.cls);
      var active = state.zone !== "club" && state.seat === sid;
      btn.classList.toggle("is-active", active);
      btn.setAttribute("aria-pressed", active ? "true" : "false");
      var stEl = $(".seat__st", btn);
      if (stEl) stEl.textContent = st.text;
      btn.setAttribute("aria-label", STATION[sid].name + " — " + st.text + ". Нажмите, чтобы выбрать для заявки.");
    });
    ztabs.forEach(function (t) {
      var on = t.getAttribute("data-zone") === state.zone;
      t.classList.toggle("is-active", on);
      t.setAttribute("aria-pressed", on ? "true" : "false");
    });
    if (hallTitle) hallTitle.textContent = state.zone === "club" ? "Весь клуб · аренда" : ZONES[state.zone].mapTitle;
    if (hallMap) hallMap.setAttribute("data-zone", state.zone);
  }

  function renderEstimate() {
    if (!playEstimate) return;
    var zone = state.zone, est = estimateFor(zone, state.date, state.start, state.dur);
    var end = state.start + state.dur;
    var conflicts = checkSlot(zone, state.seat, state.date, state.start, state.dur);
    var priceHtml, priceCls = "estimate__price";
    if (est.price != null) priceHtml = fmtNum(est.price) + " ₽";
    else { priceHtml = "уточнит администратор"; priceCls += " is-text"; }
    var label = "<b>" + esc(est.tariff) + "</b>" + esc(est.durLabel) +
      ((zone === "hall" || zone === "ps5") ? " · ориентир по времени начала" : "");
    var checkCls = "estimate__check", checkText;
    if (conflicts.length) {
      checkCls += " is-bad";
      checkText = describeConflict(zone, conflicts);
    } else if (zone === "club") {
      checkCls += " is-ok";
      checkText = "Свободно для аренды: " + fmtRange(state.start, end) + " · вся техника и зал свободны";
    } else {
      checkCls += " is-ok";
      checkText = "Свободно: " + fmtRange(state.start, end) + " · " + STATION[state.seat].name;
    }
    playEstimate.innerHTML =
      '<div class="estimate__label">' + label + "</div>" +
      '<div class="' + priceCls + '">' + esc(priceHtml) + "</div>" +
      '<div class="' + checkCls + '">' + esc(checkText) + "</div>";
  }

  function renderSeatInfo() {
    if (!seatInfo) return;
    if (state.zone === "club") {
      var end = state.start + state.dur;
      var conflicts = checkSlot("club", "club", state.date, state.start, state.dur);
      var ok = !conflicts.length;
      seatInfo.innerHTML =
        '<div class="seatinfo__top"><div>' +
          '<span class="label">аренда · весь клуб · ' + esc(state.date === TODAY_KEY ? "сегодня" : fmtDateLong(state.date)) + "</span>" +
          '<h4 class="seatinfo__title">Весь клуб целиком</h4>' +
        "</div>" +
        '<span class="seatinfo__status ' + (ok ? "" : "is-busy") + '">' +
          (ok ? "свободно " + fmtRange(state.start, end) : "на " + fmtRange(state.start, end) + " занято") +
        "</span></div>" +
        '<p class="seatinfo__empty">В аренду входят 10 игровых ПК, PlayStation 5 с диваном и ретро-уголок. ' +
          (ok ? "На выбранное время всё свободно — оставьте заявку, и администратор подтвердит бронь."
              : "Часть мест уже занята: " + esc(describeConflict("club", conflicts))) + "</p>";
      return;
    }
    var s = STATION[state.seat];
    if (!s) return;
    var entries = entriesOnDay(state.seat, state.date);
    var st = seatStatus(state.seat, state.date, state.start);
    var now = new Date();
    var nowMin = now.getHours() * 60 + now.getMinutes();
    var ticks = '<div class="dayline__ticks"><span>00:00</span><span>06:00</span><span>12:00</span><span>18:00</span><span>24:00</span></div>';
    var blocks = entries.map(function (e) {
      var l = Math.max(0, e.start) / DAY * 100, r = Math.min(DAY, e.end) / DAY * 100;
      if (r - l < 0.25) r = Math.min(100, l + 0.25);
      return '<i class="dayline__blk' + (e.kind === "play" ? " is-mine" : "") + '" style="left:' + l.toFixed(3) + '%;width:' + (r - l).toFixed(3) + '%"></i>';
    }).join("");
    var nowMark = state.date === TODAY_KEY ? '<i class="dayline__now" style="left:' + (Math.min(DAY, nowMin) / DAY * 100).toFixed(3) + '%"></i>' : "";
    var listHtml;
    if (!entries.length) {
      listHtml = '<p class="seatinfo__empty">На этот день броней нет — место свободно целиком.</p>';
    } else {
      listHtml = '<div class="seatinfo__list">' + entries.map(function (e) {
        var range = fmtMin(Math.max(0, e.start)) + "–" + fmtMin(e.end) + (e.end > DAY ? " (+1)" : "");
        if (e.kind === "play") {
          return '<span class="si-chip is-mine">ваша заявка · ' + esc(range) +
            ' <button type="button" data-cancel="' + esc(e.id) + '" aria-label="Отменить заявку ' + esc(e.id) + '">отменить</button></span>';
        }
        return '<span class="si-chip is-busy">занято · ' + esc(range) + "</span>";
      }).join("") + "</div>";
    }
    seatInfo.innerHTML =
      '<div class="seatinfo__top"><div>' +
        '<span class="label">расписание места · ' + esc(state.date === TODAY_KEY ? "сегодня" : fmtDateLong(state.date)) + "</span>" +
        '<h4 class="seatinfo__title">' + esc(s.name) + "</h4>" +
      "</div>" +
      '<span class="seatinfo__status ' + (st.cls === "is-busy" ? "is-busy" : st.cls === "is-mine" ? "is-mine" : "") + '">' + esc(st.text) + "</span>" +
      '</div><div class="dayline" aria-hidden="true">' + blocks + nowMark + "</div>" + ticks + listHtml;
  }

  function renderAll() {
    if (!hasPlay) return;
    refreshToday();
    if (!validKey(state.date, TODAY_KEY, MAX_KEY)) state.date = TODAY_KEY;
    /* На сегодня нельзя ставить начало в прошлом: подтягиваем к ближайшему слоту */
    if (state.date === TODAY_KEY && state.start < NOW_MIN) {
      var ns = nextSlotMin(NOW_MIN);
      if (ns >= DAY) { state.date = addDays(TODAY_KEY, 1); state.start = 0; }
      else { state.start = ns; }
    }
    if (!state.seat || !VALID_SEAT(state.seat)) state.seat = "pc-1";
    if (state.zone !== "club" && ZONES[state.zone].seats.indexOf(state.seat) < 0) state.seat = chooseSeat(state.zone);
    if (state.zone === "club") state.seat = "club";

    [bronDate, playDate].forEach(function (inp) {
      if (!inp) return;
      inp.min = TODAY_KEY; inp.max = MAX_KEY;
      if (inp.value !== state.date) inp.value = state.date;
    });
    var prev = $("#bronPrev"), next = $("#bronNext");
    if (prev) prev.disabled = state.date <= TODAY_KEY;
    if (next) next.disabled = state.date >= MAX_KEY;
    if (playStart) {
      var todaySlot = nextSlotMin(NOW_MIN);
      playStart.min = (state.date === TODAY_KEY && todaySlot < DAY) ? fmtMin(todaySlot) : "00:00";
      if (playStart.value !== fmtMin(state.start)) playStart.value = fmtMin(state.start);
    }
    if (playZone.value !== state.zone) playZone.value = state.zone;

    rebuildDurSelect();
    rebuildSeatSelect();
    renderMap();
    renderEstimate();
    renderSeatInfo();
  }

  function setZone(zone, keepSeat) {
    if (!ZONES[zone]) zone = "hall";
    var changed = state.zone !== zone;
    state.zone = zone;
    if (!keepSeat || changed || !ZONES[zone].seats.length) state.seat = chooseSeat(zone);
    renderAll();
  }
  function setDate(k) {
    if (!validKey(k, TODAY_KEY, MAX_KEY)) { renderAll(); return; }
    state.date = k;
    if (k === TODAY_KEY && state.start < NOW_MIN) {
      var r = nextSlotMin(NOW_MIN);
      if (r >= DAY) { state.date = addDays(TODAY_KEY, 1); state.start = 0; }
      else { state.start = r; }
    }
    state.seat = chooseSeat(state.zone);
    renderAll();
  }
  function shiftDate(delta) {
    var k = addDays(state.date, delta);
    if (k < TODAY_KEY || k > MAX_KEY) return;
    setDate(k);
  }
  function setStartFromInput() {
    var m = parseHM(playStart.value);
    if (m == null) return;
    state.start = m;
    state.seat = state.zone === "club" ? "club" : state.seat;
    renderAll();
  }
  function setSeat(zone, seatId) {
    if (!ZONES[zone] || ZONES[zone].seats.indexOf(seatId) < 0) return;
    state.zone = zone;
    state.seat = seatId;
    renderAll();
  }
  /* На узких экранах после смены зоны подкручиваем к её блоку на схеме */
  function focusZoneBlock(zone) {
    if (zone === "club" || !window.matchMedia("(max-width: 760px)").matches) return;
    var el = document.querySelector('.hz[data-zone="' + zone + '"]');
    if (!el) return;
    var r = el.getBoundingClientRect();
    if (r.top < 70 || r.bottom > window.innerHeight - 24) {
      var reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      el.scrollIntoView({ block: "center", behavior: reduce ? "auto" : "smooth" });
    }
  }

  /* ---------- Ошибки формы ---------- */
  function setErr(el, msg) {
    if (!el) return;
    el.textContent = msg || "";
    el.hidden = !msg;
  }
  function markField(input, on) {
    var f = input && input.closest ? input.closest(".field") : null;
    if (f) f.classList.toggle("is-error", !!on);
    if (input) {
      if (on) input.setAttribute("aria-invalid", "true");
      else input.removeAttribute("aria-invalid");
    }
  }
  function markCheck(input, on) {
    var l = input && input.closest ? input.closest(".check") : null;
    if (l) l.classList.toggle("is-error", !!on);
    if (input) {
      if (on) input.setAttribute("aria-invalid", "true");
      else input.removeAttribute("aria-invalid");
    }
  }
  function bindClear(form) {
    if (!form) return;
    form.addEventListener("input", function (e) {
      var t = e.target;
      if (t.closest && t.closest(".field")) markField(t, false);
      if (t.closest && t.closest(".check")) markCheck(t, false);
      setErr($(".form__err", form), "");
    });
    form.addEventListener("change", function (e) {
      var t = e.target;
      if (t.closest && t.closest(".field")) markField(t, false);
      if (t.closest && t.closest(".check")) markCheck(t, false);
    });
  }

  /* ---------- Тексты заявок и отправка ---------- */
  function recPlace(rec) {
    if (rec.zone === "club") return "Весь клуб";
    return (STATION[rec.seat] && STATION[rec.seat].name) || rec.seatName || rec.seat;
  }
  function recPlaceShort(rec) {
    if (rec.zone === "club") return "Весь клуб";
    return (STATION[rec.seat] && STATION[rec.seat].short) || rec.seatName || rec.seat;
  }
  function recDurLabel(rec) { return rec.durLabel || durationLabel(rec.zone, rec.dur); }
  function recPriceLine(rec) {
    return rec.price != null ? fmtNum(rec.price) + " ₽ · " + rec.tariff : "стоимость уточнит администратор";
  }
  function buildPlayMessage(rec) {
    var lines = [
      "Заявка на игру · " + rec.id,
      "Место: " + recPlace(rec) + (rec.zone === "club" ? "" : " (" + ZONES[rec.zone].title + ")"),
      "Дата: " + fmtDateLong(rec.date) + ", " + fmtRange(rec.start, rec.start + rec.dur),
      "Сколько: " + recDurLabel(rec),
      "Ориентир: " + recPriceLine(rec),
      "Имя: " + rec.name,
      "Контакт: " + rec.contact
    ];
    if (rec.note) lines.push("Комментарий: " + rec.note);
    lines.push("Заявка с сайта клуба: " + SITE_URL);
    return lines.join("\n");
  }
  function recSummaryHtml(rec) {
    var lines = [
      "<b>" + esc(fmtDateLong(rec.date)) + "</b> · " + esc(recDurLabel(rec)) + " · " + esc(ZONES[rec.zone].title),
      "Ориентир: " + (rec.price != null ? "<b>" + fmtNum(rec.price) + " ₽</b> · " + esc(rec.tariff) : "стоимость уточнит администратор"),
      "Имя: " + esc(rec.name),
      "Контакт: " + esc(rec.contact)
    ];
    if (rec.note) lines.push("Комментарий: " + esc(rec.note));
    return lines.join("\n");
  }
  function buildCupMessage(rec) {
    var lines = [
      "Заявка на турнир · " + rec.id,
      "Формат: " + rec.type,
      "Дисциплина: " + rec.game,
      "Команда или ник: " + rec.team,
      "Капитан: " + rec.name,
      "Контакт: " + rec.contact
    ];
    if (rec.roster) lines.push("Состав: " + rec.roster);
    if (rec.note) lines.push("Комментарий: " + rec.note);
    lines.push("Заявка с сайта клуба: " + SITE_URL);
    return lines.join("\n");
  }
  function cupSummaryHtml(rec) {
    var lines = [
      "Формат: <b>" + esc(rec.type) + "</b> · дисциплина: <b>" + esc(rec.game) + "</b>",
      "Команда: " + esc(rec.team) + " · капитан: " + esc(rec.name),
      "Контакт: " + esc(rec.contact)
    ];
    if (rec.roster) lines.push("Состав: " + esc(rec.roster));
    if (rec.note) lines.push("Комментарий: " + esc(rec.note));
    return lines.join("\n");
  }

  var toastEl = $("#toast"), toastTimer = null;
  function toast(msg) {
    if (!toastEl) return;
    toastEl.textContent = msg;
    toastEl.classList.add("is-on");
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(function () { toastEl.classList.remove("is-on"); }, 4200);
  }
  function legacyCopy(text) {
    var ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.position = "fixed";
    ta.style.left = "-9999px";
    ta.style.top = "0";
    document.body.appendChild(ta);
    ta.select();
    var ok = false;
    try { ok = document.execCommand("copy"); } catch (e) { ok = false; }
    document.body.removeChild(ta);
    return ok;
  }
  function copyText(text) {
    if (navigator.clipboard && window.isSecureContext) {
      return navigator.clipboard.writeText(text).then(function () { return true; }).catch(function () { return legacyCopy(text); });
    }
    return Promise.resolve(legacyCopy(text));
  }
  function copyAndToast(text, say) {
    copyText(text).then(function (ok) {
      toast(ok ? (say || "Текст заявки скопирован — вставьте его в чат ВК") : "Не удалось скопировать автоматически — текст заявки есть в описании");
    });
  }

  /* ---------- Заявка на игру ---------- */
  function showPlayDone(rec) {
    $("#playDoneCode").textContent = "№ " + rec.id;
    $("#playDoneTitle").textContent = recPlace(rec) + " · " + fmtRange(rec.start, rec.start + rec.dur);
    $("#playDoneSummary").innerHTML = recSummaryHtml(rec);
    playForm.hidden = true;
    playDone.hidden = false;
    try { playDone.focus({ preventScroll: true }); } catch (e) { playDone.focus(); }
  }
  function resetPlayForm() {
    if (!playForm) return;
    playDone.hidden = true;
    playForm.hidden = false;
    [playName, playContact, playNote].forEach(function (el) { if (el) el.value = ""; });
    if (playConsent) playConsent.checked = false;
    markCheck(playConsent, false);
    setErr(playError, "");
    state.seat = chooseSeat(state.zone);
    renderAll();
    if (playName) playName.focus();
  }

  if (hasPlay) {
    bindClear(playForm);

    $$(".ztab").forEach(function (btn) {
      btn.addEventListener("click", function () {
        var zone = btn.getAttribute("data-zone");
        setZone(zone);
        focusZoneBlock(zone);
      });
    });
    seatBtns.forEach(function (btn) {
      btn.addEventListener("click", function () {
        setSeat(btn.getAttribute("data-zone"), btn.getAttribute("data-seat"));
      });
    });
    var bronPrev = $("#bronPrev"), bronNext = $("#bronNext");
    if (bronPrev) bronPrev.addEventListener("click", function () { shiftDate(-1); });
    if (bronNext) bronNext.addEventListener("click", function () { shiftDate(1); });
    [bronDate, playDate].forEach(function (inp) {
      if (inp) inp.addEventListener("change", function () { setDate(inp.value); });
    });
    playZone.addEventListener("change", function () { setZone(playZone.value); });
    playSeat.addEventListener("change", function () {
      if (state.zone === "club") return;
      setSeat(state.zone, playSeat.value);
    });
    playDur.addEventListener("change", function () {
      var v = parseInt(playDur.value, 10);
      if (v > 0) { state.dur = v; renderAll(); }
    });
    playStart.addEventListener("change", setStartFromInput);

    seatInfo.addEventListener("click", function (e) {
      var btn = e.target.closest ? e.target.closest("[data-cancel]") : null;
      if (!btn) return;
      var id = btn.getAttribute("data-cancel"), i;
      for (i = 0; i < state.my.length; i++) {
        if (state.my[i].id === id) {
          state.my.splice(i, 1);
          saveList(STORE_PLAY, state.my);
          renderAll();
          toast("Заявка " + id + " отменена");
          return;
        }
      }
    });

    playForm.addEventListener("submit", function (e) {
      e.preventDefault();
      if (playError) setErr(playError, "");
      [playDate, playStart, playSeat, playName, playContact, playConsent].forEach(function (el) {
        if (!el) return;
        if (el === playConsent) markCheck(el, false); else markField(el, false);
      });
      refreshToday();

      var zone = ZONES[playZone.value] ? playZone.value : "hall";
      var date = playDate.value;
      var start = parseHM(playStart.value);
      var dur = parseInt(playDur.value, 10) || 60;
      var seat = playSeat.value;
      var name = playName.value.trim();
      var contact = playContact.value.trim();
      var note = playNote.value.trim();
      var bad = null, msg = "";

      if (!validKey(date, TODAY_KEY, MAX_KEY)) { bad = playDate; msg = "Выберите дату в пределах ближайших 30 дней."; }
      else if (start == null) { bad = playStart; msg = "Укажите время начала."; }
      else if (date === TODAY_KEY && start < NOW_MIN) { bad = playStart; msg = "Это время уже прошло — выберите более позднее или другую дату."; }
      else if (!ZONES[zone].seats.some(function (x) { return x === seat || (zone === "club" && seat === "club"); }) && seat !== "club") { bad = playSeat; msg = "Выберите место на схеме."; }
      else if (name.length < 2) { bad = playName; msg = "Напишите имя — как к вам обращаться."; }
      else if (contact.length < 4) { bad = playContact; msg = "Оставьте телефон или ссылку на ВК для ответа."; }
      else if (!playConsent.checked) { bad = playConsent; msg = "Нужно согласие на обработку контактов, чтобы администратор ответил по заявке."; }

      if (!msg) {
        var conflicts = checkSlot(zone, seat, date, start, dur);
        if (conflicts.length) { bad = playSeat; msg = describeConflict(zone, conflicts); }
      }
      if (msg) {
        if (bad === playConsent) markCheck(bad, true); else if (bad) markField(bad, true);
        setErr(playError, msg);
        if (bad && bad.focus) bad.focus();
        return;
      }

      var est = estimateFor(zone, date, start, dur);
      var rec = {
        id: makeId("INK", state.my), kind: "play", zone: zone, seat: zone === "club" ? "club" : seat,
        date: date, start: start, dur: dur, name: name, contact: contact, note: note,
        price: est.price, tariff: est.tariff, durLabel: est.durLabel, createdAt: Date.now()
      };
      state.my.push(rec);
      state.zone = zone;
      state.seat = zone === "club" ? "club" : seat;
      state.date = date;
      state.start = start;
      state.dur = dur;
      state.lastPlay = rec;
      var saved = saveList(STORE_PLAY, state.my);
      renderAll();
      showPlayDone(rec);
      if (!saved) toast("Браузер не сохранил заявку — скопируйте её текст и отправьте в ВК");
    });

    var playAgain = $("#playAgain");
    if (playAgain) playAgain.addEventListener("click", resetPlayForm);
    var playCopy = $("#playCopy");
    if (playCopy) playCopy.addEventListener("click", function () {
      if (state.lastPlay) copyAndToast(buildPlayMessage(state.lastPlay));
    });
    var playVk = $("#playVk");
    if (playVk) playVk.addEventListener("click", function () {
      if (state.lastPlay) copyAndToast(buildPlayMessage(state.lastPlay));
      // ссылка ведёт в чат сообщества; preventDefault не нужен — откроется в новой вкладке
    });
    if (playVk) playVk.setAttribute("href", VK_CHAT);

    state.seat = chooseSeat(state.zone);
    renderAll();
    window.setInterval(function () {
      if (playForm.hidden) return;
      var wasToday = state.date === TODAY_KEY;
      refreshToday();
      if (wasToday) { renderMap(); rebuildSeatSelect(); renderSeatInfo(); renderEstimate(); }
    }, 60000);
  }

  /* ---------- Отдельная заявка на турнир ---------- */
  var cupForm = $("#cupForm");
  if (cupForm) {
    var cupType = $("#cupType"), cupGame = $("#cupGame"), cupTeam = $("#cupTeam"), cupName = $("#cupName");
    var cupContact = $("#cupContact"), cupRoster = $("#cupRoster"), cupNote = $("#cupNote"), cupConsent = $("#cupConsent");
    var cupError = $("#cupError"), cupDone = $("#cupDone");
    bindClear(cupForm);

    cupForm.addEventListener("submit", function (e) {
      e.preventDefault();
      if (cupError) setErr(cupError, "");
      [cupTeam, cupName, cupContact].forEach(function (el) { markField(el, false); });
      markCheck(cupConsent, false);

      var team = cupTeam.value.trim(), name = cupName.value.trim(), contact = cupContact.value.trim();
      var roster = cupRoster.value.trim(), note = cupNote.value.trim();
      var bad = null, msg = "";

      if (team.length < 2) { bad = cupTeam; msg = "Напишите название команды или ник."; }
      else if (name.length < 2) { bad = cupName; msg = "Укажите имя капитана."; }
      else if (contact.length < 4) { bad = cupContact; msg = "Оставьте телефон или ссылку на ВК для ответа."; }
      else if (!cupConsent.checked) { bad = cupConsent; msg = "Нужно согласие на обработку контактов, чтобы администратор ответил по заявке."; }

      if (msg) {
        if (bad === cupConsent) markCheck(bad, true); else if (bad) markField(bad, true);
        setErr(cupError, msg);
        if (bad && bad.focus) bad.focus();
        return;
      }

      var rec = {
        id: makeId("CUP", state.apps), kind: "cup", type: cupType.value, game: cupGame.value,
        team: team, name: name, contact: contact, roster: roster, note: note, createdAt: Date.now()
      };
      state.apps.push(rec);
      state.lastCup = rec;
      var saved = saveList(STORE_CUP, state.apps);

      $("#cupDoneCode").textContent = "№ " + rec.id;
      $("#cupDoneTitle").textContent = rec.game + " · " + rec.team;
      $("#cupDoneSummary").innerHTML = cupSummaryHtml(rec);
      cupForm.hidden = true;
      cupDone.hidden = false;
      try { cupDone.focus({ preventScroll: true }); } catch (err) { cupDone.focus(); }
      if (!saved) toast("Браузер не сохранил заявку — скопируйте её текст и отправьте в ВК");
    });

    var cupAgain = $("#cupAgain");
    if (cupAgain) cupAgain.addEventListener("click", function () {
      cupDone.hidden = true;
      cupForm.hidden = false;
      [cupTeam, cupName, cupContact, cupRoster, cupNote].forEach(function (el) { el.value = ""; });
      cupConsent.checked = false;
      markCheck(cupConsent, false);
      setErr(cupError, "");
      cupTeam.focus();
    });
    var cupCopy = $("#cupCopy");
    if (cupCopy) cupCopy.addEventListener("click", function () {
      if (state.lastCup) copyAndToast(buildCupMessage(state.lastCup));
    });
    var cupVk = $("#cupVk");
    if (cupVk) {
      cupVk.setAttribute("href", VK_CHAT);
      cupVk.addEventListener("click", function () {
        if (state.lastCup) copyAndToast(buildCupMessage(state.lastCup));
      });
    }
  }
})();
