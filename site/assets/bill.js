// AI-bill form (Netlify Forms "ai-bill"). Submits in place; fires PostHog bill_form_submit on success.
// ph.js already skips our QA browsers, and project 598301 filters internal IPs.
(function () {
  var forms = document.querySelectorAll("form.billform");
  Array.prototype.forEach.call(forms, function (f) {
    f.addEventListener("submit", function (ev) {
      ev.preventDefault();
      var btn = f.querySelector("button[type=submit]");
      var ok = f.querySelector(".bf-ok");
      var err = f.querySelector(".bf-err");
      var file = f.querySelector("input[type=file]");
      if (err) err.hidden = true;
      if (file && file.files[0] && file.files[0].size > 8 * 1024 * 1024) {
        if (err) { err.textContent = "That file is over 8 MB. Try a CSV or a smaller PDF."; err.hidden = false; }
        return;
      }
      if (btn) btn.disabled = true;
      // Test routing: ?formtest=1 or an @agentmail.to email goes to the separate "ai-bill-test" form,
      // whose only notification is hivesales@agentmail.to (real "ai-bill" also notifies daniel@).
      var data = new FormData(f);
      var em = String(data.get("email") || "").trim().toLowerCase();
      var isTest = /(^|[?&])formtest=1(&|$)/.test(location.search.slice(1)) || /@agentmail\.to$/.test(em);
      if (isTest) { data.set("form-name", "ai-bill-test"); data.set("is_test", "1"); }
      fetch("/", { method: "POST", body: data })
        .then(function (r) {
          if (!r.ok) throw new Error("status " + r.status);
          Array.prototype.forEach.call(f.querySelectorAll("label,.bf-fine,button"), function (el) { el.hidden = true; });
          var emEl = ok && ok.querySelector(".bf-em");
          if (emEl && em) emEl.textContent = String(data.get("email") || "").trim();
          if (ok) ok.hidden = false;
          try {
            if (window.posthog && posthog.capture) posthog.capture("bill_form_submit", {
              from: f.getAttribute("data-ph-from") || "", page: location.pathname,
              has_file: !!(file && file.files[0]), is_test: isTest
            }, { send_instantly: true });
          } catch (e) {}
        })
        .catch(function () {
          if (btn) btn.disabled = false;
          if (err) { err.textContent = "That didn't send. Email the bill to daniel@agenthiveinc.com instead."; err.hidden = false; }
        });
    });
  });
})();
