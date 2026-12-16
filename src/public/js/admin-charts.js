// Draws every <canvas data-chart="{json}"> (see views/admin/components/chart.ejs) with Chart.js.
(function () {
  "use strict";
  if (typeof Chart === "undefined") return;

  function fmt(value, suffix) {
    return new Intl.NumberFormat("sr-RS", { maximumFractionDigits: 0 }).format(value) + suffix;
  }

  document.querySelectorAll("canvas[data-chart]").forEach(function (canvas) {
    var cfg;
    try {
      cfg = JSON.parse(canvas.getAttribute("data-chart"));
    } catch (e) {
      return;
    }
    var suffix = cfg.valueSuffix || "";
    var pie = cfg.type === "doughnut" || cfg.type === "pie";
    new Chart(canvas, {
      type: cfg.type,
      data: { labels: cfg.labels, datasets: cfg.datasets },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: "index", intersect: false },
        plugins: {
          legend: { display: pie || cfg.datasets.length > 1, position: "bottom" },
          tooltip: { callbacks: { label: function (ctx) { return ctx.dataset.label + ": " + fmt(ctx.parsed.y != null ? ctx.parsed.y : ctx.parsed, suffix); } } },
        },
        scales: pie
          ? {}
          : {
              x: { stacked: !!cfg.stacked },
              y: { stacked: !!cfg.stacked, beginAtZero: true, ticks: { callback: function (v) { return fmt(v, ""); } } },
            },
      },
    });
  });
})();
