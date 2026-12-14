/* /app only: masthead date, and the nav Sign in button drives the profile sheet
   from profiles.js (the injected pill stays visually hidden). */
(function () {
  var dateEl = document.getElementById("app-mast-date");
  if (dateEl) {
    try {
      dateEl.textContent = new Intl.DateTimeFormat("en-US", {
        timeZone: "America/Detroit",
        weekday: "short",
        month: "short",
        day: "numeric"
      }).format(new Date());
    } catch (e) {}
  }

  var nav = document.getElementById("nav-account");
  if (!nav) return;

  function sync() {
    var pill = document.querySelector("header > .mp-pill");
    if (!pill) return;
    var signed = pill.classList.contains("mp-av");
    var txt = signed ? "Profile" : "Sign in";
    var lbl = pill.getAttribute("aria-label") || "Sign in or create a profile";
    if (nav.textContent !== txt) nav.textContent = txt;
    if (nav.getAttribute("aria-label") !== lbl) nav.setAttribute("aria-label", lbl);
  }

  nav.addEventListener("click", function () {
    var pill = document.querySelector("header > .mp-pill");
    if (pill) pill.click();
  });

  var hdr = document.querySelector("header");
  if (hdr && typeof MutationObserver !== "undefined") {
    new MutationObserver(sync).observe(hdr, { childList: true, subtree: true, attributes: true, characterData: true });
  }
  sync();
})();
