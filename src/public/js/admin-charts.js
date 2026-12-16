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
        indexAxis: cfg.horizontal ? "y" : "x",
        interaction: { mode: "index", intersect: false },
        plugins: {
          legend: { display: pie || cfg.datasets.length > 1, position: "bottom" },
          tooltip: {
            callbacks: {
              label: function (ctx) {
                if (pie) return ctx.label + ": " + fmt(ctx.parsed, suffix);
                var v = cfg.horizontal ? ctx.parsed.x : ctx.parsed.y;
                return ctx.dataset.label + ": " + fmt(v, suffix);
              },
            },
          },
        },
        scales: pie
          ? {}
          : {
              x: { stacked: !!cfg.stacked, beginAtZero: true, ticks: cfg.horizontal ? { callback: function (v) { return fmt(v, ""); } } : {} },
              y: { stacked: !!cfg.stacked, beginAtZero: true, ticks: cfg.horizontal ? {} : { callback: function (v) { return fmt(v, ""); } } },
            },
      },
    });
  });
})();
