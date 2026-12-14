/* Site-wide app promo strip. The dismissed class is applied from the head
   before first paint; this file only records a click. */
(function () {
  var btn = document.getElementById("app-banner-close");
  if (!btn) return;
  btn.addEventListener("click", function () {
    document.documentElement.classList.add("grh-no-app-banner");
    try { localStorage.setItem("grh-app-banner-dismissed", "1"); } catch (e) {}
  });
})();
