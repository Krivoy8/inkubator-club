/* ИНКУБАТОР — hero-сцена: прогресс скролла → CSS-переменная --p.
   Вся анимация (портал с фото зала, кольцо, чипы, разлёт букв) описана
   в styles.css и интерполируется от --p, поэтому JS только считает прогресс. */
(function () {
  "use strict";

  var stage = document.getElementById("stage");
  var pin = document.getElementById("heroPin");
  if (!stage || !pin) return;

  var reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var narrow = window.matchMedia("(max-width: 900px)");
  var precise = window.matchMedia("(pointer: fine)");

  /* ?p=0.42 — заморозить сцену для отладки/скриншотов */
  var frozen = null;
  try {
    var raw = new URLSearchParams(window.location.search).get("p");
    if (raw !== null && raw !== "" && !isNaN(parseFloat(raw))) {
      frozen = Math.min(1, Math.max(0, parseFloat(raw)));
    }
  } catch (e) {}

  function enabled() {
    return !reduce && !narrow.matches && precise.matches;
  }

  var target = 0;
  var current = 0;
  var painted = -1;
  var raf = 0;

  function measure() {
    var total = stage.offsetHeight - window.innerHeight;
    if (total <= 0) return 0;
    var passed = -stage.getBoundingClientRect().top;
    return Math.min(1, Math.max(0, passed / total));
  }

  function paint() {
    raf = 0;
    if (frozen !== null) {
      current = target = frozen;
    } else {
      current += (target - current) * 0.2;
      if (Math.abs(target - current) < 0.0004) current = target;
    }
    // округляем, чтобы не дёргать стиль на микроколебаниях
    var v = Math.round(current * 1000) / 1000;
    if (v !== painted) {
      pin.style.setProperty("--p", v);
      painted = v;
    }
    if (current !== target) schedule();
  }

  function schedule() {
    if (!raf) raf = window.requestAnimationFrame(paint);
  }

  function onScroll() {
    if (!enabled()) return;
    target = measure();
    schedule();
  }

  if (!enabled()) {
    pin.style.removeProperty("--p");
    return;
  }

  window.addEventListener("scroll", onScroll, { passive: true });
  window.addEventListener("resize", onScroll);
  window.addEventListener("load", onScroll);

  // старт без анимации «догоняния»: сразу в текущую точку
  target = current = measure();
  painted = -1;
  if (frozen !== null) target = current = frozen;
  paint();
})();
