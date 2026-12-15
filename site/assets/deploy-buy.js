// Shared buy_click capture for /deploy/ and the buyer preview.
// Properties always include page: "/deploy/" so the PostHog funnel step matches.

export function captureEvent(name, props) {
  try {
    if (typeof window !== "undefined" && window.posthog && typeof window.posthog.capture === "function") {
      window.posthog.capture(name, props, { send_instantly: true, transport: "sendBeacon" });
    }
  } catch {
    /* analytics must never block the flow */
  }
}

export function captureBuyClick(props) {
  try {
    if (typeof window !== "undefined" && window.posthog && typeof window.posthog.capture === "function") {
      window.posthog.capture("buy_click", props, { send_instantly: true, transport: "sendBeacon" });
    }
  } catch {
    /* analytics must never block checkout */
  }
}

export function posthogDistinctId() {
  try {
    if (typeof window !== "undefined" && window.posthog && typeof window.posthog.get_distinct_id === "function") {
      return String(window.posthog.get_distinct_id() || "").slice(0, 200);
    }
  } catch {
    /* ignore */
  }
  return "";
}
