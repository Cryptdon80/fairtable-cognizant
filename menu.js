/*
 * FairTable menu and sample shortcut wiring.
 * Kept separate from app.js so the negotiation behaviour stays untouched.
 * The menu button only exists in the mobile top bar. Desktop uses the
 * inline nav in the top bar.
 */
(function () {
  "use strict";

  var button = document.getElementById("menu-button");
  var panel = document.getElementById("menu-panel");
  if (!button || !panel) return;

  var DESKTOP_MIN = 900;

  function isOpen() {
    return button.getAttribute("aria-expanded") === "true";
  }

  function setOpen(open) {
    button.setAttribute("aria-expanded", open ? "true" : "false");
    button.setAttribute("aria-label", open ? "Close menu" : "Open menu");
    panel.hidden = !open;
    document.body.classList.toggle("menu-open", open);
    if (open) {
      var current = panel.querySelector('.menu-nav a[aria-current="page"]');
      var first = panel.querySelector("a, button");
      var target = current || first;
      if (target) target.focus();
    }
  }

  button.addEventListener("click", function () {
    setOpen(!isOpen());
  });

  panel.querySelectorAll("a").forEach(function (link) {
    link.addEventListener("click", function () {
      setOpen(false);
    });
  });

  panel.addEventListener("click", function (event) {
    if (event.target === panel && isOpen()) setOpen(false);
  });

  document.addEventListener("keydown", function (event) {
    if (event.key === "Escape" && isOpen()) {
      setOpen(false);
      button.focus();
    }
  });

  window.addEventListener("resize", function () {
    if (window.innerWidth >= DESKTOP_MIN && isOpen()) {
      setOpen(false);
    }
  });

  /* Top bar and menu call to action buttons run the same sample as the
     hero primary button, so there is one preset path in app.js. */
  var signinButton = document.getElementById("signin-button");
  var signinDialog = document.getElementById("signin-dialog");
  var signinClose = document.getElementById("signin-close");
  if (signinButton && signinDialog && typeof signinDialog.showModal === "function") {
    signinButton.addEventListener("click", function () { signinDialog.showModal(); });
    if (signinClose) signinClose.addEventListener("click", function () { signinDialog.close(); });
    signinDialog.addEventListener("click", function (event) {
      if (event.target === signinDialog) signinDialog.close();
    });
  }

  document.querySelectorAll(".js-sample-deal").forEach(function (cta) {
    cta.addEventListener("click", function (event) {
      if (isOpen()) setOpen(false);
      if (signinDialog && signinDialog.open) signinDialog.close();
      var preset = document.getElementById("preset-deal");
      if (preset) { event.preventDefault(); preset.click(); }
    });
  });
})();
