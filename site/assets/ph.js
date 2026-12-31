// PostHog (project 598301, US cloud). The phc_ key is PostHog's public project
// token, made for browser code; it can only send events, not read data.
// Events:
//   cta_click: buy links (/go/*, buy.stripe.com), booking (calendly.com),
//              and any link with data-ph-cta (First Workflow buttons).
//   purchase:  /thanks, /workflow/thanks or /consult/thanks with a Stripe session_id, once per id.
// cta_click also carries the link's own utm_source/medium/campaign/content (empty if none).
// A visit with ?src=audit (or a webdriver/headless browser) is tagged audit=true.
(function () {
  try {
    // 2026-11-27: our own QA browsers (shipcheck, headless, clicktest) never send PostHog events.
    // 2026-11-27: the edge filter (analytics-filter.ts) marks our own IPs, scripted clients and crawlers with
    // window.__PH_SKIP and sets ah_noanalytics=1 for internal browsers; webdriver catches spoofed-UA automation.
    if (window.__PH_SKIP || /(?:^|;\s*)ah_noanalytics=1(?:;|$)/.test(document.cookie || "") || navigator.webdriver || /shipcheck|HeadlessChrome|clicktest|owner-security-review|AgentHiveSalesRead|Respondent-DomainSecurity|iPhone OS 13_2_3/i.test((navigator && navigator.userAgent) || "")) return;
    !function(t,e){var o,n,p,r;e.__SV||(window.posthog=e,e._i=[],e.init=function(i,s,a){function g(t,e){var o=e.split(".");2==o.length&&(t=t[o[0]],e=o[1]),t[e]=function(){t.push([e].concat(Array.prototype.slice.call(arguments,0)))}}(p=t.createElement("script")).type="text/javascript",p.crossOrigin="anonymous",p.async=!0,p.src=s.api_host.replace(".i.posthog.com","-assets.i.posthog.com")+"/static/array.js",(r=t.getElementsByTagName("script")[0]).parentNode.insertBefore(p,r);var u=e;for(void 0!==a?u=e[a]=[]:a="posthog",u.people=u.people||[],u.toString=function(t){var e="posthog";return"posthog"!==a&&(e+="."+a),t||(e+=" (stub)"),e},u.people.toString=function(){return u.toString(1)+".people (stub)"},o="init capture register register_once register_for_session unregister opt_out_capturing has_opted_out_capturing opt_in_capturing reset identify setPersonProperties group get_distinct_id getFeatureFlag isFeatureEnabled onFeatureFlags".split(" "),n=0;n<o.length;n++)g(u,o[n]);e._i.push([i,s,a])},e.__SV=1)}(document,window.posthog||[]);

    var q = new URLSearchParams(location.search);
    var audit = /^audit/i.test(q.get("src") || "") || sessionStorage.getItem("ph_audit") === "1" || navigator.webdriver === true || /HeadlessChrome/i.test(navigator.userAgent);
    if (audit) sessionStorage.setItem("ph_audit", "1");

    posthog.init("phc_y9BPZxQLpF7FviUKN6JSBqSUD7fcnwXuXzHzDQ8asLjv", {
      api_host: "https://us.i.posthog.com",
      person_profiles: "identified_only",
      capture_pageview: true,
      autocapture: false,
      disable_session_recording: true
    });
    posthog.register({ site: location.hostname, audit: audit, project: "598301" });
    // tag paid-search sessions so funnels can filter on them even after the URL params are gone.
    var paid = !!(q.get("gclid") || q.get("gbraid") || q.get("wbraid")) || ((q.get("utm_medium") || "").toLowerCase() === "cpc");
    if (paid) sessionStorage.setItem("fd_paid", "1");
    posthog.register_for_session({ paid_search: sessionStorage.getItem("fd_paid") === "1" });
    // one "engaged" event after 15s visible on page, to tell skims from reads.
    setTimeout(function () { if (document.visibilityState === "visible") posthog.capture("page_engaged_15s", { page: location.pathname }); }, 15000);

    var kindOf = function (href) {
      if (/\/go\//.test(href) || /buy\.stripe\.com/.test(href) || /whop\.com/.test(href) || /#TODO-STRIPE-FIRST-WORKFLOW/.test(href)) return "checkout";
      if (/calendly\.com/.test(href) || /^mailto:/i.test(href)) return "booking";
      return "";
    };
    // Buy-event pricing (USD). Keyed by helper product names, /go slugs and offer slugs;
    // mirrors buy-link-helper.js and the Product JSON-LD on /offers/. Unknown products
    // simply omit price rather than guessing.
    var BUY_PRICES = {
      audit150: 150, pack1250: 1250, deploy1250: 1250, concierge2000: 2000, freight2500: 2500,
      sprint2500: 2500, sprint: 2500, retainer3500: 3500, retainer: 3500,
      "consult-60": 150, "consult-pack": 1250,
      "ai-agent-security-audit-written-report-fix-list": 199,
      "ai-spend-cut-audit-find-where-your-tokens-burn": 149,
      "done-for-you-ai-agent-setup-one-workflow": 499,
      "local-business-ai-video-ad-pack-3-vertical-ads": 299,
      "ai-agent-security-skill-pack": 29,
      "fd-starter-2027": 397
    };
    var STRIPE_PRODUCTS = {
      eVq9ATbaY6CT6iF7ea2ZO1g: "audit150", "7sY9ATenabXd7mJ7ea2ZO1i": "pack1250",
      "6oUeVd7YM3qH0Ylbuq2ZO1u": "concierge2000", "5kQaEX1Ao4uL22p9mi2ZO1U": "freight2500",
      "9B6fZhcf2f9p4ax7ea2ZO2n": "ai-agent-security-audit-written-report-fix-list",
      "3cIfZh92Qf9pcH3buq2ZO2o": "ai-agent-security-skill-pack",
      "9B6dR90wk5yP5eBeGC2ZO2p": "ai-spend-cut-audit-find-where-your-tokens-burn",
      "cNidR94MAf9pePb5622ZO2q": "done-for-you-ai-agent-setup-one-workflow",
      "eVq5kDbaY5yPbCZ6a62ZO2r": "local-business-ai-video-ad-pack-3-vertical-ads",
      "28E4gz2Es5yPdL7gOK2ZO2w": "fd-starter-2027"
    };
    document.addEventListener("click", function (ev) {
      var a = ev.target && ev.target.closest ? ev.target.closest("a[href]") : null;
      if (!a) return;
      var href = a.href || "";
      var ph = a.getAttribute("data-ph-cta") || "";
      var kind = /^tel:/i.test(href) ? "call" : ph === "prototype" ? "prototype" : ph ? (/-nav$/.test(ph) ? "nav" : "checkout") : kindOf(href);
      if (!kind) return;
      var u;
      try { u = new URL(href, location.href); } catch (e) { return; }
      var m = u.pathname.match(/\/go\/([a-z0-9-]+)/i);
      var whopSlug = /whop\.com$/i.test(u.hostname) ? (u.pathname.split("/").filter(Boolean).pop() || "") : "";
      posthog.capture("cta_click", {
        kind: kind,
        cta: ph || (m ? m[1] : whopSlug || (kind === "booking" ? (/^mailto:/i.test(href) ? "email" : "calendly") : "stripe")),
        from: a.getAttribute("data-ph-from") || u.searchParams.get("from") || "",
        label: (a.textContent || "").replace(/\s+/g, " ").trim().slice(0, 80),
        href: u.protocol === "mailto:" ? "mailto:" + u.pathname : u.origin + u.pathname + u.hash,
        page: location.pathname,
        utm_source: u.searchParams.get("utm_source") || "",
        utm_medium: u.searchParams.get("utm_medium") || "",
        utm_campaign: u.searchParams.get("utm_campaign") || "",
        utm_content: u.searchParams.get("utm_content") || ""
      }, { send_instantly: true, transport: "sendBeacon" });
      // buy_click fallback: pages that load buy-link-helper.js get buy_click from the
      // helper (it owns URL decoration there); everywhere else this handler fires it,
      // so every buy CTA carries product/price/page/utm. Offer Payment Links keep
      // their href UTMs and are never rewritten.
      if (kind === "checkout" && !window.AtlasBuyLink) {
        var stripeId = (u.pathname.split("/").filter(Boolean).pop() || "");
        var product = whopSlug || (m ? m[1].toLowerCase() : STRIPE_PRODUCTS[stripeId] || "stripe");
        var buyProps = {
          product: product,
          page: location.pathname,
          utm_source: u.searchParams.get("utm_source") || "",
          utm_medium: u.searchParams.get("utm_medium") || "",
          utm_campaign: u.searchParams.get("utm_campaign") || "",
          utm_content: u.searchParams.get("utm_content") || "",
          href: u.origin + u.pathname
        };
        if (BUY_PRICES[product] != null) { buyProps.price = BUY_PRICES[product]; buyProps.price_currency = "USD"; }
        if (product === "fd-starter-2027") buyProps.offer = "fd-starter-2027";
        posthog.capture("buy_click", buyProps, { send_instantly: true, transport: "sendBeacon" });
      }
    }, true);

    // 2026-12-01 identity stitch + 2026-12-02 intent-click fix. ONE capture-phase click handler (bound once, so nothing double-fires):
    //  1) same-site /go/* and /triage links: set a 2-minute /go cookie ph_stitch=<distinct_id>|<session_id>|<click_id>, so the
    //     server go_click / triage_click joins this page's $pageview session (ids never ride in the redirect URL);
    //     every /go link gets ?from=. Plain /triage links are NOT rewritten (2026-12-08): they open the on-site /triage page.
    //     2026-12-15: /go links also get ph_did/ph_sid query params at click time (same ids as the cookie), so the
    //     server capture stitches via=client_stitched even if the cookie is blocked; skipped when PostHog is not
    //     loaded (handler returns above) or the visitor has opted out. The server never forwards them off-site.
    //  2) client-side go_click (triage_click for triage) for those links and for same-site /send-your-bill links, sent over
    //     sendBeacon BEFORE navigation with { cta, from, source: "client", click_id }. The server /go capture stays and is
    //     tagged source: "server" with the same click_id (client_click_id), so the pair of one click is easy to dedupe.
    //  If PostHog has not finished loading, nothing is sent from the browser and the server /go event still fires.
    if (!window.__phIntentBound) {
      window.__phIntentBound = true;
      var lastIntentAt = 0, lastIntentKey = "";
      document.addEventListener("click", function (ev) {
        try {
          var a = ev.target && ev.target.closest ? ev.target.closest("a[href]") : null;
          if (!a || !window.posthog || !posthog.__loaded) return;
          // Wed Dec 23: named conversion event for the homepage #pay booking CTA (tel: demo link excluded).
          try {
            var hpHref = a.getAttribute("href") || "";
            var hpCta = a.getAttribute("data-ph-cta") || "";
            var hpText = (a.textContent || "").replace(/\s+/g, " ").trim();
            if (!/^tel:/i.test(hpHref) && hpCta !== "demo-call" && (hpText === "Book a free 30-minute call" || hpCta === "triage") &&
                (a.matches('a[data-ph-from="home-pay"][data-ph-cta="triage"]') ||
                 (hpHref.indexOf("/triage?from=home-pay") !== -1 && location.pathname === "/"))) {
              posthog.capture("home_pay_booking_click", {
                from: "home-pay",
                page_path: location.pathname,
                $session_id: posthog.get_session_id ? posthog.get_session_id() : undefined,
                cta_text: hpText.slice(0, 80)
              }, { send_instantly: true, transport: "sendBeacon" });
            }
          } catch (e2) {}
          var u = new URL(a.href, location.href);
          if (u.host !== location.host) return;
          // 2026-12-08: plain same-site /triage links now open the on-site /triage scope page (no /go/triage hop to the calendar).
          // They still log a client-side triage_click below; the link itself is never rewritten.
          var go = u.pathname.match(/^\/go\/([a-z0-9-]+)\/?$/i);
          var triagePage = /^\/triage\/?$/.test(u.pathname) && !/^\/triage\/?$/.test(location.pathname);
          var bill = /^\/send-your-bill\/?$/.test(u.pathname) && !/^\/send-your-bill\/?$/.test(location.pathname);
          if (!go && !bill && !triagePage) return;
          var from = u.searchParams.get("from") || a.getAttribute("data-ph-from") || (location.pathname.replace(/^\/+|\/+$/g, "").replace(/\//g, "-") || "home");
          var did = posthog.get_distinct_id && posthog.get_distinct_id();
          var ssid = posthog.get_session_id && posthog.get_session_id();
          var cid = Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
          if (go) {
            // short-lived first-party cookie scoped to /go, so the ids never ride along to the off-site redirect target.
            if (did) document.cookie = "ph_stitch=" + encodeURIComponent(did + "|" + (ssid || "") + "|" + cid) + "; Path=/go; Max-Age=120; SameSite=Lax; Secure";
            if (did && !(posthog.has_opted_out_capturing && posthog.has_opted_out_capturing())) {
              u.searchParams.set("ph_did", did);
              if (ssid) u.searchParams.set("ph_sid", ssid);
            }
            if (!u.searchParams.get("from")) u.searchParams.set("from", from);
            a.href = u.toString();
          }
          var key = u.pathname;
          var now = Date.now();
          if (key === lastIntentKey && now - lastIntentAt < 1000) return;
          lastIntentKey = key; lastIntentAt = now;
          posthog.capture((go && /^triage$/i.test(go[1])) || triagePage ? "triage_click" : "go_click", {
            cta: a.getAttribute("data-ph-cta") || (go ? go[1].toLowerCase() : triagePage ? "triage" : "send-your-bill"),
            slug: go ? go[1].toLowerCase() : triagePage ? "triage" : "send-your-bill",
            from: from,
            source: "client",
            via: "client_cta",
            click_id: cid,
            page: location.pathname,
            href: u.origin + u.pathname
          }, { send_instantly: true, transport: "sendBeacon" });
        } catch (e) {}
      }, true);
    }

    var sid = q.get("session_id") || "";
    var thanks = /^\/thanks(\.html)?\/?$/.test(location.pathname);
    var workflowThanks = /^\/workflow\/thanks(\.html)?\/?$/.test(location.pathname);
    var consultThanks = /^\/consult\/thanks(\.html)?\/?$/.test(location.pathname);
    var deploySuccess = /^\/deploy\/success\/?$/.test(location.pathname);
    if ((thanks || workflowThanks || consultThanks || deploySuccess) && /^cs_(live|test)_[A-Za-z0-9]+$/.test(sid) && !localStorage.getItem("ph_purchase_" + sid)) {
      localStorage.setItem("ph_purchase_" + sid, "1");
      posthog.capture("purchase", {
        session_id: sid,
        livemode: sid.indexOf("cs_live_") === 0,
        offer: consultThanks ? (q.get("offer") || "consult") : workflowThanks ? "first-workflow" : deploySuccess ? (q.get("plan") || "deploy") : "first-deploy"
      });
    }
  } catch (e) {}
})();
