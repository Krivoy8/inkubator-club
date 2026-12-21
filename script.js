/* ИНКУБАТОР — интерактив: интро, reveal, sticky-хедер, меню, статус 24/7, карта */
(function () {
  "use strict";

  /* ---- Интро при первом заходе за сессию ---- */
  var intro = document.getElementById("intro");
  var reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var seen = false;
  try { seen = window.sessionStorage.getItem("ink-intro") === "1"; } catch (e) {}
  if (!seen && !reduce) document.documentElement.classList.add("first-visit");

  function enterClub() {
    document.body.classList.remove("intro-lock");
    document.body.classList.add("loaded");
    // Глитч на первом заходе — запускаем после того, как интро ушло
    if (document.documentElement.classList.contains("first-visit")) {
      var delay = (intro && !reduce && !seen) ? 620 : 120;
      window.setTimeout(function () {
        document.documentElement.classList.add("glitch-play");
      }, delay);
    }
    try { window.sessionStorage.setItem("ink-intro", "1"); } catch (e) {}
  }

  if (!intro || reduce || seen) {
    if (intro && intro.parentNode) intro.parentNode.removeChild(intro);
    enterClub();
  } else {
    document.body.classList.add("intro-lock");
    var num = intro.querySelector(".intro__num");
    var fill = intro.querySelector(".intro__bar i");
    var word = intro.querySelector(".intro__word");
    var DUR = 1150, t0 = null, done = false;
    var chars = "АБВГДЕЖЗИКЛМНОПРСТУФХЦЧШЭЮЯ0123456789#%*+";
    var targetWord = (word && (word.getAttribute("data-text") || word.textContent.trim())) || "ИНКУБАТОР";
    var scrambleStart = null;
    var scrambleDur = 900;

    var finish = function () {
      if (done) return;
      done = true;
      intro.classList.add("gone");
      enterClub();
      window.setTimeout(function () {
        if (intro.parentNode) intro.parentNode.removeChild(intro);
      }, 1000);
    };

    var step = function (t) {
      if (t0 === null) t0 = t;
      var p = Math.min(1, (t - t0) / DUR);
      var e = 1 - Math.pow(1 - p, 3); // easeOutCubic

      // decode/scramble слова "ИНКУБАТОР"
      if (word) {
        if (!scrambleStart) scrambleStart = t;
        var sp = Math.min(1, (t - scrambleStart) / scrambleDur);
        var out = "";
        for (var i = 0; i < targetWord.length; i++) {
          var reveal = sp * targetWord.length - i;
          if (reveal > 0.8) out += targetWord.charAt(i);
          else out += chars.charAt(Math.floor(Math.random() * chars.length));
        }
        word.textContent = (sp >= 1) ? targetWord : out;
        if (sp >= 1 && !word.classList.contains("is-hit")) word.classList.add("is-hit");
      }

      if (num) num.textContent = ("00" + Math.round(e * 100)).slice(-3);
      if (fill) fill.style.width = (e * 100) + "%";
      if (p < 1) window.requestAnimationFrame(step); else { if (word) word.textContent = targetWord; finish(); }
    };

    window.requestAnimationFrame(step);
    window.setTimeout(finish, DUR + 1400); // страховка
  }

  /* Sticky-хедер */
  var bar = document.querySelector(".topbar");
  var onScroll = function () {
    if (!bar) return;
    bar.classList.toggle("is-stuck", window.scrollY > 24);
  };
  window.addEventListener("scroll", onScroll, { passive: true });
  onScroll();

  /* Reveal по скроллу */
  var io = new IntersectionObserver(
    function (entries) {
      entries.forEach(function (e) {
        if (e.isIntersecting) {
          e.target.classList.add("in");
          io.unobserve(e.target);
        }
      });
    },
    { threshold: 0.12, rootMargin: "0px 0px -6% 0px" }
  );
  document.querySelectorAll(".reveal").forEach(function (el, i) {
    el.style.transitionDelay = Math.min(i % 6, 5) * 45 + "ms";
    io.observe(el);
  });

  /* Мобильное меню «Разделы» */
  var menu = document.getElementById("menu");
  var openBtn = document.getElementById("menuOpen");
  var closeBtn = document.getElementById("menuClose");

  function setMenu(on) {
    if (!menu) return;
    menu.classList.toggle("on", on);
    menu.setAttribute("aria-hidden", on ? "false" : "true");
    document.body.classList.toggle("menu-open", on);
    if (openBtn) openBtn.setAttribute("aria-expanded", on ? "true" : "false");
  }

  if (openBtn) openBtn.addEventListener("click", function () { setMenu(true); });
  if (closeBtn) closeBtn.addEventListener("click", function () { setMenu(false); });
  if (menu) {
    menu.querySelectorAll("a").forEach(function (a) {
      a.addEventListener("click", function () { setMenu(false); });
    });
  }
  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape") setMenu(false);
  });

  /* Год в футере */
  var y = document.querySelector("[data-year]");
  if (y) y.textContent = new Date().getFullYear();

  /* Статус работы: клуб открыт круглосуточно (24/7) */
  var live = document.getElementById("live");
  if (live) {
    live.classList.remove("is-closed");
    var txt = live.querySelector("[data-live]");
    if (txt) txt.textContent = "Открыто · 24/7";
  }

  /* ---- Карта клуба (Leaflet). Метка привязана к реальным координатам ---- */
  (function () {
    var el = document.getElementById("clubMap");
    if (!el || !window.L) return;

    var CLUB = [53.9982412, 86.5521071]; // Киселёвск, ул. 50 лет города, 29а — здание библиотеки, вход в подвал

    var map = L.map(el, {
      zoomControl: true,
      scrollWheelZoom: false, // колесо мыши не перехватывает прокрутку страницы
      attributionControl: true
    });
    map.fitBounds([[53.995441, 86.546107], [54.001041, 86.558107]]);
    if (map.zoomControl) map.zoomControl.setPosition("topright");

    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>'
    }).addTo(map);

    var icon = L.divIcon({
      className: "club-pin-wrap",
      html: '<span class="club-pin">' +
              '<svg class="club-pin__ico" width="26" height="34" viewBox="0 0 26 34" fill="none" aria-hidden="true">' +
                '<path d="M13 0C5.82 0 0 5.82 0 13c0 8.6 13 21 13 21s13-12.4 13-21C26 5.82 20.18 0 13 0Z" fill="#ff3b2f"/>' +
                '<circle cx="13" cy="13" r="5.4" fill="#2a0503"/>' +
                '<circle cx="11.2" cy="11.2" r="1.7" fill="#ffb4ab"/>' +
              '</svg>' +
              '<span class="club-pin__tag">ИНКУБАТОР</span>' +
            '</span>',
      iconSize: [0, 0],
      iconAnchor: [0, 0]
    });
    L.marker(CLUB, { icon: icon, keyboard: false, alt: "ИнкубатоР — Киселёвск, ул. 50 лет города, 29а" }).addTo(map);
    if (map.attributionControl) map.attributionControl.setPrefix("");

    // корректный расчёт размеров, когда секция реально показана
    var refresh = function () { map.invalidateSize(); };
    window.addEventListener("load", refresh);
    window.addEventListener("resize", refresh);
    if ("IntersectionObserver" in window) {
      var io = new IntersectionObserver(function (entries) {
        entries.forEach(function (e) { if (e.isIntersecting) { refresh(); io.disconnect(); } });
      });
      io.observe(el);
    }
  })();
})();
