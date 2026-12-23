/* Prototype request funnel (Daniel's spec, 2026-12-07). Same file on agenthiveinc.com and firstdeploy.ai.
 *  1) Hero form  [data-proto-hero]: one work email + hidden honeypot website_confirm. Saves the lead at once, then goes to /triage?email=...
 *  2) /triage    #proto-triage: step 1 (what to build, optional site, team size) -> step 2 (confirmation + 30-minute calendar).
 * Leads are saved by POST /api/proto on agenthiveinc.com (same origin there, cross-origin from firstdeploy.ai).
 * PostHog (client, source=client): hero_email_captured, triage_scope_submitted, triage_call_booked. Never blocks the visitor:
 * if saving fails the visitor still moves on to the next step. */
(function () {
  "use strict";
  if (window.__protoBound) return;
  window.__protoBound = true;

  var HOST = location.hostname;
  var API = /(^|\.)agenthiveinc\.com$/.test(HOST) || /--dashing-cascaron-ddd950\.netlify\.app$/.test(HOST) || /^(localhost|127\.0\.0\.1)$/.test(HOST) ? "/api/proto" : "https://agenthiveinc.com/api/proto";
  var CAL = "https://calendly.com/coltsinsider/30min";
  var EMAIL_RE = /^[^\s@<>(),;:"\\]+@[^\s@<>(),;:"\\]+\.[A-Za-z]{2,}$/;
  var SIZES = ["Just exploring", "2\u201310 people", "11\u201350 people", "50+ people"];

  var css = ".proto-form{display:flex;flex-wrap:wrap;gap:.6rem;align-items:stretch;margin:0 0 .5rem;max-width:560px}" +
    ".proto-form input[type=email],.proto-step input[type=text],.proto-step input[type=email],.proto-step input[type=url],.proto-step textarea{font:inherit;font-size:1rem;padding:.8rem .9rem;border-radius:8px;border:1px solid #b9b4a8;background:#fff;color:#111;min-width:0;box-sizing:border-box}" +
    ".proto-form input[type=email]{flex:1 1 230px}" +
    ".proto-form .btn{flex:0 0 auto}" +
    ".proto-hp{position:absolute!important;left:-10000px!important;width:1px;height:1px;overflow:hidden}" +
    ".proto-msg{min-height:1.2em;margin:.25rem 0 0;font-size:.92rem;color:#b3261e}" +
    ".proto-micro{margin:.15rem 0 .8rem;font-size:.9rem;opacity:.85}" +
    ".proto-step{max-width:720px;margin:0 auto;padding:2rem 1.1rem 3rem;color:inherit}" +
    ".proto-step h1,.proto-step h2{margin:0 0 .6rem;line-height:1.15}" +
    ".proto-step label{display:block;font-weight:600;margin:1.1rem 0 .35rem}" +
    ".proto-step textarea{width:100%;min-height:130px;resize:vertical}" +
    ".proto-step input[type=text],.proto-step input[type=email],.proto-step input[type=url]{width:100%}" +
    ".proto-radios{display:flex;flex-wrap:wrap;gap:.5rem 1rem;margin:.2rem 0 1rem}" +
    ".proto-radios label{display:inline-flex;gap:.4rem;align-items:center;font-weight:500;margin:0}" +
    ".proto-cal{width:100%;height:640px;border:0;border-radius:8px;background:#fff;margin:.8rem 0}" +
    ".proto-opt{font-weight:400;opacity:.7}" +
    ".proto-link{background:none;border:0;padding:0;color:inherit;text-decoration:underline;cursor:pointer;font:inherit}";
  var st = document.createElement("style");
  st.textContent = css;
  document.head.appendChild(st);

  function qs() {
    var out = {};
    try { new URLSearchParams(location.search).forEach(function (v, k) { out[k] = v; }); } catch (e) {}
    return out;
  }
  function utmOf(q) {
    var u = {};
    Object.keys(q).forEach(function (k) { if (/^utm_[a-z0-9_]{1,20}$/i.test(k)) u[k.toLowerCase()] = String(q[k]).slice(0, 120); });
    return u;
  }
  function isQa(email) {
    return /\+(qa|test)\b|^(qa|test)[-_.]|^forwardhive@agentmail\.to$/i.test(email || "");
  }
  function ph() { return window.posthog && typeof window.posthog.capture === "function" ? window.posthog : null; }
  function distinct() { try { var p = ph(); return p && p.get_distinct_id ? p.get_distinct_id() : ""; } catch (e) { return ""; } }
  function track(name, extra, email) {
    try {
      var p = ph();
      if (!p) return;
      var props = { source: "client", site: HOST, page: location.pathname, qa: isQa(email), audit: isQa(email) };
      Object.keys(extra || {}).forEach(function (k) { props[k] = extra[k]; });
      p.capture(name, props, { send_instantly: true, transport: "sendBeacon" });
    } catch (e) {}
  }
  function post(payload) {
    var ctrl = typeof AbortController === "function" ? new AbortController() : null;
    var timer = ctrl ? setTimeout(function () { ctrl.abort(); }, 5000) : null;
    payload.site = HOST;
    payload.distinct_id = distinct();
    payload.utm = utmOf(qs());
    return fetch(API, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
      keepalive: true,
      signal: ctrl ? ctrl.signal : undefined
    }).then(function (r) { return r.json().catch(function () { return { ok: r.ok }; }); })
      .catch(function () { return { ok: false, network: true }; })
      .then(function (j) { if (timer) clearTimeout(timer); return j; });
  }
  function el(tag, attrs, kids) {
    var n = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      if (k === "text") n.textContent = attrs[k];
      else if (k === "html") n.innerHTML = attrs[k];
      else n.setAttribute(k, attrs[k]);
    });
    (kids || []).forEach(function (c) { if (c) n.appendChild(c); });
    return n;
  }

  /* ---------- 1) hero form ---------- */
  document.addEventListener("submit", function (ev) {
    var form = ev.target;
    if (!form || !form.hasAttribute || !form.hasAttribute("data-proto-hero")) return;
    ev.preventDefault();
    var input = form.querySelector("input[type=email]");
    var hp = form.querySelector("input[name=website_confirm]");
    var msg = form.parentNode.querySelector(".proto-msg");
    var btn = form.querySelector("button[type=submit]");
    var email = (input.value || "").trim().toLowerCase();
    if (!EMAIL_RE.test(email) || email.length > 200) {
      if (msg) msg.textContent = "Enter a valid work email, like name@company.com.";
      input.focus();
      return;
    }
    if (msg) msg.textContent = "";
    if (btn) btn.disabled = true;
    var go = function () { location.assign("/triage?email=" + encodeURIComponent(email) + "&from=" + encodeURIComponent(form.getAttribute("data-from") || "hero")); };
    // Honeypot: a bot that fills website_confirm is dropped silently (the server stores nothing). It still "succeeds".
    if (hp && hp.value) { setTimeout(go, 400); return; }
    var q = qs();
    post({ action: "hero", email: email, website_confirm: "", from: form.getAttribute("data-from") || "hero", page: location.pathname }).then(function (res) {
      track("hero_email_captured", { from: form.getAttribute("data-from") || "hero", email_domain: email.split("@")[1], saved: !!(res && res.ok), utm_source: q.utm_source || null, utm_campaign: q.utm_campaign || null }, email);
      // Wed Dec 23: named conversion event for the homepage prototype form submit (no email or email domain).
      track("prototype_form_submit", { from: form.getAttribute("data-from") || "hero", page_path: location.pathname, $session_id: (window.posthog && posthog.get_session_id) ? posthog.get_session_id() : undefined }, email);
      setTimeout(go, 150);
    });
  }, true);

  /* ---------- 2) /triage ---------- */
  function mountTriage(root) {
    if (!root || root.__protoMounted) return;
    root.__protoMounted = true;
    var q = qs();
    var email = (q.email || "").trim().toLowerCase();
    try { if (!email) email = (sessionStorage.getItem("proto_email") || ""); else sessionStorage.setItem("proto_email", email); } catch (e) {}
    if (q.email) { try { history.replaceState(null, "", location.pathname + (q.from ? "?from=" + encodeURIComponent(q.from) : "")); } catch (e) {} }
    var from = (q.from || "triage").slice(0, 60);
    var name = "";

    function step1() {
      var emailField = EMAIL_RE.test(email) ? null : el("input", { type: "email", name: "email", required: "", autocomplete: "email", placeholder: "name@company.com" });
      var what = el("textarea", { name: "what", required: "", maxlength: "2000", placeholder: "e.g., An agent that reads incoming freight PDFs and enters them into our ERP, or a customer support bot trained on our docs." });
      var url = el("input", { type: "text", name: "url", inputmode: "url", autocomplete: "url", placeholder: "yourcompany.com" });
      var radios = el("div", { class: "proto-radios", role: "radiogroup", "aria-label": "Team size" });
      SIZES.forEach(function (s, i) {
        var r = el("input", { type: "radio", name: "size", value: s, id: "proto-size-" + i });
        radios.appendChild(el("label", { for: "proto-size-" + i }, [r, el("span", { text: s })]));
      });
      var msg = el("p", { class: "proto-msg", role: "alert" });
      var btn = el("button", { type: "submit", class: "btn btn-primary", text: "Lock In My Free Build \u2192" });
      var form = el("form", { novalidate: "" }, [
        emailField ? el("label", { for: "proto-email", text: "Work email" }) : null,
        emailField,
        el("label", { for: "proto-what", text: "What should we build first?" }),
        what,
        el("label", { for: "proto-url", html: 'Company website URL <span class="proto-opt">(optional)</span>' }),
        url,
        el("label", { text: "How big is your team?" }),
        radios,
        btn,
        msg
      ]);
      if (emailField) emailField.id = "proto-email";
      what.id = "proto-what"; url.id = "proto-url";
      // Honeypot on this step too.
      var hp = el("input", { type: "text", name: "website_confirm", tabindex: "-1", autocomplete: "off", "aria-hidden": "true", class: "proto-hp" });
      form.appendChild(hp);
      root.innerHTML = "";
      root.appendChild(el("div", { class: "proto-step" }, [
        el("h1", { text: "What should we build first?" }),
        el("p", { text: "A few details so the prototype fits your workflow." }),
        form
      ]));
      form.addEventListener("submit", function (ev) {
        ev.preventDefault();
        var e2 = emailField ? (emailField.value || "").trim().toLowerCase() : email;
        if (!EMAIL_RE.test(e2)) { msg.textContent = "Enter a valid work email, like name@company.com."; return; }
        if (!(what.value || "").trim()) { msg.textContent = "Tell us what to build first, even in one sentence."; what.focus(); return; }
        msg.textContent = "";
        btn.disabled = true;
        email = e2;
        try { sessionStorage.setItem("proto_email", email); } catch (e) {}
        var sizeEl = form.querySelector("input[name=size]:checked");
        var size = sizeEl ? sizeEl.value : "";
        post({ action: "scope", email: email, what: what.value, url: url.value, size: size, website_confirm: hp.value, from: from, page: location.pathname }).then(function (res) {
          track("triage_scope_submitted", { from: from, has_url: !!(url.value || "").trim(), team_size: size || null, saved: !!(res && res.ok), email_domain: email.split("@")[1] }, email);
          step2();
        });
      });
    }

    function step2() {
      var booked = false;
      function markBooked(how) {
        if (booked) return;
        booked = true;
        track("triage_call_booked", { from: from, how: how, email_domain: (email.split("@")[1] || null) }, email);
        post({ action: "booked", email: email, from: from, page: location.pathname });
        if (done) done.textContent = "Booked. We'll see you then.";
      }
      // Calendly inline embed, name and email prefilled. Calendly posts "calendly.event_scheduled" to the page when a
      // booking is actually confirmed: that is the only signal that fires triage_call_booked.
      var calUrl = CAL + "?embed_domain=" + encodeURIComponent(HOST) + "&embed_type=Inline&hide_gdpr_banner=1&hide_landing_page_details=1" +
        (email ? "&email=" + encodeURIComponent(email) : "") + (name ? "&name=" + encodeURIComponent(name) : "");
      var iframe = el("iframe", { class: "proto-cal", src: calUrl, title: "Book a 30-minute triage", loading: "lazy" });
      var done = el("p", { class: "proto-micro", "aria-live": "polite" });
      window.addEventListener("message", function (e) {
        if (e.origin !== "https://calendly.com" || !e.data || e.data.event !== "calendly.event_scheduled") return;
        markBooked("calendly.event_scheduled");
      });
      root.innerHTML = "";
      root.appendChild(el("div", { class: "proto-step" }, [
        el("h1", { text: "Got it\u2014we're scoping your build now." }),
        el("p", { text: "Want your prototype faster? Grab a 30-minute triage slot below to walk through your workflow with our lead engineer so we nail the edge cases on the first pass." }),
        iframe,
        done,
        el("p", { text: "In a rush? Skip the call\u2014we'll email your prototype link as soon as it's ready." })
      ]));
      try { window.scrollTo(0, 0); } catch (e) {}
    }
    step1();
  }

  function scan() { mountTriage(document.getElementById("proto-triage")); }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", scan); else scan();
  try { new MutationObserver(scan).observe(document.documentElement, { childList: true, subtree: true }); } catch (e) {}
})();
