/*
   SEOTUDIO — theme bootstrap
   Runs before the first paint so the saved theme never flashes.
   Kept as its own file (not an inline <script>) because the pages ship a
   strict Content-Security-Policy that allows no inline script.
*/
(function () {
  document.documentElement.classList.add("js");
  var t = null;
  try {
    t = localStorage.getItem("seotudio-theme");
  } catch (e) {}
  if (t !== "light" && t !== "dark") {
    t =
      window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches
        ? "dark"
        : "light";
  }
  document.documentElement.setAttribute("data-theme", t);
})();
