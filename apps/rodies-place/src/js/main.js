(function () {
  var yearEl = document.querySelector("[data-year]");
  if (yearEl) yearEl.textContent = String(new Date().getFullYear());

  // Hours are Florida time, wherever the visitor's device clock is set.
  var floridaNow = new Date(
    new Date().toLocaleString("en-US", { timeZone: "America/New_York" })
  );
  var todayName = floridaNow.toLocaleDateString("en-US", { weekday: "long" });

  document.querySelectorAll("[data-hours]").forEach(function (list) {
    list.querySelectorAll("li[data-day]").forEach(function (li) {
      if (li.getAttribute("data-day") === todayName) {
        li.classList.add("today");
        var dayEl = li.querySelector("[data-day-name]");
        if (dayEl) dayEl.textContent += " (today)";
      }
    });
  });

  var badge = document.querySelector("[data-open-badge]");
  if (badge) {
    var day = floridaNow.getDay();
    var closedTueWed = day === 2 || day === 3;
    var minutes = floridaNow.getHours() * 60 + floridaNow.getMinutes();
    var openNow = !closedTueWed && minutes >= 450 && minutes < 840;
    badge.textContent = openNow
      ? "Open now — until 2:00 PM"
      : "Closed now — we open Thu-Mon at 7:30 AM";
  }
})();
