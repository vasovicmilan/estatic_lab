// 24-časovni izbor vremena (HH:MM, korak 15 min). <input type="time"> prikazuje AM/PM na pregledačima sa
// engleskim jezikom, što je u salonu zbunjujuće. Vraća <select> koji ima isto .value ("HH:MM") i isti
// "change"/"input" događaj, pa ostali kod (čitanje vrednosti, disabled, dataset) radi nepromenjen.
window.buildTimeSelect = function (currentValue, stepMinutes) {
  var step = stepMinutes || 15;
  var select = document.createElement("select");
  select.className = "form-select form-select-sm";
  var blank = document.createElement("option");
  blank.value = "";
  blank.textContent = "--:--";
  select.appendChild(blank);
  var seen = {};
  for (var m = 0; m < 24 * 60; m += step) {
    var label = String(Math.floor(m / 60)).padStart(2, "0") + ":" + String(m % 60).padStart(2, "0");
    var o = document.createElement("option");
    o.value = label;
    o.textContent = label;
    select.appendChild(o);
    seen[label] = true;
  }
  // kraj dana: "do 23:59" je uobičajen kraj radnog vremena i nije na mreži od 15 minuta
  var endOfDay = document.createElement("option");
  endOfDay.value = "23:59";
  endOfDay.textContent = "23:59";
  select.appendChild(endOfDay);
  seen["23:59"] = true;
  // postojeća vrednost van mreže (npr. 09:10) se ne sme izgubiti pri čuvanju
  if (currentValue && !seen[currentValue]) {
    var extra = document.createElement("option");
    extra.value = currentValue;
    extra.textContent = currentValue;
    select.appendChild(extra);
  }
  if (currentValue) select.value = currentValue;
  return select;
};
