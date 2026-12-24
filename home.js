/*
 * FairTable home motion.
 * Typing hero, gallery note carousel and scroll reveal only.
 * Negotiation, private mandates and approvals stay in core.js and app.js.
 * Reduced motion gets a static hero, no autoplay and instant reveal.
 */
(function () {
  "use strict";

  var reduced = window.matchMedia("(prefers-reduced-motion: reduce)");

  /* ---------- Theme ---------- */
  var themeButton = document.getElementById("theme-button");
  function paintThemeButton() {
    if (!themeButton) return;
    var dark = document.documentElement.dataset.theme === "dark";
    themeButton.setAttribute("aria-pressed", dark ? "true" : "false");
    themeButton.setAttribute("aria-label", dark ? "Switch to light mode" : "Switch to dark mode");
    themeButton.title = dark ? "Light mode" : "Dark mode";
  }
  if (themeButton) {
    paintThemeButton();
    themeButton.addEventListener("click", function () {
      var next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
      document.documentElement.dataset.theme = next;
      try { localStorage.setItem("fairtable-theme", next); } catch (e) {}
      paintThemeButton();
    });
  }

  /* ---------- Scroll reveal ---------- */
  var revealEls = document.querySelectorAll(".reveal");
  if (reduced.matches || !("IntersectionObserver" in window)) {
    revealEls.forEach(function (el) { el.classList.add("is-revealed"); });
  } else {
    var revealObserver = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting) {
          entry.target.classList.add("is-revealed");
          revealObserver.unobserve(entry.target);
        }
      });
    }, { threshold: 0.12, rootMargin: "0px 0px -6% 0px" });
    revealEls.forEach(function (el) { revealObserver.observe(el); });
  }

  /* ---------- Typing hero ---------- */
  var phraseEl = document.getElementById("typing-phrase");
  var typingWrap = phraseEl ? phraseEl.closest(".typing-wrap") : null;
  var phrases = [
    { text: "checks terms before price.", tone: "green" },
    { text: "seals private limits.", tone: "green" },
    { text: "approves the exact sheet.", tone: "green" }
  ];

  if (phraseEl && reduced.matches) { phraseEl.textContent = phrases[0].text; }
  if (phraseEl && typingWrap && !reduced.matches) {
    var phraseIndex = 0;
    var charIndex = phrases[0].text.length;
    var deleting = false;
    var heroVisible = true;
    var timer = null;

    function schedule(delay) {
      window.clearTimeout(timer);
      timer = window.setTimeout(tick, delay);
    }

    function tick() {
      if (document.hidden || !heroVisible) {
        schedule(400);
        return;
      }
      var current = phrases[phraseIndex];
      if (!deleting) {
        charIndex += 1;
        phraseEl.textContent = current.text.slice(0, charIndex);
        if (charIndex >= current.text.length) {
          deleting = true;
          schedule(1900);
        } else {
          var justTyped = current.text.charAt(charIndex - 1);
          schedule(justTyped === " " ? 95 : 42 + Math.random() * 38);
        }
        return;
      }
      charIndex -= 1;
      phraseEl.textContent = current.text.slice(0, Math.max(charIndex, 0));
      if (charIndex <= 0) {
        deleting = false;
        phraseIndex = (phraseIndex + 1) % phrases.length;
        typingWrap.setAttribute("data-tone", phrases[phraseIndex].tone);
        schedule(140);
      } else {
        schedule(26);
      }
    }

    /* Start from the full first phrase, hold, then rotate. */
    deleting = true;
    schedule(1900);

    if ("IntersectionObserver" in window) {
      var hero = typingWrap.closest(".hero");
      if (hero) {
        new IntersectionObserver(function (entries) {
          heroVisible = entries[0].isIntersecting;
        }, { threshold: 0.08 }).observe(hero);
      }
    }
  }

  /* ---------- Sticky note carousel ---------- */
  var track = document.getElementById("notes-track");
  if (!track) return;
  var notes = Array.prototype.slice.call(track.querySelectorAll(".persona"));
  var prev = document.getElementById("notes-prev");
  var next = document.getElementById("notes-next");
  var dots = Array.prototype.slice.call(
    document.querySelectorAll("#notes-dots button")
  );
  var active = 0;
  var autoTimer = null;
  var paused = false;
  var notesVisible = false;

  function setActive(index) {
    active = (index + notes.length) % notes.length;
    dots.forEach(function (dot, i) {
      dot.classList.toggle("is-active", i === active);
      if (i === active) dot.setAttribute("aria-current", "true");
      else dot.removeAttribute("aria-current");
    });
  }

  function goTo(index) {
    var target = (index + notes.length) % notes.length;
    var note = notes[target];
    track.scrollTo({
      left: note.offsetLeft - track.offsetLeft - 6,
      behavior: reduced.matches ? "auto" : "smooth"
    });
    setActive(target);
  }

  function stopAuto() {
    window.clearInterval(autoTimer);
    autoTimer = null;
  }

  function startAuto() {
    if (reduced.matches || paused || autoTimer) return;
    autoTimer = window.setInterval(function () {
      if (!document.hidden && notesVisible) goTo(active + 1);
    }, 4600);
  }

  function manual(index) {
    goTo(index);
    stopAuto();
    startAuto();
  }
  if (prev) prev.addEventListener("click", function () { manual(active - 1); });
  if (next) next.addEventListener("click", function () { manual(active + 1); });
  dots.forEach(function (dot) {
    dot.addEventListener("click", function () {
      manual(Number(dot.getAttribute("data-note")) || 0);
    });
  });

  /* Keep dots honest when the reader swipes or scrolls the track. */
  var scrollTicking = false;
  track.addEventListener("scroll", function () {
    if (scrollTicking) return;
    scrollTicking = true;
    window.requestAnimationFrame(function () {
      scrollTicking = false;
      var best = 0;
      var bestGap = Infinity;
      notes.forEach(function (note, i) {
        var gap = Math.abs((note.offsetLeft - track.offsetLeft - 6) - track.scrollLeft);
        if (gap < bestGap) { bestGap = gap; best = i; }
      });
      if (best !== active) setActive(best);
    });
  }, { passive: true });

  ["pointerenter", "focusin", "touchstart"].forEach(function (name) {
    track.addEventListener(name, function () { paused = true; stopAuto(); }, { passive: true });
  });
  ["pointerleave", "focusout"].forEach(function (name) {
    track.addEventListener(name, function () { paused = false; startAuto(); });
  });

  if ("IntersectionObserver" in window) {
    new IntersectionObserver(function (entries) {
      notesVisible = entries[0].isIntersecting;
    }, { threshold: 0.25 }).observe(track);
  } else {
    notesVisible = true;
  }

  setActive(0);
  startAuto();
})();
