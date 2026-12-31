/**
 * First Deploy Starter checkout links (2027).
 * Decorates every buy.stripe.com/28E4gz2Es5yPdL7gOK2ZO2w link with:
 *   client_reference_id=<utm_source or "direct">_<page>
 * and passes through utm_* from the current visit.
 * Fires PostHog buy_click with offer=fd-starter-2027, page, and utm props.
 */
(function () {
  "use strict";
  var STRIPE = "https://buy.stripe.com/28E4gz2Es5yPdL7gOK2ZO2w";
  var OFFER = "fd-starter-2027";
  var UTM_KEYS = ["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term"];

  function pageSlug() {
    var path = (location.pathname || "/").replace(/\/+$/, "") || "/";
    if (path === "/" || path === "/index.html") return "home";
    return path.replace(/^\//, "").replace(/\.html$/, "").replace(/\//g, "-") || "home";
  }

  function cleanRef(s) {
    return String(s || "")
      .replace(/[^A-Za-z0-9._-]/g, "")
      .slice(0, 80);
  }

  function visitUtms() {
    var q;
    try { q = new URLSearchParams(location.search); } catch (e) { q = new URLSearchParams(); }
    var out = {};
    for (var i = 0; i < UTM_KEYS.length; i++) {
      var key = UTM_KEYS[i];
      var val = q.get(key);
      if (val) out[key] = val;
    }
    return out;
  }

  function decorate(href) {
    var u = new URL(href, location.href);
    if (u.hostname !== "buy.stripe.com") return href;
    if (u.pathname.indexOf("28E4gz2Es5yPdL7gOK2ZO2w") === -1) return href;
    var utm = visitUtms();
    var source = cleanRef(utm.utm_source || "direct") || "direct";
    u.searchParams.set("client_reference_id", source + "_" + pageSlug());
    for (var i = 0; i < UTM_KEYS.length; i++) {
      var key = UTM_KEYS[i];
      if (utm[key]) u.searchParams.set(key, utm[key]);
    }
    return u.toString();
  }

  function fireBuyClick(anchor, href) {
    try {
      if (!window.posthog || typeof window.posthog.capture !== "function") return;
      var utm = visitUtms();
      var built;
      try { built = new URL(href, location.href); } catch (e) { built = null; }
      window.posthog.capture("buy_click", {
        offer: OFFER,
        page: location.pathname,
        utm_source: utm.utm_source || "",
        utm_medium: utm.utm_medium || "",
        utm_campaign: utm.utm_campaign || "",
        utm_content: utm.utm_content || "",
        utm_term: utm.utm_term || "",
        client_reference_id: built ? (built.searchParams.get("client_reference_id") || "") : "",
        href: STRIPE,
        from: (anchor && anchor.getAttribute("data-ph-from")) || ""
      }, { send_instantly: true, transport: "sendBeacon" });
    } catch (e) {}
  }

  function isStarterBuy(href) {
    return /buy\.stripe\.com\/28E4gz2Es5yPdL7gOK2ZO2w/i.test(href || "");
  }

  function decorateAll() {
    var nodes = document.querySelectorAll('a[href*="buy.stripe.com/28E4gz2Es5yPdL7gOK2ZO2w"]');
    for (var i = 0; i < nodes.length; i++) {
      var a = nodes[i];
      a.setAttribute("href", decorate(a.getAttribute("href") || STRIPE));
    }
  }

  document.addEventListener("click", function (ev) {
    var a = ev.target && ev.target.closest ? ev.target.closest("a[href]") : null;
    if (!a) return;
    var raw = a.getAttribute("href") || "";
    if (!isStarterBuy(raw) && !isStarterBuy(a.href)) return;
    var next = decorate(isStarterBuy(raw) ? raw : a.href);
    a.setAttribute("href", next);
    fireBuyClick(a, next);
  }, true);

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", decorateAll);
  } else {
    decorateAll();
  }

  window.AtlasBuyLink = window.AtlasBuyLink || { starter: true };
})();
