/* Učitava se sinhrono u <head> (views/includes/head.ejs), posle <link> elemenata.
   Zamenjuje ranije inline skripte i onload atribut, da CSP ne mora da dozvoli 'unsafe-inline'. */
(function (d) {
  // 1) simbol valute za klijentske skripte (zamena za inline window.__currencySymbol = ...)
  window.__currencySymbol = d.documentElement.getAttribute("data-currency") || "RSD";

  // 2) fontovi se učitavaju bez blokiranja prvog prikaza: <link media="print" data-async-style>
  //    postaje media="all" čim se stilovi učitaju (zamena za onload="this.media='all'")
  d.querySelectorAll("link[data-async-style]").forEach(function (link) {
    function enable() { link.media = "all"; }
    if (link.sheet) enable();
    else link.addEventListener("load", enable, { once: true });
  });

  // 3) progresivno otkrivanje pri skrolu: [data-reveal] se sakriva samo kad JS radi; main.js preuzima,
  //    a sigurnosni tajmer sve vraća ako main.js nikad ne krene (blokiran ili neuspeo skript)
  if (!window.IntersectionObserver || (window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches)) return;
  d.documentElement.classList.add("reveal-ready");
  setTimeout(function () {
    if (!window.__revealInit) d.documentElement.classList.remove("reveal-ready");
  }, 4000);
})(document);
