// Nedostupnost zaposlenog: "Ceo dan" prekidač prikazuje/sakriva polja za sate,
// a kad se bira jedan dan po satima, datum završetka se zaključava na datum početka.
(function () {
  var form = document.querySelector("[data-time-off-form]");
  if (!form) return;

  var allDay = form.querySelector("[data-time-off-all-day]");
  var hours = form.querySelector("[data-time-off-hours]");
  var dateFrom = form.querySelector("[name=dateFrom]");
  var dateTo = form.querySelector("[name=dateTo]");
  var timeFrom = form.querySelector("[name=timeFrom]");
  var timeTo = form.querySelector("[name=timeTo]");

  function sync() {
    var whole = allDay.checked;
    hours.hidden = whole;
    timeFrom.disabled = whole;
    timeTo.disabled = whole;
    timeFrom.required = !whole;
    timeTo.required = !whole;
    if (!whole && dateFrom.value) dateTo.value = dateFrom.value;
    dateTo.disabled = !whole;
  }

  function keepRangeValid() {
    if (dateFrom.value) {
      dateTo.min = dateFrom.value;
      if (!dateTo.value || dateTo.value < dateFrom.value) dateTo.value = dateFrom.value;
    }
  }

  allDay.addEventListener("change", sync);
  dateFrom.addEventListener("change", function () {
    keepRangeValid();
    sync();
  });
  sync();
})();
