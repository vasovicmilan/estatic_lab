// Draws every <canvas data-chart="{json}"> (see views/admin/components/chart.ejs) with Chart.js.
(function () {
  "use strict";
  if (typeof Chart === "undefined") return;

  function fmt(value, suffix) {
    return new Intl.NumberFormat("sr-RS", { maximumFractionDigits: 0 }).format(value) + suffix;
  }

  // labels and legend in the site's ink, and a gap between slices and stacked parts,
  // so neighbors can be told apart by shape too
  Chart.defaults.color = "#4a5146";
  var SURFACE = "#fffdf8";

  document.querySelectorAll("canvas[data-chart]").forEach(function (canvas) {
    var cfg;
    try {
      cfg = JSON.parse(canvas.getAttribute("data-chart"));
    } catch (e) {
      return;
    }
    var suffix = cfg.valueSuffix || "";
    var pie = cfg.type === "doughnut" || cfg.type === "pie";
    var horizontal = !!cfg.horizontal;
    var valueOf = function (item) {
      return horizontal ? item.parsed.x : item.parsed.y;
    };

    // value axis: whole numbers only (counts of 0-2 used to get ticks like 0.5 rounded to "1, 1, 0, 0")
    var valueAxis = { stacked: !!cfg.stacked, beginAtZero: true, ticks: { precision: 0, callback: function (v) { return fmt(v, ""); } } };
    var categoryAxis = { stacked: !!cfg.stacked };

    if (pie || cfg.stacked) {
      cfg.datasets.forEach(function (d) {
        d.borderColor = SURFACE;
        d.borderWidth = pie ? 2 : 1;
      });
    }

    new Chart(canvas, {
      type: cfg.type,
      data: { labels: cfg.labels, datasets: cfg.datasets },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        indexAxis: horizontal ? "y" : "x",
        // bars: hover a whole row/column and see every status; donut: hover the slice itself
        interaction: pie ? { mode: "nearest", intersect: true } : { mode: "index", axis: horizontal ? "y" : "x", intersect: false },
        plugins: {
          legend: { display: pie || cfg.datasets.length > 1, position: "bottom" },
          tooltip: {
            // do not list statuses that are 0 for the hovered row (a service with 5 statuses used to show 4 zeros)
            filter: function (item) {
              return pie ? true : valueOf(item) !== 0;
            },
            callbacks: {
              label: function (item) {
                if (pie) return item.label + ": " + fmt(item.parsed, suffix);
                return item.dataset.label + ": " + fmt(valueOf(item), suffix);
              },
              // stacked charts: total of the hovered row/column
              footer: function (items) {
                if (pie || !cfg.stacked || items.length < 2) return "";
                var total = items.reduce(function (sum, item) {
                  return sum + valueOf(item);
                }, 0);
                return "Ukupno: " + fmt(total, suffix);
              },
            },
          },
        },
        scales: pie ? {} : { x: horizontal ? valueAxis : categoryAxis, y: horizontal ? categoryAxis : valueAxis },
      },
    });
  });
})();
