// A select whose options depend on another field (data-depends-on = the name of that field): only the
// options of the chosen group are offered, e.g. parent categories of the selected domain.
(function () {
  document.querySelectorAll("select[data-depends-on]").forEach((select) => {
    const source = select.form?.elements[select.dataset.dependsOn];
    if (!source) return;
    const grouped = [...select.options].filter((option) => option.dataset.group);

    function refresh() {
      const chosen = select.value;
      grouped.forEach((option) => option.remove());
      const offered = grouped.filter((option) => option.dataset.group === source.value);
      offered.forEach((option) => select.appendChild(option));
      select.value = offered.some((option) => option.value === chosen) ? chosen : "";
    }

    source.addEventListener("change", refresh);
    refresh();
  });
})();
