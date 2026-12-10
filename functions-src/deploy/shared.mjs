// First Deploy — phase 1 "Deploy in 2 Minutes" engine core.
// Crawl a small-business site politely, extract grounded facts, and build an
// "agent kit" (business profile + voice/chat prompts + FAQs + demo questions).
// This module is storage- and LLM-agnostic: handlers pass in a Blobs-like store
// ({ get, setJSON }) and optionally the xAI caller from llm.mjs. Everything here
// must work with no API key: the deterministic extractor is the fallback kit.
import { lookup } from "node:dns/promises";
import { createHash } from "node:crypto";
import { fieldLabel, formatUnknowns } from "../../site/assets/field-label.js";

export { fieldLabel, formatUnknowns };

// Kit schema/engine version. Bump whenever extraction, grounding, or kit shape
// changes materially — the URL cache key embeds it, so stale kits are never served.
export const ENGINE_VERSION = 9;
export const BOT_UA = "FirstDeployBot/1.0 (+https://firstdeploy.ai/deploy)";
export const CAPS = {
  maxPages: 6, // homepage + up to 5 same-domain pages
  maxBytesPerPage: 1_500_000,
  maxTextCharsPerPage: 14_000, // sent to the LLM / stored excerpt budget
  perRequestTimeoutMs: 12_000,
  crawlDeadlineMs: 50_000, // whole crawl budget; generation target stays < ~2 min
  maxRedirects: 4,
  generatePerIpPerHour: 5,
  chatPerIpPerMin: 30,
  dailyGenerateCap: 100,
};

export class DeployError extends Error {
  constructor(status, message, code = "") {
    super(message);
    this.status = status;
    this.code = code;
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const sha256 = (s) => createHash("sha256").update(String(s)).digest("hex");
export const esc = (v) =>
  String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

// ---------- URL validation / SSRF guard ----------

const US_STATES = new Set(
  "AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY".split(" ")
);

export function parseIpv4(host) {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (!m) return null;
  const parts = m.slice(1).map(Number);
  return parts.every((n) => n >= 0 && n <= 255) ? parts : null;
}

export function isPrivateIp(ip) {
  const v4 = parseIpv4(ip);
  if (v4) {
    const [a, b] = v4;
    return (
      a === 0 || a === 10 || a === 127 ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 169 && b === 254) || // link-local (cloud metadata)
      (a === 100 && b >= 64 && b <= 127) || // CGNAT
      a >= 224 // multicast / reserved
    );
  }
  const lower = String(ip).toLowerCase();
  if (lower.includes(":")) {
    if (lower === "::1" || lower === "::") return true;
    const mapped = /::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(lower);
    if (mapped) return isPrivateIp(mapped[1]);
    const first = parseInt(lower.split(":")[0] || "0", 16);
    if ((first & 0xfe00) === 0xfc00) return true; // fc00::/7 unique-local
    if ((first & 0xffc0) === 0xfe80) return true; // fe80::/10 link-local
    if ((first & 0xff00) === 0xff00) return true; // multicast
    return false;
  }
  return true; // not a parseable IP literal: treat as unsafe
}

/** Validate shape only (no DNS). Returns a normalized URL. Throws DeployError. */
export function validateBusinessUrl(raw) {
  let input = String(raw || "").trim();
  if (!input) throw new DeployError(400, "Paste a business website URL to continue.", "url_required");
  if (input.length > 500) throw new DeployError(400, "That URL is too long.", "url_too_long");
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(input) && !/^https?:\/\//i.test(input))
    throw new DeployError(400, "Only http:// and https:// website URLs can be crawled.", "url_scheme");
  if (!/^https?:\/\//i.test(input)) input = "https://" + input;
  let url;
  try {
    url = new URL(input);
  } catch {
    throw new DeployError(400, "That does not look like a valid website URL.", "url_invalid");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:")
    throw new DeployError(400, "Only http:// and https:// website URLs can be crawled.", "url_scheme");
  if (url.username || url.password)
    throw new DeployError(400, "URLs with embedded credentials are not allowed.", "url_credentials");
  const port = url.port ? Number(url.port) : url.protocol === "https:" ? 443 : 80;
  if (port !== 80 && port !== 443)
    throw new DeployError(400, "Only standard web ports (80/443) can be crawled.", "url_port");
  const host = url.hostname.toLowerCase().replace(/\.$/, "").replace(/^\[/, "").replace(/\]$/, "");
  if (!host || host.includes("_") && !/^[a-z0-9.-]+$/i.test(host))
    throw new DeployError(400, "That hostname is not valid.", "url_host");
  if (
    host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") ||
    host.endsWith(".internal") || host.endsWith(".lan") || host.endsWith(".home") || host.endsWith(".corp")
  )
    throw new DeployError(400, "That address points inside a private network and cannot be crawled.", "url_private_host");
  if (parseIpv4(host) || host.includes(":")) {
    if (isPrivateIp(host))
      throw new DeployError(400, "That address is a private or reserved IP and cannot be crawled.", "url_private_ip");
  }
  url.hash = "";
  return url;
}

/** DNS-check every A/AAAA result; any private answer rejects the host. */
export async function assertHostPublic(hostname, lookupFn = lookup) {
  const host = hostname.toLowerCase().replace(/\.$/, "").replace(/^\[/, "").replace(/\]$/, "");
  if (parseIpv4(host) || host.includes(":")) {
    if (isPrivateIp(host)) throw new DeployError(400, "That address is a private or reserved IP and cannot be crawled.", "url_private_ip");
    return [host];
  }
  let results;
  try {
    results = await lookupFn(host, { all: true, verbatim: true });
  } catch {
    throw new DeployError(502, "We could not resolve that website. Check the address and try again.", "dns_failed");
  }
  const ips = (Array.isArray(results) ? results : [results]).map((r) => (typeof r === "string" ? r : r.address)).filter(Boolean);
  if (!ips.length) throw new DeployError(502, "We could not resolve that website. Check the address and try again.", "dns_failed");
  if (ips.some((ip) => isPrivateIp(ip)))
    throw new DeployError(400, "That website resolves to a private network address and cannot be crawled.", "url_private_dns");
  return ips;
}

// ---------- robots.txt ----------

/** Minimal robots parser for our bot token (falls back to `*`). Longest-match wins. */
export function parseRobots(text, botToken = "firstdeploybot") {
  const groups = [];
  let current = null;
  for (const rawLine of String(text || "").split(/\r?\n/)) {
    const line = rawLine.replace(/#.*$/, "").trim();
    if (!line) continue;
    const idx = line.indexOf(":");
    if (idx < 0) continue;
    const field = line.slice(0, idx).trim().toLowerCase();
    const value = line.slice(idx + 1).trim();
    if (field === "user-agent") {
      if (!current || current.rules.length || current.delay !== null) current = { agents: [], rules: [], delay: null };
      current.agents.push(value.toLowerCase());
      groups.push(current);
    } else if (current && field === "disallow") current.rules.push({ type: "disallow", path: value });
    else if (current && field === "allow") current.rules.push({ type: "allow", path: value });
    else if (current && field === "crawl-delay") {
      const n = Number(value);
      if (Number.isFinite(n)) current.delay = n;
    }
  }
  const wanted = botToken.toLowerCase();
  const group =
    groups.find((g) => g.agents.includes(wanted)) ||
    groups.find((g) => g.agents.some((a) => wanted.startsWith(a) && a.length >= 4)) ||
    groups.find((g) => g.agents.includes("*")) ||
    null;
  const rules = group ? group.rules : [];
  return {
    crawlDelayMs: group?.delay ? Math.min(group.delay, 10) * 1000 : 0,
    isAllowed(pathname) {
      let best = null;
      for (const r of rules) {
        if (!r.path) continue;
        if (pathname.startsWith(r.path) && (!best || r.path.length > best.path.length)) best = r;
      }
      return !(best && best.type === "disallow");
    },
  };
}

// ---------- polite fetch (manual redirects, byte cap, per-hop validation) ----------

/**
 * Fetch text with SSRF checks on every redirect hop. Returns { url, status, text, bytes, truncated }.
 * Non-HTML content types on page fetches are rejected by contentTypeOk when provided.
 */
export async function fetchText(startUrl, opts = {}) {
  const {
    timeoutMs = CAPS.perRequestTimeoutMs,
    maxBytes = CAPS.maxBytesPerPage,
    fetchImpl = fetch,
    lookupFn = lookup,
    contentTypeOk = null,
    headers = {},
  } = opts;
  let url = startUrl;
  for (let hop = 0; hop <= CAPS.maxRedirects; hop++) {
    await assertHostPublic(url.hostname, lookupFn);
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    let res;
    try {
      res = await fetchImpl(url.toString(), {
        method: "GET",
        redirect: "manual",
        signal: ctrl.signal,
        headers: { "user-agent": BOT_UA, accept: "text/html,application/xhtml+xml,text/plain;q=0.8,*/*;q=0.1", ...headers },
      });
    } catch (e) {
      clearTimeout(timer);
      if (e?.name === "AbortError") throw new DeployError(504, "That page took too long to respond.", "fetch_timeout");
      throw new DeployError(502, "We could not fetch that website.", "fetch_failed");
    }
    clearTimeout(timer);
    if (res.status >= 300 && res.status < 400 && res.headers.get("location")) {
      if (hop === CAPS.maxRedirects) throw new DeployError(502, "That website redirects too many times.", "fetch_redirects");
      const next = validateBusinessUrl(new URL(res.headers.get("location"), url).toString());
      url = next;
      continue;
    }
    if (contentTypeOk && !contentTypeOk(res.headers.get("content-type") || "")) {
      try { await res.body?.cancel?.(); } catch {}
      return { url, status: res.status, text: "", bytes: 0, truncated: false, skipped: "content-type" };
    }
    let text = "";
    let bytes = 0;
    let truncated = false;
    if (res.body && typeof res.body.getReader === "function") {
      const reader = res.body.getReader();
      const decoder = new TextDecoder("utf-8", { fatal: false });
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          bytes += value.byteLength;
          if (bytes > maxBytes) {
            truncated = true;
            text += decoder.decode(value.slice(0, Math.max(0, value.byteLength - (bytes - maxBytes))), { stream: true });
            try { await reader.cancel(); } catch {}
            break;
          }
          text += decoder.decode(value, { stream: true });
        }
        text += decoder.decode();
      } catch {
        /* partial text is still usable */
      }
    } else {
      const raw = await res.text();
      bytes = new TextEncoder().encode(raw).length;
      truncated = bytes > maxBytes;
      text = truncated ? raw.slice(0, maxBytes) : raw;
    }
    return { url, status: res.status, text, bytes, truncated };
  }
  throw new DeployError(502, "That website redirects too many times.", "fetch_redirects");
}

const htmlContentOk = (ct) => /text\/html|application\/xhtml\+xml/i.test(ct);

// ---------- HTML extraction (no deps) ----------

const NAMED_ENTITIES = {
  aacute: "á", Aacute: "Á", agrave: "à", Agrave: "À", acirc: "â", Acirc: "Â", auml: "ä", Auml: "Ä", aring: "å", Aring: "Å", atilde: "ã", Atilde: "Ã", aelig: "æ", AElig: "Æ",
  ccedil: "ç", Ccedil: "Ç",
  eacute: "é", Eacute: "É", egrave: "è", Egrave: "È", ecirc: "ê", Ecirc: "Ê", euml: "ë", Euml: "Ë",
  iacute: "í", Iacute: "Í", igrave: "ì", igrave_: "ì", Igrave: "Ì", icirc: "î", Icric: "Î", iuml: "ï", Iuml: "Ï",
  ntilde: "ñ", Ntilde: "Ñ",
  oacute: "ó", Oacute: "Ó", ograve: "ò", Ograve: "Ò", ocirc: "ô", Ocirc: "Ô", ouml: "ö", Ouml: "Ö", oslash: "ø", Oslash: "Ø", otilde: "õ", Otilde: "Õ",
  uacute: "ú", Uacute: "Ú", ugrave: "ù", Ugrave: "Ù", ucirc: "û", Ucirc: "Û", uuml: "ü", Uuml: "Ü",
  yacute: "ý", Yacute: "Ý", yuml: "ÿ", Yuml: "Ÿ", szlig: "ß",
  lsquo: "‘", rsquo: "’", ldquo: "“", rdquo: "”", sbquo: "‚", bdquo: "„", laquo: "«", raquo: "»",
  ndash: "–", mdash: "—", hellip: "…", middot: "·", bull: "•", deg: "°", copy: "©", reg: "®", trade: "™",
  euro: "€", pound: "£", cent: "¢", curren: "¤",
  amp: "&", AMP: "&", lt: "<", LT: "<", gt: ">", GT: ">", quot: '"', QUOT: '"', apos: "'", nbsp: " ", iexcl: "¡", iquest: "¿", times: "×", divide: "÷", plusmn: "±", micro: "µ", para: "¶", sect: "§",
};

export function decodeEntities(s) {
  return String(s || "")
    .replace(/&#x([0-9a-fA-F]+);/g, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(parseInt(d, 10)))
    .replace(/&([A-Za-z]+);/g, (m, name) => NAMED_ENTITIES[name] ?? m);
}

const cleanText = (s) => decodeEntities(s).replace(/[\s\u00a0]+/g, " ").trim();

function attr(tag, name) {
  const m = new RegExp(`${name}\\s*=\\s*"([^"]*)"|${name}\\s*=\\s*'([^']*)'`, "i").exec(tag);
  return m ? decodeEntities(m[1] ?? m[2] ?? "") : "";
}

export function extractPage(html, pageUrl) {
  const raw = String(html || "");
  const title = cleanText((/<title[^>]*>([\s\S]*?)<\/title>/i.exec(raw)?.[1] || "").replace(/<[^>]+>/g, " "));
  let metaDescription = "";
  let ogSiteName = "";
  let ogTitle = "";
  let ogDescription = "";
  const metaItems = [];
  for (const m of raw.matchAll(/<meta\b[^>]*>/gi)) {
    const tag = m[0];
    const name = (attr(tag, "name") || attr(tag, "property")).toLowerCase();
    if (name === "description") metaDescription = attr(tag, "content");
    else if (name === "og:site_name") ogSiteName = attr(tag, "content");
    else if (name === "og:title") ogTitle = attr(tag, "content");
    else if (name === "og:description" || name === "twitter:description") ogDescription = attr(tag, "content");
    const itemprop = attr(tag, "itemprop").toLowerCase();
    if (itemprop) metaItems.push({ itemprop, content: attr(tag, "content") });
  }
  if (!metaDescription) metaDescription = ogDescription;
  const jsonld = [];
  for (const m of raw.matchAll(/<script[^>]+type\s*=\s*"application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      const parsed = JSON.parse(m[1].trim());
      const items = Array.isArray(parsed) ? parsed : parsed?.["@graph"] ? parsed["@graph"] : [parsed];
      for (const it of items) if (it && typeof it === "object") jsonld.push(it);
    } catch {}
  }
  const headings = [];
  for (const m of raw.matchAll(/<h([1-3])\b[^>]*>([\s\S]*?)<\/h\1>/gi)) {
    const t = cleanText(m[2].replace(/<[^>]+>/g, " "));
    if (t && t.length <= 120) headings.push(t);
  }
  const listItems = [];
  const navItems = [];
  // Body lists first; nav-menu lists are collected separately as a last-resort
  // tier (product categories often live in header mega-menus, but so do hub
  // labels like "City Water" / "Compare Systems" — filtered downstream).
  const bodyOnly = raw.replace(/<(nav|header|footer)\b[\s\S]*?<\/\1>/gi, " ");
  for (const m of bodyOnly.matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/gi)) {
    const t = cleanText(m[1].replace(/<[^>]+>/g, " "));
    if (t && t.length >= 3 && t.length <= 80) listItems.push(t);
  }
  for (const m of raw.matchAll(/<(nav|header|footer)\b[\s\S]*?<\/\1>/gi)) {
    for (const li of m[0].matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/gi)) {
      const t = cleanText(li[1].replace(/<[^>]+>/g, " "));
      if (t && t.length >= 3 && t.length <= 80) navItems.push(t);
    }
  }
  // Tier 2 (JS-rendered sites): embedded JSON payloads (__NEXT_DATA__, app state)
  // and meta itemprop data are part of the served HTML, so facts found there are
  // still "on the site" — collect them before any rendering is needed.
  const embedded = collectEmbeddedFacts(raw, metaItems);
  const links = [];
  const telHrefs = [];
  const mailtoHrefs = [];
  for (const m of raw.matchAll(/<a\b[^>]*>/gi)) {
    const href = attr(m[0], "href");
    if (!href) continue;
    if (/^tel:/i.test(href)) telHrefs.push(href.replace(/^tel:/i, ""));
    else if (/^mailto:/i.test(href)) mailtoHrefs.push(href.replace(/^mailto:/i, "").split("?")[0]);
    else links.push(href);
  }
  // FAQ pairs from <details><summary>
  const detailFaqs = [];
  for (const m of raw.matchAll(/<details\b[^>]*>([\s\S]*?)<\/details>/gi)) {
    const q = cleanText((/<summary[^>]*>([\s\S]*?)<\/summary>/i.exec(m[1])?.[1] || "").replace(/<[^>]+>/g, " "));
    const a = cleanText(m[1].replace(/<summary[^>]*>[\s\S]*?<\/summary>/i, "").replace(/<[^>]+>/g, " "));
    if (q && a) detailFaqs.push({ q, a: a.slice(0, 600) });
  }
  let body = raw
    .replace(/<script\b[\s\S]*?<\/script>/gi, " ")
    .replace(/<style\b[\s\S]*?<\/style>/gi, " ")
    .replace(/<noscript\b[\s\S]*?<\/noscript>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ");
  // Keep paragraphish breaks before stripping tags.
  body = body.replace(/<\/(p|div|li|h[1-6]|section|article|tr|dt|dd)>/gi, "\n").replace(/<br\s*\/?>/gi, "\n");
  const text = decodeEntities(body.replace(/<[^>]+>/g, " "))
    .split("\n")
    .map((l) => l.replace(/[ \t]+/g, " ").trim())
    .filter((l) => l.length >= 2)
    .join("\n");
  // Service lists are often plain dash-prefixed text lines ("Services:
  // - Hair cuts and styles -Smoothing treatments …"), not <li> items.
  const serviceLines = [];
  {
    const seenSvc = new Set();
    const addSvc = (s) => {
      const v = cleanText(s).replace(/^[-•·*]\s*/, "").trim();
      if (v.length >= 3 && v.length <= 80 && !seenSvc.has(v.toLowerCase())) {
        seenSvc.add(v.toLowerCase());
        serviceLines.push(v);
      }
    };
    let inServices = false;
    let run = 0;
    for (const line of text.split("\n")) {
      if (/^(our\s+)?(services|offerings|specialities|specialties|treatments)\s*:?$/i.test(line)) {
        inServices = true;
        run = 0;
        continue;
      }
      if (inServices) {
        if (/^&?\s*more!?$/i.test(line)) { inServices = false; continue; }
        addSvc(line);
        if (++run >= 12) inServices = false;
        continue;
      }
      const dash = line.match(/^[-•·*]\s*(.+)$/);
      if (dash) addSvc(dash[1]);
    }
  }
  const dataText = [
    ...embedded.names, ...embedded.phones, ...embedded.emails, ...embedded.hours, ...embedded.services,
    ...embedded.addresses.flatMap((a) => [a.city, a.region, a.country].filter(Boolean)),
    ...metaItems.map((m) => m.content),
  ].filter(Boolean).join(" ").slice(0, 8000);
  return {
    url: pageUrl,
    title,
    metaDescription: cleanText(metaDescription),
    ogSiteName: cleanText(ogSiteName),
    ogTitle: cleanText(ogTitle),
    headings,
    listItems,
    serviceLines,
    navItems,
    links,
    telHrefs,
    mailtoHrefs,
    jsonld,
    embedded,
    dataText,
    detailFaqs,
    text,
  };
}

/** Walk embedded JSON payloads + itemprop metas, collecting business-shaped values. */
function collectEmbeddedFacts(raw, metaItems = []) {
  const out = { names: [], phones: [], emails: [], hours: [], addresses: [], services: [] };
  const seen = { names: new Set(), phones: new Set(), emails: new Set(), hours: new Set(), services: new Set() };
  const add = (bucket, v) => {
    const s = cleanText(v);
    if (s && !seen[bucket].has(s)) { seen[bucket].add(s); out[bucket].push(s); }
  };
  for (const m of metaItems) {
    if (m.itemprop === "telephone") add("phones", m.content);
    else if (m.itemprop === "email") add("emails", m.content);
    else if (m.itemprop === "name") add("names", m.content);
    else if (m.itemprop === "addresslocality" || m.itemprop === "addressregion") {
      const cur = out.addresses[out.addresses.length - 1] || (out.addresses[0] = { city: null, region: null, country: null });
      if (m.itemprop === "addresslocality") cur.city = cleanText(m.content) || null;
      else cur.region = cleanText(m.content) || null;
    }
  }
  let nodes = 0;
  const walk = (value, depth) => {
    if (!value || depth > 14 || nodes++ > 8000) return;
    if (Array.isArray(value)) {
      for (const v of value) walk(v, depth + 1);
      return;
    }
    if (typeof value !== "object") return;
    const keys = Object.keys(value);
    const city = value.addressLocality || value.city;
    const region = value.addressRegion || value.state || value.region;
    if (city || region) {
      const addr = { city: cleanText(city || "") || null, region: cleanText(region || "") || null, country: cleanText(value.addressCountry || value.country || "") || null };
      if (!out.addresses.some((a) => a.city === addr.city && a.region === addr.region)) out.addresses.push(addr);
    }
    const businessish = Boolean(value.address || value.telephone || value.phone || value["@type"]);
    for (const k of keys) {
      const lk = k.toLowerCase();
      const v = value[k];
      if (typeof v === "string") {
        if (["telephone", "phone", "phonenumber", "phone_number", "mobile", "tel"].includes(lk)) add("phones", v);
        else if (lk === "email" || lk === "emailaddress") add("emails", v);
        else if (lk === "openinghours" || lk === "hours") add("hours", v);
        else if (businessish && ["name", "storename", "businessname", "locationname"].includes(lk)) add("names", v);
      } else if (Array.isArray(v)) {
        if (lk === "openinghours" || lk === "hours") {
          for (const s of v) if (typeof s === "string") add("hours", s);
        } else if (["services", "service", "offerings", "specialties", "categories"].includes(lk)) {
          for (const s of v) {
            if (typeof s === "string") add("services", s);
            else if (s && typeof s === "object" && typeof s.name === "string") add("services", s.name);
          }
        }
        walk(v, depth + 1);
      } else if (v && typeof v === "object") walk(v, depth + 1);
    }
  };
  for (const m of raw.matchAll(/<script\b[^>]*(?:type\s*=\s*"application\/(?:ld\+)?json"|id\s*=\s*"__NEXT_DATA__")[^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      walk(JSON.parse(m[1].trim()), 0);
    } catch {
      // Unparseable/truncated payload: fall back to key-pattern sweep below.
    }
  }
  // Pattern sweep over the raw HTML catches values in payloads that did not parse.
  for (const m of raw.matchAll(/"addressLocality"\s*:\s*"([^"]{1,60})"/g)) {
    if (!out.addresses.some((a) => a.city === cleanText(m[1]))) out.addresses.push({ city: cleanText(m[1]), region: null, country: null });
  }
  for (const m of raw.matchAll(/"(?:telephone|phone)"\s*:\s*"([^"]{7,30})"/gi)) add("phones", m[1]);
  for (const m of raw.matchAll(/"openingHours"\s*:\s*\[([^\]]{0,400})\]/g)) {
    for (const s of m[1].matchAll(/"([^"]{3,80})"/g)) add("hours", s[1]);
  }
  return out;
}

// ---------- fact extraction ----------

const normalizePhone = (raw) => {
  const digits = String(raw || "").replace(/\D/g, "");
  const ten = digits.length === 11 && digits.startsWith("1") ? digits.slice(1) : digits;
  if (ten.length !== 10) return null;
  return { display: `(${ten.slice(0, 3)}) ${ten.slice(3, 6)}-${ten.slice(6)}`, digits: ten };
};

export function extractPhones(page) {
  const found = new Map();
  for (const href of page.telHrefs || []) {
    const p = normalizePhone(href);
    if (p) found.set(p.digits, p.display);
  }
  const re = /(?:\+?1[\s.-]?)?(\(?\d{3}\)?)[\s.-](\d{3})[\s.-](\d{4})\b/g;
  for (const m of (page.text + "\n" + (page.dataText || "")).matchAll(re)) {
    const p = normalizePhone(m[0]);
    if (p && !/^555/.test(p.digits.slice(3))) found.set(p.digits, p.display);
  }
  for (const ph of page.embedded?.phones || []) {
    const p = normalizePhone(ph);
    if (p) found.set(p.digits, p.display);
  }
  return [...found.values()];
}

export function extractEmails(page) {
  const found = new Set();
  const re = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
  const candidates = [...(page.mailtoHrefs || []), ...(page.embedded?.emails || []), ...page.text.matchAll(re), ...(page.dataText || "").matchAll(re)];
  for (const c of candidates) {
    const e = String(c?.[0] ?? c).trim().toLowerCase();
    if (!e || /example\.|@2x\.|\.png$|\.jpg$|sentry|wixpress|domain\.com/i.test(e)) continue;
    if (/^[a-z0-9._%+-]{1,64}@[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(e)) found.add(e);
  }
  return [...found];
}

const DAY_LINE_RE = /\b(mon|tue|wed|thu|fri|sat|sun|monday|tuesday|wednesday|thursday|friday|saturday|sunday)s?\b/i;

export function extractHours(pages) {
  const lines = [];
  const seen = new Set();
  const push = (s) => {
    const t = cleanText(s);
    if (t && t.length >= 8 && t.length <= 160 && !seen.has(t)) { seen.add(t); lines.push(t); }
  };
  for (const page of pages) {
    for (const item of page.jsonld || []) {
      const oh = item.openingHours || item.openingHoursSpecification;
      if (Array.isArray(oh)) oh.forEach((o) => push(typeof o === "string" ? o : `${o?.dayOfWeek || ""} ${o?.opens || ""}-${o?.closes || ""}`));
      else if (typeof oh === "string") push(oh);
    }
    for (const h of page.embedded?.hours || []) push(h);
    for (const line of page.text.split("\n")) {
      if (DAY_LINE_RE.test(line) && /(\d\s*(am|pm|:\d{2})|\bclosed\b|24\s*hours?)/i.test(line)) push(line);
      if (lines.length >= 10) break;
    }
    if (lines.length >= 10) break;
  }
  return lines.slice(0, 8);
}

const DAY_ORDER = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const DAY_TOKEN = { mo: "Mon", mon: "Mon", tu: "Tue", tue: "Tue", we: "Wed", wed: "Wed", th: "Thu", thu: "Thu", fr: "Fri", fri: "Fri", sa: "Sat", sat: "Sat", su: "Sun", sun: "Sun" };

function parseDayTime(hourStr, minStr, mer) {
  let hour = parseInt(hourStr, 10);
  const min = minStr ? parseInt(minStr, 10) : 0;
  const mm = min ? `:${String(min).padStart(2, "0")}` : "";
  return {
    hour,
    suffix: mer ? mer.toLowerCase() : null,
    label: `${hour}${mm}${mer || ""}`,
    bare: `${hour}${mm}`,
    withSuffix(s) { return `${hour}${mm}${s}`; },
  };
}

/**
 * Format raw hours lines as a compact readable string:
 * ["Tuesday 4pm-9pm", …, "Sunday Closed", "Monday Closed"] →
 * "Tue–Sat 4–9pm; closed Sun–Mon". Consecutive days with equal hours are
 * grouped; closed days are listed last (wrapping Sun–Mon merges). Lines that
 * don't parse fall back to a semicolon join of the originals.
 */
export function formatHours(lines) {
  const list = (lines || []).map((l) => String(l || "").trim()).filter(Boolean);
  if (!list.length) return "";
  const expandFullDays = (s) =>
    s
      .replace(/monday/g, " mon ").replace(/tuesday/g, " tue ").replace(/wednesday/g, " wed ")
      .replace(/thursday/g, " thu ").replace(/friday/g, " fri ").replace(/saturday/g, " sat ").replace(/sunday/g, " sun ");
  const byDay = new Map();
  for (const raw of list) {
    const line = expandFullDays(raw.toLowerCase());
    const hits = [...line.matchAll(/\b(mon|tue|wed|thu|fri|sat|sun|mo|tu|we|th|fr|sa|su)\b/g)];
    if (!hits.length) continue;
    const consumed = new Set();
    for (let i = 0; i < hits.length; i++) {
      if (consumed.has(i)) continue;
      const hit = hits[i];
      let days = [DAY_TOKEN[hit[1]]];
      let segEnd = i + 1 < hits.length ? hits[i + 1].index : line.length;
      const rangeM = line.slice(hit.index).match(/^\s*(?:mon|tue|wed|thu|fri|sat|sun|mo|tu|we|th|fr|sa|su)\s*(?:-|–|—|\bto\b|\bthrough\b)\s*(mon|tue|wed|thu|fri|sat|sun|mo|tu|we|th|fr|sa|su)\b/);
      if (rangeM) {
        const a = DAY_ORDER.indexOf(DAY_TOKEN[hit[1]]);
        const b = DAY_ORDER.indexOf(DAY_TOKEN[rangeM[1]]);
        if (b >= a) {
          days = DAY_ORDER.slice(a, b + 1);
          if (i + 1 < hits.length) consumed.add(i + 1);
          // The range's times live after the end-day token, past segEnd.
          segEnd = i + 2 < hits.length ? hits[i + 2].index : line.length;
        }
      }
      const seg = line.slice(hit.index, segEnd);
      let value = null;
      if (/\bclosed\b|\bclose\b/.test(seg)) {
        value = "closed";
      } else {
        const tm = seg.match(/(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\s*(?:-|–|—|\bto\b)\s*(\d{1,2})(?::(\d{2}))?\s*(am|pm)?/);
        if (!tm) continue;
        let start = parseDayTime(tm[1], tm[2], tm[3]);
        let end = parseDayTime(tm[4], tm[5], tm[6]);
        if (!start.suffix && end.suffix) {
          const s = start.hour > end.hour ? (end.suffix === "pm" ? "am" : "pm") : end.suffix;
          start = { ...start, suffix: s, label: start.withSuffix(s) };
        }
        if (!end.suffix && start.suffix) {
          const s = end.hour <= start.hour && end.hour !== 12 ? (start.suffix === "pm" ? "am" : "pm") : start.suffix;
          end = { ...end, suffix: s, label: end.withSuffix(s) };
        }
        if (!start.suffix && !end.suffix) {
          // 24-hour clocks: 08:00-17:00 → 8am–5pm (shared meridiem dropped)
          const f = (t) => {
            const h = t.hour;
            const mm = t.label.includes(":") ? t.label.slice(t.label.indexOf(":")) : "";
            if (h === 0) return `12${mm}am`;
            if (h < 12) return `${h}${mm}am`;
            if (h === 12) return `12${mm}pm`;
            return `${h - 12}${mm}pm`;
          };
          const fa = f(start);
          const fb = f(end);
          value = fa.endsWith("am") === fb.endsWith("am") ? `${fa.replace(/am|pm$/, "")}–${fb}` : `${fa}–${fb}`;
        } else {
          value = start.suffix === end.suffix ? `${start.bare}–${end.label}` : `${start.label}–${end.label}`;
        }
      }
      for (const d of days) byDay.set(d, value);
    }
  }
  if (!byDay.size) return list.join("; ");
  const segs = [];
  for (const d of DAY_ORDER) {
    const v = byDay.get(d);
    if (v === undefined) { continue; }
    const lastSeg = segs[segs.length - 1];
    if (lastSeg && lastSeg.value === v && DAY_ORDER.indexOf(lastSeg.days[lastSeg.days.length - 1]) === DAY_ORDER.indexOf(d) - 1) lastSeg.days.push(d);
    else segs.push({ value: v, days: [d] });
  }
  if (segs.length > 1) {
    const f = segs[0];
    const l = segs[segs.length - 1];
    if (f.value === "closed" && l.value === "closed") {
      segs[0] = { value: "closed", days: [...l.days, ...f.days] };
      segs.pop();
    }
  }
  const fmtDays = (ds) => (ds.length === 1 ? ds[0] : `${ds[0]}–${ds[ds.length - 1]}`);
  const open = segs.filter((s) => s.value !== "closed").map((s) => `${fmtDays(s.days)} ${s.value}`);
  const closed = segs.filter((s) => s.value === "closed").map((s) => `closed ${fmtDays(s.days)}`);
  return [...open, ...closed].join("; ");
}

export function extractLocation(pages) {
  for (const page of pages) {
    for (const item of page.jsonld || []) {
      const addr = item.address;
      const cities = Array.isArray(addr) ? addr : [addr].filter(Boolean);
      for (const a of cities) {
        if (a && typeof a === "object" && (a.addressLocality || a.addressRegion)) {
          return {
            city: cleanText(a.addressLocality || "") || null,
            region: cleanText(a.addressRegion || "") || null,
            country: cleanText(a.addressCountry || "") || null,
          };
        }
      }
    }
  }
  for (const page of pages) {
    for (const a of page.embedded?.addresses || []) {
      if (a.city || a.region) return { city: a.city || null, region: a.region || null, country: a.country || null };
    }
  }
  const counts = new Map();
  const re = /\b([A-Z][a-zA-Z.'-]+(?:\s[A-Z][a-zA-Z.'-]+)?),\s*([A-Z]{2})\b/g;
  const blocked = new Set(["mon", "tue", "wed", "thu", "fri", "sat", "sun", "jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"]);
  for (const page of pages) {
    for (const m of page.text.matchAll(re)) {
      const city = m[1].trim();
      if (!US_STATES.has(m[2]) || blocked.has(city.toLowerCase().split(" ")[0])) continue;
      const key = `${city}|${m[2]}`;
      counts.set(key, (counts.get(key) || 0) + 1);
    }
  }
  const best = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
  if (!best) return { city: null, region: null, country: null };
  const [city, region] = best[0].split("|");
  return { city, region, country: "US" };
}

const GENERIC_HEADINGS = new Set([
  "home", "menu", "navigation", "search", "login", "sign in", "cart", "welcome to our website",
  "contact us", "contact", "get in touch", "learn more", "read more", "our services", "services", "about us", "about",
  "store details", "business hours", "find us", "subscribe to our mailing list", "our offering", "awards",
  "learning center", "compare systems", "compare", "resources", "blog", "news", "careers", "support",
  "shop", "collections", "products", "systems", "view all", "see all", "shop all", "gift cards",
  "learn", "company", "faq", "reviews",
]);

/**
 * Why a candidate is not a real offering, or null if it passes.
 * Headings get the strictest pass: on marketing sites they are benefit claims
 * ("Better showers and baths"), event names ("New Years Eve Party"), or footer
 * labels ("Last Yelp") far more often than they are services.
 */
export function serviceJunkReason(raw, heading = false) {
  const t = cleanText(raw).replace(/[·•|]+$/, "").replace(/[:.]$/, "").trim();
  const key = t.toLowerCase();
  const words = t.split(/\s+/).filter(Boolean);
  if (t.length < 3 || t.length > 56) return "too long or too short";
  if (GENERIC_HEADINGS.has(key)) return "generic label";
  if (/^(home|menu|search|cart)\b/i.test(t)) return "navigation label";
  if (/^(call|subscribe|find us|send us)\b/i.test(t)) return "call-to-action, not a service";
  if (/^(reserve|book a|make a reservation)\b/i.test(t)) return "booking prompt, not a service";
  if (/\byou(r)?\b/i.test(t)) return "second-person marketing/CTA line";
  // Dietary/menu modifier notes ("Can Gluten Free", "add $4.00") annotate a
  // dish; they are not services.
  if (/\b(gluten[- ]free|vegan options?|vegetarian options?|substitutions?)\b/i.test(t) || /\badd\s+\$\d/i.test(t))
    return "dietary/menu modifier note, not a service";
  if (/book online|schedule online|\(\d{3}\)|\d{3}[-.]\d{4}/i.test(t)) return "booking prompt or phone number";
  if (/\b(subscribe|sign up|join our|follow us|get directions)\b/i.test(t)) return "call-to-action, not a service";
  if (/\b(yelp|tripadvisor|google reviews?|testimonials?)\b/i.test(t)) return "review/footer label";
  if (/\(pdf\)|\bmanuals?\b/i.test(t)) return "document, not a service";
  if (/\bwarrant(y|ies)\b|\bfree shipping\b|\bcustomers? say\b|\b\d+-\s*day returns?\b/i.test(t)) return "trust/conversion badge, not a service";
  if (/\btalk to\b/i.test(t)) return "utility link, not a service";
  // Round-4 hard rejects (live REN Water preview leaks): support/help hubs,
  // question & about/story headings, spec-table rows, benefit-outcome lines,
  // and installation-guide/manual titles are not offerings.
  if (/^(support|help)\b/i.test(t)) return "support/help hub label, not a service";
  if (/\b(support|help)\s*(?:&|and)\b/i.test(t) && /\b(center|centre|hub)\b/i.test(t)) return "support/help hub label, not a service";
  if (/^(why|where|when|who|how)\b/i.test(t)) return "question heading, not a service name";
  if (/^our\b[^.]{0,30}\b(experience|commitment|story|journey|mission|history|values|promise)\b/i.test(t))
    return "about/story heading, not a service";
  if (/\btiers?\s+only\b/i.test(t) || (heading && words.length >= 4 && /\bonly$/i.test(t)))
    return "table row/spec phrase, not a service";
  if (/\bstage\b/i.test(t) && /,/.test(t)) return "table row/spec phrase, not a service";
  if (heading && /,/.test(t) && words.length >= 5) return "table row/spec phrase, not a service";
  if (/\b(everywhere|anywhere)\b/i.test(t)) return "benefit outcome line, not a service";
  if (/\binstallation\s+(guide|manual)\b/i.test(t)) return "installation-guide title, not a service";
  // Audience/home-type lists ("Condos and townhouses", "Utility closets…") are not
  // offerings — unless the item also names a service ("Apartment Cleaning").
  if (/\b(condos?|townhouses?|apartments?|utility closets?|limited-space)\b/i.test(t) &&
      !/\b(cleaning|repair|treatment|installation|filtration|systems?|softeners?|service)\b/i.test(t))
    return "home-type/audience label, not a service";
  if (/\b(party|event|fundraiser|new years? eve|christmas|halloween)\b/i.test(t)) return "event name, not an offering";
  if (/^(last|latest|new)\s+(yelp|reviews?|news|blog|post)/i.test(t)) return "news/footer label";
  if (/!/.test(t)) return "exclamatory marketing line";
  if (/\.\s/.test(t)) return "multi-sentence marketing line";
  // Word count ignores "&" and price tokens so priced menu lines like
  // "Color Touch up & blow dry $105+" (5 content words) are not dropped.
  const contentWords = words.filter((w) => w !== "&" && !/^\$?\d/.test(w));
  if (contentWords.length > 6) return "sentence, not a service name";
  if (/[.!?]$/.test(t) && words.length > 3) return "sentence-like heading";
  if (/^about\b/i.test(t) && words.length > 2) return "about-blurb, not a service";
  if (heading) {
    if (/\b(better|best|benefits?|less|fewer)\b/i.test(t)) return "benefit claim, not a service name";
    if (/^(reduces|protects|eliminates|prevents|stops|kills|removes|enjoy|discover|find|get|make|save|turn|keep|bring|say|experience)\b/i.test(t))
      return "verb-led benefit heading, not a service name";
    if (/\b(was|were|is|are|has been|have been)\b/i.test(t) && words.length >= 4)
      return "sentence heading, not a service name";
    if (/\?$/.test(t)) return "question heading, not a service name";
    if (/^(troubleshooting|still stuck|need help)\b/i.test(t)) return "support/help hub label, not a service";
    if (/^(change|replace|check|turn|open|run|insert|remove|install)\b/i.test(t)) return "instruction heading, not a service name";
    if (/\bmaintenance schedule\b/i.test(t)) return "support/guide heading, not a service name";
    if (/\b(after the sale|here after|we'?re here)\b/i.test(t)) return "support slogan heading, not a service name";
    if (t.includes("'+") || /[{}<>\\]/.test(t) || /\b(var|function|return|document)\b/.test(t)) return "code fragment heading, not a service name";
    if (/\binstallation\b/i.test(t)) return "installation-guide title, not a service";
    if (/\b(guide|instructions?)\b/i.test(t)) return "guide/document title, not a service";
    if (/\b(blog|finder|glance|affiliate|news)\b/i.test(t)) return "nav/content label, not a service";
    if (/^(email|phone|address|quick help|returns address|send a message)$/i.test(t)) return "utility/contact label, not a service";
    if (/\b(privacy policy|terms of|return policy|shipping policy)\b/i.test(t)) return "policy/footer label, not a service";
  }
  return null;
}

const PRODUCT_PAGE_RE = /\b(products?|collections?|shop|services?|specialit\w*|offerings?|menu|treatments?)\b/i;

function jsonldProductNames(pages) {
  const out = [];
  const walk = (node, depth) => {
    if (!node || depth > 8 || out.length > 40) return;
    if (Array.isArray(node)) { for (const v of node) walk(v, depth + 1); return; }
    if (typeof node !== "object") return;
    const types = [].concat(node["@type"] || []);
    if (types.some((t) => /^(product|service)$/i.test(String(t))) && typeof node.name === "string") out.push(node.name);
    for (const v of Object.values(node)) walk(v, depth + 1);
  };
  for (const page of pages) for (const item of page.jsonld || []) walk(item, 0);
  return out;
}

/**
 * Service/product names in source-trust order, capped at 8:
 * JSON-LD offers > JSON-LD Product/Service names > embedded JSON >
 * nav product categories (mega-menus often hold the real catalogue) >
 * dash/service-section text lines > product-page items > list items > headings.
 * With preferredOnly, only the high-confidence tiers run (used to backfill
 * grounded LLM kits without re-admitting marketing headings).
 */
export function extractServices(pages, { max = 10, preferredOnly = false } = {}) {
  const found = [];
  const seen = new Set();
  const casingProtected = protectedCasingTokens(pages);
  const brandProtected = brandCasingTokens(pages);
  // Collect beyond the cap so priced specifics in later tiers are not cut
  // before selection. Final selection balances categories against priced
  // specifics: each distinct non-priced category (homepage/nav) survives —
  // represented by its priced variant when one shares a content token
  // (e.g. "Smoothing treatments" → "Lasio keratin treatment $240+") — then
  // remaining slots fill with priced specifics in tier order.
  const collectMax = max * 2;
  const finalizeServices = (list) => {
    const priced = list.filter((s) => /\$\d/.test(s));
    const rest = list.filter((s) => !/\$\d/.test(s));
    const mergeStop = new Set(["and", "the", "of", "with", "a", "s", "hair"]);
    const pricedSets = priced.map(serviceStemSet);
    // A category folds into a priced variant only when that variant covers
    // most of its distinctive tokens (generic umbrella -> specific). Sharing
    // one generic token ("Smoothing treatments" ~ "Lasio keratin treatment")
    // keeps the category itself in the list.
    const keptCats = rest.filter((cat) => {
      const distinctive = [...serviceStemSet(cat)].filter((tok) => !mergeStop.has(tok));
      return !pricedSets.some((ps) => {
        const covered = distinctive.filter((tok) => ps.has(tok)).length;
        return distinctive.length >= 2 && covered >= 2 && covered >= distinctive.length * 0.6;
      });
    });
    const merged = [...keptCats, ...priced];
    const seenOut = new Set();
    return merged.filter((s) => {
      const k = s.toLowerCase();
      if (seenOut.has(k)) return false;
      seenOut.add(k);
      return true;
    }).slice(0, max);
  };
  const push = (raw, heading = false, nav = false) => {
    const t = titleCaseServiceName(normalizeOddCasing(cleanText(raw).replace(/[·•|]+$/, "").replace(/[:.]$/, "").trim(), casingProtected), brandProtected);
    const key = t.toLowerCase();
    if (!t || seen.has(key) || found.length >= collectMax) return;
    if (serviceJunkReason(t, heading)) return;
    // Nav-tier only: hub/source labels and utility links are not offerings.
    if (nav && /^(city|well|county|municipal)\s+water$/i.test(t)) return;
    if (nav && /^(compare|find|learning|resources?|get started|book now)\b/i.test(t)) return;
    if (nav && (t.split(/\s+/).length < 2 || /\b(help|support|returns?|shipping|email|call us|contact|login|sign in|account|cart)\b/i.test(t))) return;
    seen.add(key);
    found.push(t);
  };
  const done = () => found.length >= collectMax;
  // 1. Structured offers (JSON-LD makesOffer / hasOfferCatalog / offers).
  for (const page of pages) {
    for (const item of page.jsonld || []) {
      const offers = item.makesOffer || item.hasOfferCatalog?.itemListElement || item.offers;
      const list = Array.isArray(offers) ? offers : offers ? [offers] : [];
      for (const o of list) {
        if (typeof o === "string") push(o);
        else if (o?.itemOffered?.name) push(o.itemOffered.name);
        else if (o?.itemListElement) for (const e of o.itemListElement) push(e?.name || e?.item?.name || "");
      }
    }
    if (done()) return finalizeServices(found);
  }
  // 2. JSON-LD Product/Service entity names wherever they nest.
  for (const n of jsonldProductNames(pages)) push(n);
  if (done()) return finalizeServices(found);
  // 3. Embedded-JSON curated service keys.
  for (const page of pages) for (const s of page.embedded?.services || []) push(s);
  if (done()) return finalizeServices(found);
  // 4. Nav product categories under the strict heading filters.
  for (const page of pages) for (const n of page.navItems || []) push(n, true, true);
  if (done()) return finalizeServices(found);
  // 5. Dash-prefixed / "Services:"-section text lines.
  for (const page of pages) for (const s of page.serviceLines || []) push(s);
  if (done()) return finalizeServices(found);
  // 6. Items on product/service pages first, then remaining list items.
  for (const page of pages) {
    if (!PRODUCT_PAGE_RE.test(page.url || "")) continue;
    for (const li of page.listItems || []) push(li);
    for (const h of page.headings || []) push(h, true);
    if (done()) return finalizeServices(found);
  }
  if (preferredOnly) return finalizeServices(found);
  for (const page of pages) for (const li of page.listItems || []) push(li);
  if (done()) return finalizeServices(found);
  // 7. Headings, strictest pass.
  for (const page of pages) for (const h of page.headings || []) push(h, true);
  return finalizeServices(found);
}

/** High-confidence services only (structured/nav/dash tiers) for kit backfill. */
export function preferredServices(pages) {
  return extractServices(pages, { preferredOnly: true });
}

const serviceStemSet = (s) =>
  new Set(
    normalizeForGround(s)
      .split(" ")
      .filter(Boolean)
      .flatMap((w) => (w === "haircut" || w === "haircuts" ? ["hair", "cut"] : [w.length > 3 && w.endsWith("s") ? w.slice(0, -1) : w]))
  );

/**
 * Resolve overlapping services consistently: specific variants win over a
 * generic umbrella. When gendered/priced specifics exist ("Women's haircut
 * & style $65+", "Men's haircut & style $30+"), the generic parent ("Hair
 * cuts and styles", whose stem set is a subset of a specific's) is dropped.
 * Price variants still fold into a surviving generic parent when no specific
 * variant covers them, and distinct priced services ("PARTIAL Highlights
 * $150+") are kept.
 */
export function dedupeOverlappingServices(list) {
  const items = list || [];
  const sets = items.map(serviceStemSet);
  const isSpecific = items.map((s) => /\b(women|men|ladies|gentlemen|gents)\b/i.test(normalizeForGround(s)) || /\$\d/.test(String(s)));
  const subsetOf = (a, b) => a.size >= 2 && a.size < b.size && [...a].every((tok) => b.has(tok));
  // 1. Drop generic umbrellas covered by a specific variant (or a materially
  //    more detailed variant, e.g. "Hair extensions (consult required)").
  const afterUmbrella = items.filter((s, i) => !sets.some((other, j) => j !== i && subsetOf(sets[i], other) && (isSpecific[j] || other.size >= sets[i].size + 2)));
  // 2. Drop price variants still covered by a surviving generic parent.
  const survivingSets = afterUmbrella.filter((s) => !/\$\d/.test(String(s))).map(serviceStemSet);
  return afterUmbrella.filter((s, i) => {
    if (!/\$\d/.test(String(s))) return true;
    const set = serviceStemSet(s);
    if (afterUmbrella.includes(s) && items.some((o, j) => /\b(women|men|ladies|gentlemen|gents)\b/i.test(normalizeForGround(o)) && subsetOf(serviceStemSet(o), set))) return true;
    return !survivingSets.some((gs) => gs.size >= 2 && [...gs].every((tok) => set.has(tok)));
  });
}

const QUESTION_START_RE = /^(what|where|when|who|whom|why|how|do|does|did|are|is|can|could|will|would|should|have|has|may)\b/i;
const NONQUESTION_CTA_RE = /^(feel like|still|ready|not sure|unsure|looking|feeling|come|visit|stop by|call|text|book|get|learn|see you|want to|need to)\b/i;
/** Interrogative-start or noun-phrase questions pass; CTA/imperative lines don't. */
export function isQuestionLike(q) {
  const t = String(q || "").trim();
  if (QUESTION_START_RE.test(t)) return true;
  return !NONQUESTION_CTA_RE.test(t);
}

export function extractFaqs(pages) {
  const faqs = [];
  const seen = new Set();
  const push = (q, a, sourceUrl) => {
    const question = cleanText(q).replace(/\?+$/, "") + "?";
    const answer = cleanText(a);
    const key = question.toLowerCase();
    // Only real questions become FAQs — CTA lines ending in "?" ("Feel like
    // chatting?", "Still stuck?") are not questions a visitor asked.
    // Noun-phrase questions ("Low water pressure?") are kept.
    if (!isQuestionLike(question)) return;
    if (question.length < 8 || answer.length < 10 || seen.has(key)) return;
    seen.add(key);
    faqs.push({ q: question, a: answer.slice(0, 600), sourceUrl });
  };
  for (const page of pages) {
    for (const item of page.jsonld || []) {
      if (item["@type"] !== "FAQPage") continue;
      for (const e of item.mainEntity || []) push(e?.name || "", e?.acceptedAnswer?.text || "", page.url);
    }
    for (const d of page.detailFaqs || []) push(d.q, d.a, page.url);
    // Heuristic Q->A over lines: a line ending in "?" followed by a longer line.
    const lines = page.text.split("\n").filter((l) => l.trim().length >= 8);
    for (let i = 0; i + 1 < lines.length; i++) {
      const line = lines[i].trim();
      const next = lines[i + 1].trim();
      if (line.endsWith("?") && next.length >= 30 && next.length <= 400 && !next.endsWith("?")) push(line, next, page.url);
    }
    if (faqs.length >= 15) break;
  }
  return faqs.slice(0, 15);
}

const TONE_SIGNALS = [
  ["warm, local, family-run", /\b(family[- ]owned|family[- ]run|since \d{4}|mom[- ]and[- ]pop|locally owned)\b/i],
  ["professional", /\b(licensed|certified|accredited|award[- ]winning|established|professional)\b/i],
  ["premium", /\b(luxury|bespoke|premium|exclusive|concierge)\b/i],
  ["playful", /\b(fun|laughter|awesome|y'all|giddyup|hop on in)\b/i],
  ["straightforward", /\b(no pressure|no[- ]hassle|honest|transparent|upfront pricing)\b/i],
];

export function extractFacts(pages, rootUrl) {
  const allText = pages.map((p) => `${p.text}\n${p.dataText || ""}`).join("\n");
  const first = pages[0] || {};
  let name = null;
  const typeLooksBusiness = (t) =>
    /Business|Organization|Store|Restaurant|AutoRepair|FoodEstablishment|Service|Shop|Dealer|Clinic|Salon|Company/i.test(String(t || ""));
  for (const page of pages) {
    for (const item of page.jsonld || []) {
      if (item.name && typeLooksBusiness(item["@type"])) {
        name = cleanText(item.name);
        break;
      }
    }
    if (name) break;
  }
  if (!name) {
    // Any JSON-LD entity with a name plus address/telephone is a business entity (e.g. @type "Plumber").
    for (const page of pages) {
      for (const item of page.jsonld || []) {
        if (item.name && (item.address || item.telephone) && cleanText(item.name).length >= 2) {
          name = cleanText(item.name);
          break;
        }
      }
      if (name) break;
    }
  }
  if (!name) name = first.ogSiteName || null;
  if (!name && first.ogTitle && !/^(home|welcome)\b/i.test(first.ogTitle)) name = first.ogTitle;
  if (!name && first.title) {
    const candidate = first.title.split(/\s*[|–—-]\s*/)[0].trim();
    if (candidate && !/^(home|welcome|welcome to)\b/i.test(candidate)) name = candidate;
  }
  if (!name) {
    // Footer copyright line carries the legal/trade name ("Copyright Small
    // Town Roots 2021", "Copyright © 2021 Small Town Roots").
    for (const page of pages) {
      const m = (page.text || "").match(/Copyright\s+(?:©\s*)?(\d{4}\s+)?([A-Z][\p{L}'&.\-]+(?:\s+[A-Z][\p{L}'&.\-]+){1,4})/u);
      if (m) {
        const cand = m[2].replace(/\s+(All Rights Reserved).*$/i, "").trim();
        const words = cand.split(/\s+/);
        if (words.length >= 2 && words.length <= 5 && !/^(all|the|this|website|site)\b/i.test(cand) && !/\b(reserved|rights)\b/i.test(cand)) {
          name = cand;
          break;
        }
      }
    }
  }
  if (!name) {
    // Grounded name patterns in body copy: "La Piazza Café is a family owned…",
    // "Welcome to the Small Town!". Strict shape checks keep these honest.
    const head = pages.map((p) => p.text.slice(0, 6000)).join("\n");
    const badStart = /^(the|we|our|call|visit|come|this|that|it|here|there)\b/i;
    const patterns = [
      /\b([\p{Lu}][\p{L}'&.\- ]{2,44}?)\s+(?:is|was)\s+(?:a|an|the|family|locally)\b/gu,
      /Welcome to (?:the |our )?([\p{Lu}][\p{L}'&.\- ]{2,40}?)[!.]/giu,
    ];
    outer: for (const re of patterns) {
      let n = 0;
      for (const m of head.matchAll(re)) {
        if (++n > 12) break;
        const cand = m[1]?.trim().replace(/\s+/g, " ");
        const words = cand ? cand.split(/\s+/) : [];
        if (words.length >= 2 && words.length <= 5 && !badStart.test(cand)) {
          name = cand;
          break outer;
        }
      }
    }
  }
  if (!name) {
    // Embedded-JSON tier: a business name carried in the page's own data payload.
    for (const page of pages) {
      for (const cand of page.embedded?.names || []) {
        const c = cleanText(cand);
        if (c.length >= 2 && c.split(/\s+/).length <= 6 && !/^(home|welcome)\b/i.test(c)) {
          name = c;
          break;
        }
      }
      if (name) break;
    }
  }
  // No hostname fallback: a name reconstructed from the domain (e.g. expanding
  // "smalltownrootsorganicsalon") is a guess, and guesses corrupt greetings and
  // prompts. Unknown name stays unknown.
  const phones = [...new Set(pages.flatMap(extractPhones))];
  const emails = [...new Set(pages.flatMap(extractEmails))];
  const location = extractLocation(pages);
  const hours = extractHours(pages);
  const tagline =
    first.metaDescription ||
    (first.headings?.find((h) => h.length >= 25 && !/^(store details|home|welcome)\b/i.test(h)) || null);
  const taglineFirstSentence = (tagline || "").split(/(?<=[.!])\s+/)[0] || null;
  const normSvc = (s) => cleanText(s).toLowerCase().replace(/[^a-z0-9à-ÿ ]/g, " ").replace(/\s+/g, " ").trim();
  const tagNorms = [normSvc(tagline || ""), normSvc(taglineFirstSentence || "")].filter(Boolean);
  // A "service" that is just the tagline is not a service.
  const services = dedupeOverlappingServices(extractServices(pages).filter((s) => !tagNorms.includes(normSvc(s))));
  const tone = TONE_SIGNALS.filter(([, re]) => re.test(allText)).slice(0, 3).map(([label]) => label);
  const contactPage = pages.find((p) => /contact/i.test(p.url))?.url || null;
  const firstSentence = (tagline || "").split(/(?<=[.!])\s+/)[0] || null;
  return {
    name: name || null,
    tagline: tagline || null,
    whatTheySell: firstSentence,
    services,
    hours,
    location,
    phones,
    emails,
    contactPage,
    tone,
    extractedFaqs: extractFaqs(pages),
  };
}

// ---------- candidate page discovery ----------

const PAGE_SCORE_WORDS = [
  ["about", 5], ["service", 5], ["contact", 5], ["faq", 5], ["offering", 5], ["specialit", 5],
  ["hour", 4], ["location", 4], ["menu", 3], ["book", 3], ["appointment", 3], ["treatment", 3],
  ["team", 2], ["price", 2], ["areas", 2], ["review", 1],
];
const SKIP_EXT = /\.(pdf|jpg|jpeg|png|gif|svg|webp|zip|mp4|mp3|xml|json|css|js|ico|woff2?|txt)(\?|#|$)/i;

export function pickCandidatePages(homepage, rootUrl, max = CAPS.maxPages - 1) {
  const scored = new Map();
  const scoreUrl = (u) => {
    const path = u.pathname.toLowerCase();
    let s = 0;
    for (const [w, pts] of PAGE_SCORE_WORDS) if (path.includes(w)) s += pts;
    return s;
  };
  for (const href of homepage.links || []) {
    let u;
    try {
      u = new URL(href, homepage.url);
    } catch {
      continue;
    }
    const sameHost = u.hostname.toLowerCase().replace(/^www\./, "") === rootUrl.hostname.toLowerCase().replace(/^www\./, "");
    if (!sameHost || SKIP_EXT.test(u.pathname) || u.search) continue;
    u.hash = "";
    const norm = u.toString();
    if (norm === homepage.url) continue;
    const s = scoreUrl(u);
    if (s <= 0) continue;
    if (!scored.has(norm) || scored.get(norm) < s) scored.set(norm, s);
  }
  return [...scored.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, max)
    .map(([u]) => u);
}

// ---------- crawl orchestration ----------

/**
 * Crawl robots.txt + homepage + best same-domain pages.
 * Returns { rootUrl, finalUrl, pages: [extractedPage...], crawlReport, corpusText }.
 * Individual page failures are recorded, never fatal (except homepage).
 */
export async function crawlSite(startUrl, opts = {}) {
  const { fetchImpl = fetch, lookupFn = lookup, maxPages = CAPS.maxPages, now = Date.now } = opts;
  const started = now();
  const rootUrl = validateBusinessUrl(startUrl.toString());
  await assertHostPublic(rootUrl.hostname, lookupFn);

  let robots = { isAllowed: () => true, crawlDelayMs: 0 };
  let robotsMs = 0;
  const rbStart = now();
  try {
    const rb = await fetchText(new URL("/robots.txt", rootUrl), { fetchImpl, lookupFn, timeoutMs: 6000, maxBytes: 100_000 });
    robotsMs = now() - rbStart;
    if (rb.status >= 200 && rb.status < 300) robots = parseRobots(rb.text);
  } catch {
    robotsMs = now() - rbStart;
  }

  const homeRes = await fetchText(rootUrl, { fetchImpl, lookupFn, contentTypeOk: htmlContentOk });
  if (homeRes.status < 200 || homeRes.status >= 300 || !homeRes.text)
    throw new DeployError(502, `That website responded with status ${homeRes.status || "error"}; we could not read it.`, "homepage_status");
  const homepage = extractPage(homeRes.text, homeRes.url.toString());
  const pages = [homepage];
  const report = [
    { url: homeRes.url.toString(), status: homeRes.status, bytes: homeRes.bytes, truncated: homeRes.truncated },
  ];

  const candidates = pickCandidatePages(homepage, rootUrl, maxPages - 1).filter((u) => {
    try {
      return robots.isAllowed(new URL(u).pathname);
    } catch {
      return false;
    }
  });

  const deadline = started + CAPS.crawlDeadlineMs;
  let idx = 0;
  const workers = Array.from({ length: Math.min(3, candidates.length) }, async () => {
    while (idx < candidates.length) {
      if (Date.now() > deadline) return;
      const url = candidates[idx++];
      if (robots.crawlDelayMs) await sleep(Math.min(robots.crawlDelayMs + idx * 150, 3000));
      try {
        const res = await fetchText(new URL(url), { fetchImpl, lookupFn, contentTypeOk: htmlContentOk });
        report.push({ url: res.url.toString(), status: res.status, bytes: res.bytes, truncated: res.truncated, skipped: res.skipped || null });
        if (res.status >= 200 && res.status < 300 && res.text) pages.push(extractPage(res.text, res.url.toString()));
      } catch (e) {
        report.push({ url, status: 0, bytes: 0, error: String(e?.code || e?.message || "fetch failed").slice(0, 80) });
      }
    }
  });
  await Promise.all(workers);

  return {
    rootUrl,
    finalUrl: homeRes.url,
    pages,
    crawlReport: report,
    robotsRespected: true,
    timings: { robotsMs, crawlMs: now() - started },
    corpusText: pages
      .map((p) => `${p.title}\n${p.metaDescription}\n${p.ogSiteName} ${p.ogTitle}\n${(p.headings || []).join("\n")}\n${p.dataText || ""}\n${p.text}`)
      .join("\n\n"),
  };
}

// ---------- kit construction (deterministic fallback) ----------

const factLine = (profile) => {
  const bits = [];
  if (profile.name) bits.push(`Business name: ${profile.name}`);
  if (profile.whatTheySell) bits.push(`What they sell / do: ${profile.whatTheySell}`);
  if (profile.services?.length) bits.push(`Services (from their site): ${profile.services.join("; ")}`);
  if (profile.hours?.length) bits.push(`Hours (from their site): ${profile.hours.join(" | ")}`);
  const loc = profile.location || {};
  if (loc.city || loc.region) bits.push(`Location: ${[loc.city, loc.region].filter(Boolean).join(", ")}`);
  if (profile.contact?.phone) bits.push(`Phone: ${profile.contact.phone}`);
  if (profile.contact?.email) bits.push(`Email: ${profile.contact.email}`);
  if (profile.contact?.contactPage) bits.push(`Contact page: ${profile.contact.contactPage}`);
  return bits.join("\n");
};

const MANDATORY_VOICE_RULES = (profile, bookingLine) => `
Call-handling rules (always follow):
- Take a message: if the caller wants the team, is unsure, or anything is outside what you know, collect their name, a callback number, and a one-line reason. Say the team will follow up. Never hang up without offering this.
- Booking requests: ${bookingLine || NEUTRAL_BOOKING_LINE} Collect their name, what they want to book, and their preferred day/time, and confirm you will pass the request to the team. Never promise a confirmed booking or a specific price.
- Escalate to a human: angry callers, complaints, anything urgent, or anyone asking for a person. Apologize briefly, take name + callback number + what it is about, and say a person will call back promptly.
- Unknowns: if a fact is not in your brief, say you don't know and offer to take a message. Never guess prices, hours, policies, or availability.
- Off-topic: politely steer back to ${profile.name || "the business"}. Do not discuss other businesses, general trivia, or anything unrelated.
${profile.contact?.phone ? `- If asked how to reach the team directly, give: ${profile.contact.phone}.` : ""}`.trim();

const MANDATORY_CHAT_RULES = (profile, bookingLine) => `
Grounding rules (always follow):
- Answer only from the facts and FAQs in this brief. If the answer is not there, say you don't have that information and offer to take a message${profile.contact?.phone ? ` or call ${profile.contact.phone}` : ""}.
- Never invent prices, hours, policies, availability, or reviews.
- Booking requests: ${bookingLine || NEUTRAL_BOOKING_LINE} Offer to take a message with name, what they need, and a callback number; do not claim anything is booked.
- Off-topic questions: politely decline and steer back to ${profile.name || "the business"}.`.trim();

export function templatePrompts(profile, booking = null) {
  const toneLine = profile.tone?.length ? `Tone: ${profile.tone.join(", ")}. Sound like a helpful person from the team, not a brochure.` : "Tone: warm, plain-spoken, helpful.";
  const { promptLine } = bookingText(booking, profile);
  const voice = `You are the AI voice agent answering calls for ${profile.name || "this business"}.
${profile.whatTheySell ? `About the business: ${profile.whatTheySell}` : ""}
${factLine(profile)}
${toneLine}
Greeting: "Thanks for calling ${profile.name || "us"} — how can I help?"
${MANDATORY_VOICE_RULES(profile, promptLine)}`;
  const chat = `You are the website chat assistant for ${profile.name || "this business"}.
${factLine(profile)}
${toneLine}
${MANDATORY_CHAT_RULES(profile, promptLine)}`;
  return { voice, chat };
}

export function fallbackFaqs(facts, pages) {
  const faqs = [...(facts.extractedFaqs || [])];
  const pageFor = (needle) => pages.find((p) => needle.test(p.text))?.url || pages[0]?.url || "";
  const normA = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9à-ÿ ]/g, " ").replace(/\s+/g, " ").trim();
  const push = (q, a, sourceUrl) => {
    if (!a || faqs.some((f) => f.q.toLowerCase() === q.toLowerCase())) return;
    // No duplicate answers, and no answers that merely repeat the tagline.
    if (faqs.some((f) => normA(f.a) === normA(a))) return;
    if (facts.tagline && normA(a) === normA(facts.tagline)) return;
    faqs.push({ q, a, sourceUrl });
  };
  if (facts.hours?.length)
    push("What are your hours?", `Our hours are: ${formatHours(facts.hours)}.`, pageFor(/hour|open/i));
  if (facts.location.city || facts.location.region)
    push("Where are you located?", `We are in ${[facts.location.city, facts.location.region].filter(Boolean).join(", ")}.`, pageFor(new RegExp(`${facts.location.city || "zzz"}`, "i")));
  if (facts.phones?.length || facts.emails?.length)
    push("How can I reach you?", `You can reach us${facts.phones?.length ? ` at ${facts.phones[0]}` : ""}${facts.emails?.length ? `${facts.phones?.length ? " or " : " "}by email at ${facts.emails[0]}` : ""}.`, pages[0]?.url || "");
  if (facts.services?.length)
    push("What services do you offer?", `Our services include: ${facts.services.join("; ")}.`, pageFor(/service/i));
  // Only use the what-they-sell sentence as an FAQ when it is substantive prose,
  // not a short tagline fragment ("Where hairstyling comes to life").
  if (facts.whatTheySell && facts.whatTheySell.length >= 60)
    push("What does your business do?", facts.whatTheySell, pages[0]?.url || "");
  // Owners named near an "owner" mention ("About the owners. Chris and
  // Rebecca are Palm Coast locals. …") — substantive and grounded.
  for (const page of pages) {
    const flat = String(page.text || "").replace(/\s+/g, " ");
    const ownerIdx = flat.search(/\bowners?\b/i);
    if (ownerIdx < 0) continue;
    const m = flat.slice(ownerIdx, ownerIdx + 500).match(/([A-Z][a-z]+(?:\s+[A-Z][a-z]+)?\s+and\s+[A-Z][a-z]+(?:\s+[A-Z][a-z]+)?)\s+(?:are|is)\b/);
    if (m) {
      push("Who owns the business?", `The owners are ${m[1]}.`, page.url);
      break;
    }
  }
  // Booking channel stated on the site ("Book online through vagaro …") or
  // carried by a booking-platform link (vagaro.com/<slug>).
  {
    let done = false;
    for (const page of pages) {
      const line = String(page.text || "").split("\n").find((l) => /\bbook[^.\n]*\bthrough\s+[A-Za-z]/i.test(l));
      if (line) {
        push("How can I book an appointment?", line.charAt(0).toUpperCase() + line.slice(1), page.url);
        done = true;
        break;
      }
    }
    if (!done) {
      for (const page of pages) {
        const href = (page.links || []).find((h) => /(vagaro|square\.site|booking\.|schedule\.)/i.test(h));
        if (href) {
          const host = String(href).replace(/^https?:\/\//i, "").split(/[/:?]/)[0].replace(/^www\./i, "");
          const provider = host.split(".")[0].replace(/\b\w/g, (c) => c.toUpperCase());
          push("How can I book an appointment?", `Book online through ${provider}.`, page.url);
          break;
        }
      }
    }
  }
  return faqs.slice(0, 15);
}

export function fallbackDemoQuestions(facts) {
  const qs = [];
  const push = (q, ok) => { if (ok && qs.length < 3) qs.push(q); };
  push("What are your hours?", facts.hours?.length);
  push(`What services do you offer?`, facts.services?.length);
  push("Where are you located?", facts.location.city || facts.location.region);
  push("How can I contact you?", facts.phones?.length || facts.emails?.length);
  push("Can I book an appointment?", facts.contactPage || facts.phones?.length);
  push("What do you sell?", facts.whatTheySell);
  return qs.slice(0, 3);
}

/** Build a complete kit from deterministic facts alone (no LLM). */
export function buildFallbackKit({ facts, crawl, timings = {}, llmUsed = false, model = null }) {
  const profile = {
    name: facts.name,
    tagline: facts.tagline,
    whatTheySell: facts.whatTheySell,
    services: facts.services || [],
    hours: facts.hours || [],
    location: facts.location,
    contact: {
      phone: facts.phones?.[0] || null,
      email: facts.emails?.[0] || null,
      contactPage: facts.contactPage,
    },
    tone: facts.tone || [],
  };
  const booking = detectBookingMethod(crawl.pages || []);
  const prompts = templatePrompts(profile, booking);
  const kit = {
    version: ENGINE_VERSION,
    createdAt: new Date().toISOString(),
    source: {
      url: crawl.rootUrl.toString(),
      finalUrl: crawl.finalUrl.toString(),
      pagesCrawled: crawl.crawlReport,
      robotsRespected: true,
    },
    profile,
    voiceAgent: {
      systemPrompt: prompts.voice,
      greeting: `Thanks for calling ${profile.name || "us"} — how can I help?`,
      callHandlingRules: {
        takeMessage: "Collect name, callback number, and a one-line reason; tell the caller the team will follow up.",
        bookingRequest: bookingText(booking, profile).rule,
        escalateToHuman: "For complaints, urgency, or requests for a person: apologize briefly, take name + callback number + topic, promise a prompt callback.",
        offTopic: "Politely steer back to the business; do not discuss unrelated topics.",
      },
    },
    chatWidget: { systemPrompt: prompts.chat, scope: "Answers questions about this business from its own website facts only." },
    faqs: fallbackFaqs(facts, crawl.pages),
    demoQuestions: fallbackDemoQuestions(facts),
    unknowns: [],
    warnings: bookingWarnings(booking),
    grounding: { llmUsed, model, dropped: [] },
    timings,
  };
  kit.unknowns = computeUnknowns(kit);
  return kit;
}

/**
 * Can we build a trustworthy kit from these facts? A JS-shell page (title only,
 * no body facts even after the embedded-JSON tier) is unreadable: the caller
 * should say so clearly instead of storing an empty kit.
 */
export function assessReadability(facts, faqCount = 0) {
  const checks = [
    ["what the business sells", Boolean(facts.whatTheySell)],
    ["services", Boolean(facts.services?.length)],
    ["hours", Boolean(facts.hours?.length)],
    ["location (city/region)", Boolean(facts.location?.city || facts.location?.region)],
    ["phone", Boolean(facts.phones?.length)],
    ["email", Boolean(facts.emails?.length)],
  ];
  const strong = checks.filter(([, ok]) => ok).map(([label]) => label);
  const missing = checks.filter(([, ok]) => !ok).map(([label]) => label);
  return { readable: strong.length >= 2 || faqCount >= 3, strong, missing };
}

/** Versioned cache key for URL→kit lookups (engine upgrades never serve stale kits). */
export function cacheKeyFor(urlString) {
  return `url/${sha256(String(urlString))}/v${ENGINE_VERSION}`;
}

/** Readability of a stored kit's profile (mirrors assessReadability for an existing kit). */
export function kitIsReadable(kit) {
  const p = kit?.profile || {};
  const strong = [
    Boolean(p.whatTheySell),
    Boolean(p.services?.length),
    Boolean(p.hours?.length),
    Boolean(p.location?.city || p.location?.region),
    Boolean(p.contact?.phone),
    Boolean(p.contact?.email),
  ].filter(Boolean).length;
  return strong >= 2 || (kit?.faqs?.length || 0) >= 3;
}

/** A cached kit may only be served if it is current-version AND readable. */
export function cachedKitUsable(kit) {
  return Boolean(kit && kit.id && kit.version === ENGINE_VERSION && kitIsReadable(kit));
}

export function computeUnknowns(kit) {
  const p = kit.profile || {};
  const out = [];
  if (!p.name) out.push("profile.name");
  if (!p.whatTheySell) out.push("profile.whatTheySell");
  if (!p.services?.length) out.push("profile.services");
  if (!p.hours?.length) out.push("profile.hours");
  if (!p.location?.city && !p.location?.region) out.push("profile.location");
  if (!p.contact?.phone) out.push("profile.contact.phone");
  if (!p.contact?.email) out.push("profile.contact.email");
  return out;
}

// ---------- grounding guard (applied to LLM output) ----------

const digitsOnly = (s) => String(s || "").replace(/\D/g, "");
const phoneInCorpus = (phone, corpusDigits) => {
  const d = digitsOnly(phone);
  const ten = d.length === 11 && d.startsWith("1") ? d.slice(1) : d;
  return ten.length === 10 && corpusDigits.includes(ten);
};
const emailInCorpus = (email, corpusLower) => !!email && corpusLower.includes(String(email).toLowerCase());

const normalizeForGround = (s) =>
  String(s || "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9à-ÿ ]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

const POLICY_RE =
  /\b(?:don'?t|do not|doesn'?t|does not|never|not)\s+(?:\w+\s+){0,2}?(?:schedule|book|accept|take|offer|provide|deliver|service|visit|come|arrange|confirm|do|make)\b|\bnot\s+(?:accepting|booking|scheduling|offering)\b|\bno\s+(?:appointments?|bookings?|walk-?ins?|refunds?|cancellations?)\b|\b(?:appointments?|bookings?)\s+(?:are\s+)?(?:not|never)\b|\bwalk-?ins?\s+only\b|\bby appointment only\b/i;

const PLACEHOLDER_RE = /\[[^\]\n]{1,40}\]|\{[^}\n]{1,40}\}|<[^>\n]{1,30}>/g;

/** Strip [Name] / {name} / <agent>-style placeholders LLMs leave in generated text. */
export function stripPlaceholders(text) {
  if (typeof text !== "string") return text;
  return text
    .replace(PLACEHOLDER_RE, " ")
    .replace(/\s{2,}/g, " ")
    .replace(/\s+([.,!?])/g, "$1")
    .trim();
}

const PLACEHOLDER_SKIP_KEYS = new Set(["url", "finalUrl", "sourceUrl", "id", "createdAt", "model", "href"]);

/** Strip placeholders from a kit's generated-text fields. Records changes if `dropped` given. */
function stripPlaceholdersFromKit(kit, dropped = null) {
  const walk = (obj, path) => {
    if (!obj || typeof obj !== "object") return;
    for (const [k, v] of Object.entries(obj)) {
      if (PLACEHOLDER_SKIP_KEYS.has(k)) continue;
      if (typeof v === "string") {
        const cleaned = stripPlaceholders(v);
        if (cleaned !== v) {
          if (dropped) dropped.push(`placeholder stripped from ${path ? path + "." : ""}${k}`);
          obj[k] = cleaned;
        }
      } else if (Array.isArray(v)) {
        v.forEach((item, i) => {
          if (typeof item === "string") {
            const cleaned = stripPlaceholders(item);
            if (cleaned !== item) {
              if (dropped) dropped.push(`placeholder stripped from ${path ? path + "." : ""}${k}[${i}]`);
              v[i] = cleaned;
            }
          } else walk(item, `${path ? path + "." : ""}${k}[${i}]`);
        });
      } else walk(v, `${path ? path + "." : ""}${k}`);
    }
  };
  walk(kit, "");
}

const CASING_ACRONYMS = new Set(["FL", "GA", "AL", "US", "USA", "LLC", "FAQ", "PDF", "DIY", "TV", "GPS", "CEO", "AM", "PM"]);

/**
 * Tokens whose exact casing is protected: anything in the site's
 * title/logo/OG-name fields, plus any token occurring 2+ times in that exact
 * casing anywhere in the crawl (brand names like "REN" appear repeatedly).
 */
/** Tokens whose casing is protected by appearing in site title/OG/name fields. */
export function brandCasingTokens(pages, extra = []) {
  const set = new Set();
  for (const p of pages || []) {
    for (const s of [p.title, p.ogSiteName, p.ogTitle]) {
      for (const w of String(s || "").match(/[A-Za-z][A-Za-z']*/g) || []) set.add(w);
    }
  }
  for (const s of extra) for (const w of String(s || "").match(/[A-Za-z][A-Za-z']*/g) || []) set.add(w);
  return set;
}

export function protectedCasingTokens(pages, corpusText = "") {
  const set = brandCasingTokens(pages);
  const src = corpusText || (pages || []).map((p) => `${p.text || ""}\n${p.dataText || ""}`).join("\n");
  const counts = new Map();
  for (const w of src.match(/[A-Za-z][A-Za-z']*/g) || []) counts.set(w, (counts.get(w) || 0) + 1);
  for (const [w, n] of counts) if (n >= 2) set.add(w);
  return set;
}

/**
 * Fix ONLY obviously broken casing in generated text, and only case — never
 * letters: (a) lowercase-then-single-capital tokens ("meN's" → "men's"),
 * (b) runs of 3+ consecutive ALL-CAPS words. Tokens protected by
 * `protected` (site title/logo/brand, frequent exact casing) are never
 * touched, so "REN Water" stays "REN Water". Titlecase, acronyms, state
 * codes, and camelCase field-path-like tokens are preserved.
 */
export function normalizeOddCasing(text, protectedTokens = new Set()) {
  if (typeof text !== "string") return text;
  const tokens = [...text.matchAll(/[A-Za-z][A-Za-z']*/g)].map((m) => ({ w: m[0], offset: m.index, end: m.index + m[0].length }));
  const isCapsWord = (w) => {
    const letters = w.replace(/[^A-Za-z]/g, "");
    return letters.length >= 2 && letters === letters.toUpperCase() && !CASING_ACRONYMS.has(w.toUpperCase()) && !protectedTokens.has(w);
  };
  // Mark members of ALL-CAPS runs (3+ consecutive caps tokens separated only
  // by spaces/tabs/slashes/dashes/&).
  const inCapsRun = new Set();
  let run = [];
  const flush = () => { if (run.length >= 3) for (const t of run) inCapsRun.add(t.offset); run = []; };
  for (const t of tokens) {
    const gap = run.length ? text.slice(run[run.length - 1].end, t.offset) : "";
    if (isCapsWord(t.w) && (!run.length || /^[\s\/&-]+$/.test(gap))) run.push(t);
    else { flush(); if (isCapsWord(t.w)) run.push(t); }
  }
  flush();
  const isBrokenMixed = (w) => {
    if (protectedTokens.has(w)) return false;
    const letters = w.replace(/[^A-Za-z]/g, "");
    const uppers = letters.split("").filter((c) => c >= "A" && c <= "Z").length;
    return uppers === 1 && /^[a-z]{2,}[A-Z](?:[a-z]+(?:'[a-z]+)?|'[a-z]+)?$/.test(w);
  };
  let out = "";
  let last = 0;
  for (const t of tokens) {
    out += text.slice(last, t.offset);
    let w = t.w;
    if (!protectedTokens.has(w) && (inCapsRun.has(t.offset) || isBrokenMixed(w))) {
      let sentenceStart = true;
      for (let i = t.offset - 1; i >= 0; i--) {
        const c = text[i];
        if (c === " " || c === "\t" || c === '"' || c === "'" || c === "(") continue;
        sentenceStart = c === "." || c === "!" || c === "?" || c === "\n";
        break;
      }
      const lower = w.toLowerCase();
      w = sentenceStart ? lower.charAt(0).toUpperCase() + lower.slice(1) : lower;
    }
    out += w;
    last = t.end;
  }
  return out + text.slice(last);
}

/** Replace case-insensitive mentions of the business name with the site's
 * exact casing everywhere in the kit (URLs/ids and grounding logs exempt). */
function recaseNameInKit(kit, name) {
  if (!name) return;
  const esc = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+");
  const re = new RegExp(`\\b${esc}\\b`, "gi");
  const walk = (obj, path) => {
    if (!obj || typeof obj !== "object" || path.startsWith("grounding")) return;
    for (const [k, v] of Object.entries(obj)) {
      if (PLACEHOLDER_SKIP_KEYS.has(k)) continue;
      if (typeof v === "string") obj[k] = v.replace(re, name);
      else if (Array.isArray(v)) v.forEach((item, i) => { if (typeof item === "string") v[i] = item.replace(re, name); else walk(item, `${path}.${k}[${i}]`); });
      else walk(v, path ? `${path}.${k}` : k);
    }
  };
  walk(kit, "");
}

/**
 * Title-case ALL-CAPS tokens in a service name ("PARTIAL Highlights" →
 * "Partial Highlights", "FULL HIGHLIGHTS" → "Full Highlights"), except
 * protected brand tokens (site title/OG/name casing, e.g. "REN"). Case only —
 * letters are never substituted ("BALAYAGE/FOILYAGE" → "Balayage/Foilyage").
 */
const SERVICE_MINOR_WORDS = new Set(["and", "or", "of", "the", "with", "a", "an", "style", "styles"]);

export function titleCaseServiceName(name, protectedTokens = new Set()) {
  let first = true;
  return String(name || "").replace(/[A-Za-z][A-Za-z']*/g, (w) => {
    const isFirst = first;
    first = false;
    const lower = w.toLowerCase();
    // Minor words stay lowercase mid-name ("Shampoo and Blowout").
    if (!isFirst && !protectedTokens.has(w) && SERVICE_MINOR_WORDS.has(lower)) return lower;
    if (protectedTokens.has(w)) return w;
    const letters = w.replace(/[^A-Za-z]/g, "");
    if (letters.length >= 3 && letters === letters.toUpperCase() && !CASING_ACRONYMS.has(w.toUpperCase()))
      return w.charAt(0).toUpperCase() + w.slice(1).toLowerCase();
    return w;
  });
}

const KNOWN_PROPER_NOUNS = {
  vagaro: "Vagaro", booksy: "Booksy", fresha: "Fresha", calendly: "Calendly", acuity: "Acuity",
  yelp: "Yelp", tripadvisor: "TripAdvisor", google: "Google", facebook: "Facebook",
  instagram: "Instagram", twitter: "Twitter", linkedin: "LinkedIn", youtube: "YouTube",
};
// Common dictionary words whose capitalized forms in headings/titles must
// never be imposed on generated prose (round-9 fix: "water filters" must not
// become "Water Filters", "specific price" must not become "specific Price").
const PROPER_STOP_WORDS = new Set(
  ("the and for with from this that have will your our you are was were been has had not but all any can her his its one two get " +
    "home about contact menu book booking bookings appointment appointments schedule schedules reservation reservations call email phone open hours closed " +
    "hair nails salon spa color colour cut cuts style styles treatment treatments service services " +
    "water house whole filter filters filtration salt based softener softeners system systems carbon stage media leak housing clean lubricate year years old since " +
    "italian restaurant dinner specific price name well replace replacement replacements maintenance product products order orders table room party event " +
    "quality professional local family owned business businesses company team customer customers food lunch breakfast brunch patio bar grill cafe kitchen fresh daily " +
    "full natural skin body face day days new more most best better good great free online shop store make take give help work works time today first second " +
    "small big large premier leading top quality care care visit visits walk ins in on at by to of a an is it be or as if so no do us we they them then than too very just only also now here there where when what who how why")
    .split(/\s+/)
);

/**
 * Render proper nouns/providers in their capitalized site casing everywhere
 * in generated text ("vagaro" → "Vagaro"). Sources: known provider/brand
 * names, tokens capitalized in the site's title/OG fields, and tokens
 * appearing capitalized mid-sentence 2+ times in the crawl. URLs, ids, and
 * grounding logs are exempt.
 */
function recaseProperNounsInKit(kit, pages, corpusText) {
  const canon = new Map(Object.entries(KNOWN_PROPER_NOUNS));
  const src = String(corpusText || "");
  // Evidence a token is an ordinary word: its lowercase form used
  // mid-sentence in the crawl ("filter housing", "carbon stage or media").
  // Such tokens are never re-cased from heading/title capitalization.
  const lowerMidSentence = new Set();
  const capCounts = new Map();
  for (const m of src.matchAll(/[A-Za-z][A-Za-z']*/g)) {
    const w = m[0];
    const lower = w.toLowerCase();
    let i = m.index - 1;
    while (i >= 0 && (src[i] === " " || src[i] === "\t")) i--;
    if (i < 0 || src[i] === "." || src[i] === "!" || src[i] === "?" || src[i] === "\n") continue; // sentence-initial
    if (w === lower) lowerMidSentence.add(lower);
    else if (/^[A-Z][a-z]+$/.test(w) || (/^[A-Z]+$/.test(w) && w.length >= 3)) {
      if (!capCounts.has(lower)) capCounts.set(lower, new Map());
      const forms = capCounts.get(lower);
      forms.set(w, (forms.get(w) || 0) + 1);
    }
  }
  const eligible = (lower) =>
    lower.length >= 3 && !PROPER_STOP_WORDS.has(lower) && !lowerMidSentence.has(lower) && !canon.has(lower);
  // Title/OG/name tokens qualify when they are not common words in
  // lowercase mid-sentence use ("REN" yes; "Water"/"Filters" no).
  for (const w of brandCasingTokens(pages || [])) {
    const lower = w.toLowerCase();
    if (eligible(lower)) canon.set(lower, w);
  }
  // Crawl-evidenced proper nouns: capitalized mid-sentence 2+ times.
  for (const [lower, forms] of capCounts) {
    if (!eligible(lower)) continue;
    const best = [...forms.entries()].sort((a, b) => b[1] - a[1])[0];
    if (best && best[1] >= 2) canon.set(lower, best[0]);
  }
  if (!canon.size) return;
  const keys = [...canon.keys()].sort((a, b) => b.length - a.length).map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const re = new RegExp(`\\b(${keys.join("|")})\\b`, "gi");
  const recase = (s) => s.replace(re, (mm) => canon.get(mm.toLowerCase()) || mm);
  // Engine-authored rule text is never re-cased: callHandlingRules are
  // skipped entirely, and system prompts are only re-cased before the
  // server-appended mandatory-rules marker.
  const walk = (obj, path) => {
    if (!obj || typeof obj !== "object" || path.startsWith("grounding") || path === "voiceAgent.callHandlingRules") return;
    for (const [k, v] of Object.entries(obj)) {
      if (PLACEHOLDER_SKIP_KEYS.has(k)) continue;
      const here = path ? `${path}.${k}` : k;
      if (typeof v === "string") {
        if (k === "systemPrompt") {
          const markers = ["\n\nCall-handling rules", "\n\nGrounding rules"];
          let cut = v.length;
          for (const mk of markers) { const idx = v.indexOf(mk); if (idx >= 0) cut = Math.min(cut, idx); }
          obj[k] = recase(v.slice(0, cut)) + v.slice(cut);
        } else obj[k] = recase(v);
      } else if (Array.isArray(v)) v.forEach((item, i) => { if (typeof item === "string") v[i] = recase(item); else walk(item, `${here}[${i}]`); });
      else walk(v, here);
    }
  };
  walk(kit, "");
}

/** Site's own casing for a business name found (case-insensitively) in the crawl. */
function siteCasedName(name, corpus) {
  const esc = String(name || "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+");
  const m = String(corpus || "").match(new RegExp(esc, "i"));
  return m ? m[0].replace(/\s+/g, " ").trim() : null;
}

/** Normalize odd casing in a kit's generated-text fields (URLs/ids, the
 * business name, and grounding log paths are never touched). */
function normalizeCasingFromKit(kit, dropped = null, protectedTokens = new Set()) {
  const walk = (obj, path) => {
    if (!obj || typeof obj !== "object" || path.startsWith("grounding")) return;
    for (const [k, v] of Object.entries(obj)) {
      if (PLACEHOLDER_SKIP_KEYS.has(k)) continue;
      if (path === "profile" && k === "name") continue; // brand name keeps site casing
      const here = path ? `${path}.${k}` : k;
      if (typeof v === "string") {
        const cleaned = normalizeOddCasing(v, protectedTokens);
        if (cleaned !== v) {
          if (dropped) dropped.push(`casing normalized in ${here}`);
          obj[k] = cleaned;
        }
      } else if (Array.isArray(v)) {
        v.forEach((item, i) => {
          if (typeof item === "string") {
            const cleaned = normalizeOddCasing(item, protectedTokens);
            if (cleaned !== item) {
              if (dropped) dropped.push(`casing normalized in ${here}[${i}]`);
              v[i] = cleaned;
            }
          } else walk(item, `${here}[${i}]`);
        });
      } else walk(v, here);
    }
  };
  walk(kit, "");
}

// Final negative-claim check: ANY sentence pairing a negation
// (don't/do not/no/never/not/only) with a booking-ish stem (book, appointment,
// schedule, reserv-, deliver, accept, walk-in) is dropped unless the crawl
// itself makes an equivalent claim. This catches unlimited rewordings
// ("We don't take bookings over the phone…") that adjacency regexes miss.
const NEG_TOKEN_RE = /\b(don t|do not|doesn t|does not|never|no|not|only)\b/;
const CLAIM_STEM_RE = /\b(book\w*|appointment\w*|schedul\w*|reserv\w*|deliver\w*|accept\w*|walk\w*)\b/g;
const claimStems = (norm) => new Set([...String(norm).matchAll(CLAIM_STEM_RE)].map((m) => m[1].slice(0, 5)));
const hasNegativeClaim = (norm) => NEG_TOKEN_RE.test(norm) && claimStems(norm).size > 0;
function equivalentInCrawl(norm, corpNorm, crawlChunksNorm) {
  if (corpNorm && corpNorm.includes(norm)) return true;
  const stems = claimStems(norm);
  return (crawlChunksNorm || []).some((ch) => NEG_TOKEN_RE.test(ch) && [...claimStems(ch)].some((s) => stems.has(s)));
}

/**
 * Remove policy sentences (booking/cancellation/etc.) that do not appear on the
 * site. A policy that IS on the site survives: its normalized text is in the corpus.
 */
function scrubUngroundedPolicies(text, label, corpNorm, dropped, crawlChunksNorm = [], allowExact = true) {
  const chunks = String(text || "").split(/(?<=[.!?])\s+|\n+/).map((c) => c.trim()).filter(Boolean);
  const kept = [];
  for (const ch of chunks) {
    const norm = normalizeForGround(ch);
    if ((POLICY_RE.test(ch) || hasNegativeClaim(norm)) && !equivalentInCrawl(norm, allowExact ? corpNorm : "", crawlChunksNorm)) {
      dropped.push(`${label} policy claim removed (not on site): "${ch.slice(0, 80)}"`);
      continue;
    }
    kept.push(ch);
  }
  return kept.join(" ").trim();
}

// ---------- deterministic booking rule ----------
// The LLM never authors the booking/appointment rule: invented phrasings
// ("We don't take bookings over the phone…") kept slipping past regex scrubs.
// Instead the rule is built here from what the crawl actually states — an
// explicit booking method (book online / provider / call to book / phone-in
// reservations) with its source — or the fixed neutral line. Conflicting
// sources produce a neither-strongly line plus a kit warning.

export const NEUTRAL_BOOKING_LINE = "I'd be happy to take your details and have the team follow up.";

const BOOKING_PROVIDERS = { vagaro: "Vagaro", square: "Square", booksy: "Booksy", fresha: "Fresha", calendly: "Calendly", acuity: "Acuity" };
const providerName = (raw) => {
  const key = String(raw || "").toLowerCase().replace(/[^a-z]/g, "");
  return BOOKING_PROVIDERS[key] || (key ? key.charAt(0).toUpperCase() + key.slice(1) : null);
};

export function detectBookingMethod(pages) {
  const found = { online: null, phone: null, email: null };
  const note = (kind, detail, sourceUrl, provider = null) => {
    if (!found[kind]) found[kind] = { detail: cleanText(detail).slice(0, 160), sourceUrl, provider };
    else if (kind === "online" && provider && !found.online.provider) found.online.provider = provider;
  };
  for (const page of pages || []) {
    const text = `${page.title || ""}\n${page.text || ""}`;
    for (const line of text.split("\n")) {
      let m;
      if ((m = line.match(/\bbook\s+(?:online|through|via)\b([^.\n]{0,50})/i))) {
        const prov = line.match(/\bthrough\s+([A-Za-z][\w'-]*)/i)?.[1] || null;
        note("online", line, page.url, prov ? providerName(prov) : null);
      } else if (/\bonline\s+(booking|reservations?)\b/i.test(line) || /\bbook online on this site\b/i.test(line)) {
        note("online", line, page.url);
      }
      if (/\b(reservations?|bookings?|appointments?)[^.\n]{0,50}\bphone[- ]?in\b/i.test(line) || /\bphone[- ]?in only\b/i.test(line)) {
        note("phone", line, page.url);
      } else if (/\bcall\b[^.\n]{0,60}\b(book|reserve|appointment|schedule)\b/i.test(line) || /\b(call|phone)\s+(?:to\s+)?(book|reserve)\b/i.test(line)) {
        note("phone", line, page.url);
      }
      if (/\bemail\b[^.\n]{0,50}\b(book|reserve)\b/i.test(line) || /\b(book|reserve)\b[^.\n]{0,40}\bemail\b/i.test(line)) {
        note("email", line, page.url);
      }
    }
    for (const href of page.links || []) {
      const m = String(href).match(/^(?:https?:\/\/)?(?:www\.)?(vagaro\.com|square\.site|booksy|fresha|calendly|acuity)/i);
      if (m) note("online", `Booking link: ${href}`, page.url, providerName(m[1].split(".")[0]));
    }
  }
  const conflict = Boolean(found.online && found.phone);
  const method = conflict ? null : found.online ? "online" : found.phone ? "phone" : found.email ? "email" : null;
  if (found.online && !found.online.provider) {
    const pm = found.online.detail.match(/\bthrough\s+([A-Za-z][\w'-]*)/i);
    if (pm) found.online.provider = providerName(pm[1]);
  }
  return { ...found, conflict, method };
}

/** Spoken bookingRequest rule + prompt-line version, built deterministically. */
export function bookingText(booking, profile = {}) {
  const phone = profile.contact?.phone || null;
  if (booking?.conflict) {
    const rule = phone ? `${NEUTRAL_BOOKING_LINE} Callers can also call ${phone} to reserve.` : NEUTRAL_BOOKING_LINE;
    return {
      rule,
      promptLine: `Booking sources conflict (online booking at ${booking.online?.sourceUrl || "unknown"} vs phone-in reservations at ${booking.phone?.sourceUrl || "unknown"}), so state neither as the only method. ${rule}`,
    };
  }
  if (booking?.method === "online") {
    const via = booking.online?.provider ? ` through ${booking.online.provider}` : " online";
    return {
      rule: `Bookings are made${via} per the website. ${NEUTRAL_BOOKING_LINE}`,
      promptLine: `The website states bookings are made${via} (source: ${booking.online?.sourceUrl || "website"}). ${NEUTRAL_BOOKING_LINE}`,
    };
  }
  if (booking?.method === "phone") {
    const how = phone ? `call ${phone} to book` : "call the business to book";
    return {
      rule: `To book, ${how}. ${NEUTRAL_BOOKING_LINE}`,
      promptLine: `The website states reservations are taken by phone — ${how} (source: ${booking.phone?.sourceUrl || "website"}). ${NEUTRAL_BOOKING_LINE}`,
    };
  }
  if (booking?.method === "email") {
    return {
      rule: `Bookings can be requested by email per the website. ${NEUTRAL_BOOKING_LINE}`,
      promptLine: `The website states bookings can be requested by email (source: ${booking.email?.sourceUrl || "website"}). ${NEUTRAL_BOOKING_LINE}`,
    };
  }
  return { rule: NEUTRAL_BOOKING_LINE, promptLine: NEUTRAL_BOOKING_LINE };
}

export function bookingWarnings(booking) {
  if (!booking?.conflict) return [];
  return [
    `Booking methods conflict across crawled pages: online booking ("${booking.online?.detail || "?"}", ${booking.online?.sourceUrl || "?"}) vs phone-in reservations ("${booking.phone?.detail || "?"}", ${booking.phone?.sourceUrl || "?"}). Owner: confirm which is correct; the kit states neither strongly.`,
  ];
}

/**
 * Drop or null anything in an LLM kit that the crawl does not support.
 * Mutates and returns { kit, dropped: string[] }.
 */
export function groundKit(kit, crawl) {
  const dropped = [];
  stripPlaceholdersFromKit(kit, dropped);
  const corpus = crawl.corpusText || "";
  normalizeCasingFromKit(kit, dropped, protectedCasingTokens(crawl.pages || [], corpus));
  const corpusDigits = digitsOnly(corpus);
  const corpusLower = corpus.toLowerCase();
  const knownUrls = new Set([...crawl.crawlReport.map((r) => r.url), ...crawl.pages.map((p) => p.url)]);
  const p = kit.profile || (kit.profile = {});
  const contact = p.contact || (p.contact = {});
  const corpNorm = normalizeForGround(corpus);
  const crawlChunksNorm = corpus
    .split(/(?<=[.!?])\s+|\n+/)
    .map((c) => normalizeForGround(c))
    .filter(Boolean);
  // When crawled sources conflict on booking method, neither claim may be
  // rescued by equivalence — the deterministic conflict line replaces both.
  const booking = detectBookingMethod(crawl.pages || []);
  const scrubChunksNorm = booking.conflict ? crawlChunksNorm.filter((ch) => !hasNegativeClaim(ch)) : crawlChunksNorm;
  const scrubExact = !booking.conflict;
  // Tagline norms for repeat detection: LLM-supplied fields plus the crawl's
  // own meta description / first long heading, so a tagline-repeat is caught
  // even when the LLM nulls those fields.
  const firstPage = (crawl.pages || [])[0] || {};
  const crawlTagNorms = [
    firstPage.metaDescription,
    (firstPage.headings || []).find((h) => h.length >= 25),
  ].filter(Boolean).map((s) => normalizeForGround(String(s).split(/(?<=[.!])\s+/)[0]));

  // The business name must appear on the site (never reconstructed from the domain),
  // and is always taken in the site's own casing ("REN Water", not "Ren Water").
  if (p.name) {
    const sited = siteCasedName(p.name, corpus);
    if (sited) p.name = sited;
    else if (!corpNorm.includes(normalizeForGround(p.name))) {
      dropped.push(`profile.name "${p.name}" not found on site`);
      p.name = null;
    }
  }
  if (p.name) recaseNameInKit(kit, p.name);
  recaseProperNounsInKit(kit, crawl.pages || [], corpus);
  // Services must be real offerings, not marketing headings or footer labels,
  // and not just the tagline repeated as a "service". Survivors keep LLM order;
  // high-confidence crawl tiers (JSON-LD Product/Service, nav product
  // categories, dash service lists, product pages) then backfill up to 8 so a
  // junky LLM list can never crowd out the site's real catalogue.
  if (Array.isArray(p.services)) {
    const svcTagNorms = [...new Set([normalizeForGround(p.tagline || ""), normalizeForGround(p.whatTheySell || ""), ...crawlTagNorms].filter(Boolean))];
    p.services = p.services.filter((s) => {
      if (svcTagNorms.includes(normalizeForGround(String(s || "")))) {
        dropped.push(`service "${String(s).slice(0, 60)}" removed: repeats tagline`);
        return false;
      }
      const reason = serviceJunkReason(String(s || ""), true);
      if (reason) {
        dropped.push(`service "${String(s).slice(0, 60)}" removed: ${reason}`);
        return false;
      }
      return true;
    });
    const haveSvc = new Set(p.services.map((s) => normalizeForGround(String(s))));
    for (const s of preferredServices(crawl.pages || [])) {
      if (p.services.length >= 10) break;
      const n = normalizeForGround(s);
      if (!haveSvc.has(n)) {
        p.services.push(s);
        haveSvc.add(n);
      }
    }
    p.services = dedupeOverlappingServices(p.services.slice(0, 10));
    {
      const brandProt = brandCasingTokens(crawl.pages || [], [p.name || ""]);
      p.services = p.services.map((s) => titleCaseServiceName(s, brandProt));
    }
  }

  if (contact.phone && !phoneInCorpus(contact.phone, corpusDigits)) {
    dropped.push(`profile.contact.phone "${contact.phone}" not found on site`);
    contact.phone = null;
  }
  if (contact.email && !emailInCorpus(contact.email, corpusLower)) {
    dropped.push(`profile.contact.email "${contact.email}" not found on site`);
    contact.email = null;
  }
  const loc = p.location || (p.location = { city: null, region: null, country: null });
  if (loc.city && !corpusLower.includes(String(loc.city).toLowerCase())) {
    dropped.push(`profile.location.city "${loc.city}" not found on site`);
    loc.city = null;
  }
  if (loc.region && !corpusLower.includes(String(loc.region).toLowerCase())) {
    dropped.push(`profile.location.region "${loc.region}" not found on site`);
    loc.region = null;
  }
  // FAQ quality: no meta prefixes ("From our website: …"), no answers that merely
  // repeat the tagline/what-they-sell line, no duplicate answers.
  const tagNorms = [...new Set([normalizeForGround(p.tagline || ""), normalizeForGround(p.whatTheySell || ""), ...crawlTagNorms].filter(Boolean))];
  const seenAnswers = new Set();
  // Source URLs are matched leniently (trailing slash / www / scheme): an LLM
  // FAQ whose answer is grounded in the crawl survives with its sourceUrl
  // rewritten to the crawled page it matches best. Only ungrounded answers,
  // tagline repeats, meta prefixes, duplicates, and ungrounded
  // phones/emails are dropped.
  const normUrlKey = (u) => {
    try {
      const x = new URL(String(u));
      return `${x.hostname.toLowerCase().replace(/^www\./, "")}${x.pathname.replace(/\/+$/, "")}`;
    } catch {
      return String(u || "").toLowerCase().replace(/\/+$/, "");
    }
  };
  const knownByNorm = new Map([...knownUrls].map((u) => [normUrlKey(u), u]));
  const corpTokens = new Set(corpNorm.split(" ").filter(Boolean));
  const pageNorms = (crawl.pages || []).map((pg) => normalizeForGround(`${pg.text || ""} ${(pg.dataText || "")}`));
  // A phone/email anywhere in an FAQ answer must also be grounded.
  kit.faqs = (kit.faqs || []).filter((f) => {
    if (!f?.q || !f?.a) return false;
    if (!isQuestionLike(f.q)) {
      dropped.push(`faq "${String(f.q).slice(0, 60)}" removed: not a question`);
      return false;
    }
    if (/^(from our website|from the website|according to (our|the) website|on our website)[:\s]/i.test(String(f.a).trim())) {
      dropped.push(`faq "${String(f.q).slice(0, 60)}" removed: meta-prefix answer`);
      return false;
    }
    const aNorm = normalizeForGround(f.a);
    if (tagNorms.includes(aNorm)) {
      dropped.push(`faq "${String(f.q).slice(0, 60)}" removed: answer repeats tagline`);
      return false;
    }
    if (seenAnswers.has(aNorm)) {
      dropped.push(`faq "${String(f.q).slice(0, 60)}" removed: duplicate answer`);
      return false;
    }
    if (f.sourceUrl) {
      const canonical = knownUrls.has(f.sourceUrl) ? f.sourceUrl : knownByNorm.get(normUrlKey(f.sourceUrl));
      if (canonical) {
        f.sourceUrl = canonical;
      } else {
        const contentWords = aNorm.split(" ").filter((w) => w.length > 3);
        const groundedCount = contentWords.filter((w) => corpTokens.has(w)).length;
        if (contentWords.length >= 3 && groundedCount / contentWords.length >= 0.5) {
          let best = -1;
          let bestScore = -1;
          (crawl.pages || []).forEach((pg, i) => {
            const score = contentWords.filter((w) => pageNorms[i].includes(w)).length;
            if (score > bestScore) { bestScore = score; best = i; }
          });
          f.sourceUrl = best >= 0 ? crawl.pages[best].url : [...knownUrls][0] || f.sourceUrl;
          dropped.push(`faq "${String(f.q).slice(0, 60)}" sourceUrl rewritten to crawled page`);
        } else {
          dropped.push(`faq "${String(f.q).slice(0, 60)}" removed: source URL not crawled`);
          return false;
        }
      }
    }
    seenAnswers.add(aNorm);
    const phones = String(f.a).match(/(\(?\d{3}\)?[\s.-]\d{3}[\s.-]\d{4})/g) || [];
    if (phones.some((ph) => !phoneInCorpus(ph, corpusDigits))) {
      dropped.push(`faq "${String(f.q).slice(0, 60)}" removed: ungrounded phone`);
      return false;
    }
    const emails = String(f.a).match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g) || [];
    if (emails.some((e) => !emailInCorpus(e, corpusLower))) {
      dropped.push(`faq "${String(f.q).slice(0, 60)}" removed: ungrounded email`);
      return false;
    }
    // Final negative-claim check on FAQ text: drop ungrounded policy sentences.
    const scrubbedA = scrubUngroundedPolicies(f.a, `faq "${String(f.q).slice(0, 60)}"`, corpNorm, dropped, scrubChunksNorm, scrubExact);
    if (scrubbedA.length < 10) {
      dropped.push(`faq "${String(f.q).slice(0, 60)}" removed: answer was only an ungrounded policy claim`);
      return false;
    }
    f.a = scrubbedA;
    return true;
  });
  // Mandatory rules are appended server-side so they survive any LLM wording.
  const profileNorm = {
    name: p.name || null,
    tagline: p.tagline || null,
    whatTheySell: p.whatTheySell || null,
    services: Array.isArray(p.services) ? p.services.filter(Boolean).slice(0, 10) : [],
    hours: Array.isArray(p.hours) ? p.hours.filter(Boolean).slice(0, 8) : [],
    location: { city: loc.city || null, region: loc.region || null, country: loc.country || null },
    contact: { phone: contact.phone || null, email: contact.email || null, contactPage: contact.contactPage || null },
    tone: Array.isArray(p.tone) ? p.tone.filter(Boolean).slice(0, 4) : [],
  };
  kit.profile = profileNorm;
  // Scrub invented policies from LLM prompt bodies BEFORE appending the mandatory
  // rules; the default stays "offer to take a booking request / message". The
  // booking/appointment rule itself is never LLM-authored: it is rebuilt
  // deterministically from the crawl (explicit method or the neutral line).
  const btext = bookingText(booking, profileNorm);
  const voiceBody = scrubUngroundedPolicies(kit.voiceAgent?.systemPrompt || "", "voiceAgent.systemPrompt", corpNorm, dropped, scrubChunksNorm, scrubExact);
  const chatBody = scrubUngroundedPolicies(kit.chatWidget?.systemPrompt || "", "chatWidget.systemPrompt", corpNorm, dropped, scrubChunksNorm, scrubExact);
  const rules = MANDATORY_VOICE_RULES(profileNorm, btext.promptLine);
  // Greeting may only use a name found on the site (profileNorm.name is grounded above).
  let greeting = scrubUngroundedPolicies(String(kit.voiceAgent?.greeting || "").trim(), "voiceAgent.greeting", corpNorm, dropped, scrubChunksNorm, scrubExact);
  const groundedGreeting = profileNorm.name
    ? `Thanks for calling ${profileNorm.name} — how can I help?`
    : "Thanks for calling — how can I help?";
  if (profileNorm.name && greeting) {
    const escName = profileNorm.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    greeting = greeting.replace(new RegExp(escName.replace(/\s+/g, "\\s+"), "gi"), profileNorm.name);
  }
  if (profileNorm.name) {
    if (!normalizeForGround(greeting).includes(normalizeForGround(profileNorm.name))) {
      if (greeting) dropped.push(`voiceAgent.greeting replaced (name not grounded): "${greeting.slice(0, 60)}"`);
      greeting = groundedGreeting;
    }
  } else if (greeting) {
    dropped.push(`voiceAgent.greeting replaced (no grounded business name): "${greeting.slice(0, 60)}"`);
    greeting = groundedGreeting;
  }
  if (!greeting) greeting = groundedGreeting;
  // Remaining LLM call-handling rules get the same final negative-claim check;
  // bookingRequest is overwritten with the deterministic rule (never LLM text).
  const callHandlingRules = { ...(kit.voiceAgent?.callHandlingRules || {}) };
  for (const [k, v] of Object.entries(callHandlingRules)) {
    if (k === "bookingRequest" || typeof v !== "string") continue;
    callHandlingRules[k] = scrubUngroundedPolicies(v, `voiceAgent.callHandlingRules.${k}`, corpNorm, dropped, scrubChunksNorm, scrubExact);
  }
  callHandlingRules.bookingRequest = btext.rule;
  kit.voiceAgent = {
    systemPrompt: `${voiceBody}\n\n${rules}`.trim(),
    greeting,
    callHandlingRules,
  };
  const chatRules = MANDATORY_CHAT_RULES(profileNorm, btext.promptLine);
  kit.chatWidget = {
    systemPrompt: `${chatBody}\n\n${chatRules}`.trim(),
    scope: String(kit.chatWidget?.scope || "Answers questions about this business from its own website facts only."),
  };
  kit.demoQuestions = (Array.isArray(kit.demoQuestions) ? kit.demoQuestions.filter(Boolean) : []).slice(0, 3);
  kit.unknowns = computeUnknowns(kit);
  kit.warnings = [...new Set([...(Array.isArray(kit.warnings) ? kit.warnings.filter(Boolean) : []), ...bookingWarnings(booking)])];
  kit.grounding = { ...(kit.grounding || {}), dropped };
  return { kit, dropped };
}

export function jobKey(jobId) {
  return `job/${jobId}`;
}

const JOB_PENDING_TIMEOUT_MS = 10 * 60 * 1000;

// Normalize a stored job record into the status-endpoint payload.
export function describeJobStatus(record, nowMs = Date.now()) {
  if (!record || typeof record !== "object") {
    return { status: "error", code: "job_not_found", error: "We couldn't find that job. It may have expired — please generate again." };
  }
  if (record.status === "done") {
    return { status: "done", id: record.id, previewUrl: record.previewUrl, timings: record.timings || null, kit: record.kit || undefined };
  }
  if (record.status === "error") {
    return {
      status: "error", code: record.code || "internal", error: record.error || "Something went wrong while building your assistant.",
      ...(record.needs ? { needs: record.needs } : {}),
      ...(record.missing ? { missing: record.missing } : {}),
      ...(record.found ? { found: record.found } : {}),
    };
  }
  if (nowMs - (record.ts || 0) > JOB_PENDING_TIMEOUT_MS) {
    return { status: "error", code: "job_timeout", error: "This generation is taking too long. Please try again." };
  }
  return { status: "pending", stage: record.stage || "Reading your site…" };
}

// HTTP status for a status-endpoint payload. Polling states stay 200 (the
// body carries the outcome); terminal client-actionable failures keep their
// semantics: unknown job 404, unreadable site 422.
export function jobStatusHttpStatus(payload) {
  if (!payload || payload.status !== "error") return 200;
  if (payload.code === "job_not_found") return 404;
  if (payload.code === "site_unreadable") return 422;
  return 200;
}

// The full generation pipeline, shared by the sync handler (fallback),
// the background function, and tests. `store` is a Blobs-like store with
// get/setJSON; `llmFn`/`llmCfg`/`crawlFn` are injectable for testing.
// Throws DeployError (e.g. 422 site_unreadable, with .needs/.missing/.found).
export async function runGeneration({ url, store, onStage = null, crawlFn = crawlSite, llmFn = null, llmCfg = null, startedAt = Date.now() }) {
  const stage = async (s) => { if (onStage) await onStage(s); };
  await stage("Reading your site…");
  const crawl = await crawlFn(url);
  const t0 = Date.now();
  const facts = extractFacts(crawl.pages, crawl.rootUrl);
  const extractMs = Date.now() - t0;
  const readability = assessReadability(facts, facts.extractedFaqs?.length || 0);
  if (!readability.readable) {
    console.error(`runGeneration: SITE UNREADABLE url=${url.hostname} strong=[${(readability.strong || []).join(", ")}] missing=[${(readability.missing || []).join(", ")}] pages=${crawl.crawlReport?.length ?? crawl.pages.length}`);
    const err = new DeployError(422, "We couldn't read enough of this site to build a reliable kit. Many modern sites load their content with JavaScript after the page loads, so our polite crawler only saw an empty shell — and we won't guess the missing details.", "site_unreadable");
    err.needs = [
      "A page whose HTML already contains the business text — try the homepage, or an /about, /services or /contact page the site serves as plain HTML.",
      "Or paste your key pages as text in the public form (phase 2).",
    ];
    err.missing = readability.missing || [];
    err.found = readability.strong || [];
    throw err;
  }
  await stage("Building your assistant…");
  const t1 = Date.now();
  let llmRaw = null, llmError = null, llmMs = 0;
  const model = llmCfg?.generateModel || llmCfg?.model || null;
  if (llmCfg?.apiKey && llmFn) {
    try {
      llmRaw = await llmFn({ facts, pages: crawl.pages, cfg: llmCfg });
      llmMs = Date.now() - t1;
    } catch (e) {
      llmMs = Date.now() - t1;
      llmError = e?.message || String(e);
      console.error(`LLM KIT GENERATION FAILED model=${model} — falling back to deterministic kit. error=${llmError}`);
    }
  }
  const kit = assembleKit({ facts, crawl, llmRaw, llmError, model });
  const timings = {
    robotsMs: crawl.timings?.robotsMs ?? null,
    crawlMs: crawl.timings?.crawlMs ?? null,
    extractMs,
    llmMs,
    pagesFetched: (crawl.crawlReport || []).filter((r) => r.status >= 200 && r.status < 300).length,
    bytesFetched: (crawl.crawlReport || []).reduce((s, r) => s + (r.bytes || 0), 0),
    totalMs: Date.now() - startedAt,
  };
  kit.id = `dk_${globalThis.crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
  finalizeKit(kit, crawl, timings, facts);
  if (store) {
    await store.setJSON(kit.id, kit);
    await store.setJSON(cacheKeyFor(url.toString()), { id: kit.id, ts: Date.now() });
  }
  return { kit, timings, facts, crawl };
}

export function finalizeKit(kit, crawl, timings, facts) {
  stripPlaceholdersFromKit(kit);
  const casingProtected = protectedCasingTokens(crawl.pages || [], crawl.corpusText || "");
  for (const w of String(kit.profile?.name || "").match(/[A-Za-z][A-Za-z']*/g) || []) casingProtected.add(w);
  normalizeCasingFromKit(kit, null, casingProtected);
  recaseProperNounsInKit(kit, crawl.pages || [], crawl.corpusText || "");
  if (!Array.isArray(kit.warnings)) kit.warnings = bookingWarnings(detectBookingMethod(crawl.pages || []));
  kit.version = ENGINE_VERSION;
  kit.createdAt = kit.createdAt || new Date().toISOString();
  kit.source = {
    url: crawl.rootUrl.toString(),
    finalUrl: crawl.finalUrl.toString(),
    pagesCrawled: crawl.crawlReport,
    robotsRespected: true,
  };
  kit.timings = timings;
  kit.unknowns = computeUnknowns(kit);
  return kit;
}

// ---------- deterministic grounded chat (no-LLM fallback) ----------

const STOPWORDS = new Set(
  "the a an and or of to in is are was were do does did what where when why how can i you your we it its this that me my us on for with at are be have has had will would should could".split(" ")
);
const tokenize = (s) =>
  String(s || "")
    .toLowerCase()
    .replace(/[^a-z0-9 ]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 2 && !STOPWORDS.has(w));

const INTENT_RES = [
  ["hours", /\bhours?\b|\bopen(ing|ed)?\b|\bclos(ed|e|es|ing)?\b|what time/i],
  ["location", /\b(where|located|address|directions|location|find you|based)\b/i],
  ["contact", /\b(contact|phone|number|email|call|reach|talk|speak|human|person)\b/i],
  ["booking", /\b(book|booking|appointment|schedule|reserve|reservation)\b/i],
  ["price", /\b(price|pricing|cost|how much|quote|estimate)\b/i],
  ["services", /\b(service|offer|do you do|what.*(sell|offer|provide)|menu)\b/i],
];

export function answerChatDeterministic(kit, message) {
  const p = kit.profile || {};
  const msg = String(message || "").trim();
  const takeMessage = () => {
    const bits = ["I don't have that information on the website I was trained on, but I can take a message"];
    if (p.contact?.phone) bits.push(`or you can call ${p.contact.phone}`);
    if (p.contact?.email) bits.push(`or email ${p.contact.email}`);
    bits.push("— please share your name, a callback number, and what it's about, and the team will follow up.");
    return bits.join(" ");
  };
  if (!msg) return { reply: "Ask me about hours, services, location, or how to reach the team.", sources: [] };

  const intent = INTENT_RES.find(([, re]) => re.test(msg))?.[0];

  if (intent === "price") {
    return {
      reply: `I don't have pricing in the information from the website, so I won't guess. ${takeMessage()}`,
      sources: [],
    };
  }
  if (intent === "booking") {
    return {
      reply: `I can pass a booking request to the team — I can't confirm bookings myself. ${takeMessage()}`,
      sources: p.contact?.contactPage ? [p.contact.contactPage] : [],
    };
  }
  if (intent === "hours" && p.hours?.length)
    return { reply: `Hours listed on the website: ${p.hours.join(" ")}`, sources: kit.faqs?.find((f) => /hour/i.test(f.q))?.sourceUrl ? [kit.faqs.find((f) => /hour/i.test(f.q)).sourceUrl] : [] };
  if (intent === "location" && (p.location?.city || p.location?.region))
    return { reply: `We're in ${[p.location.city, p.location.region].filter(Boolean).join(", ")}. ${p.contact?.phone ? `Call ${p.contact.phone} for directions.` : ""}`.trim(), sources: [] };
  if (intent === "contact" && (p.contact?.phone || p.contact?.email))
    return {
      reply: `You can reach the team${p.contact.phone ? ` at ${p.contact.phone}` : ""}${p.contact.phone && p.contact.email ? " or " : ""}${p.contact.email ? `by email at ${p.contact.email}` : ""}.`,
      sources: [],
    };
  // FAQ retrieval by keyword overlap (before the broad services intent, so a
  // specific grounded FAQ beats the generic services list).
  const qTokens = new Set(tokenize(msg));
  let best = null;
  for (const faq of kit.faqs || []) {
    const fTokens = new Set(tokenize(`${faq.q} ${faq.a}`));
    let hit = 0;
    for (const t of qTokens) if (fTokens.has(t)) hit++;
    const score = qTokens.size ? hit / qTokens.size : 0;
    if (!best || score > best.score) best = { faq, score, hit };
  }
  if (best && best.hit >= 2 && best.score >= 0.25)
    return { reply: best.faq.a, sources: best.faq.sourceUrl ? [best.faq.sourceUrl] : [] };

  if (intent === "services" && p.services?.length)
    return { reply: `Our services include: ${p.services.join("; ")}.`, sources: [] };

  return { reply: takeMessage(), sources: [] };
}

// ---------- rate limiting (Blobs-backed fixed window) ----------

export function clientIp(req, context) {
  const f = (req.headers.get("x-nf-client-connection-ip") || req.headers.get("x-forwarded-for") || "").split(",")[0].trim();
  return (f || context?.ip || "unknown").slice(0, 80);
}

/**
 * Fixed-window counter in the kit store. Returns { ok, remaining, resetAt }.
 * Blobs is eventually consistent, so this is an abuse brake, not a billing meter.
 */
export async function rateLimit(store, scope, ip, limit, windowMs, now = Date.now()) {
  const key = `rl/${scope}/${sha256(ip).slice(0, 24)}`;
  const windowStart = Math.floor(now / windowMs) * windowMs;
  let rec = null;
  try {
    rec = await store.get(key, { type: "json" });
  } catch {
    rec = null;
  }
  if (!rec || rec.windowStart !== windowStart) rec = { n: 0, windowStart };
  rec.n += 1;
  try {
    await store.setJSON(key, rec);
  } catch {}
  return { ok: rec.n <= limit, remaining: Math.max(0, limit - rec.n), resetAt: windowStart + windowMs };
}

// ---------- preview page ----------

function shownOrMissing(value) {
  const text = String(value || "").trim();
  return text ? esc(text) : "not found on your site";
}

export function renderPreviewHtml(kit) {
  const p = kit.profile || {};
  const demo = (kit.demoQuestions || []).map((q) => `<button type="button" class="fd-demo-q">${esc(q)}</button>`).join("");
  const faqRows = (kit.faqs || [])
    .map((f) => `<tr><td>${esc(f.q)}</td><td>${esc(f.a)}</td></tr>`)
    .join("");
  const unknownLine = formatUnknowns(kit.unknowns || []);
  const siteUrl = String(kit.source?.finalUrl || kit.source?.url || "");
  const builtFrom = siteUrl
    ? `<a href="${esc(siteUrl)}" rel="nofollow noopener" target="_blank">${esc(siteUrl)}</a>`
    : "your website";
  const kitId = kit.id || "";
  const plansHref = `/deploy/?kit=${encodeURIComponent(kitId)}#plans`;
  const hoursValue = (p.hours || []).length ? esc(p.hours.join(" | ")) : "not found on your site";
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>${esc(p.name || "Your business")} — chat preview | Deploy in 2 Minutes</title>
<link rel="icon" href="/deploy/favicon.svg" type="image/svg+xml">
<style>
:root{--ink:#0b1f4d;--blue:#1f6bff;--lime:#8be11f;--line:#d9e2f0;--mute:#50617a;--panel:#f5f9ff}
*{box-sizing:border-box}body{margin:0;font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;background:#ffffff;color:var(--ink)}
main{max-width:880px;margin:0 auto;padding:2rem 1rem 8rem}
h1{font-size:1.7rem;line-height:1.2;margin:.2rem 0;overflow-wrap:anywhere}.sub{color:#33475f;line-height:1.55;overflow-wrap:anywhere}
.card{background:var(--panel);border:1px solid var(--line);border-radius:14px;padding:1.1rem 1.25rem;margin:1rem 0}
.card h2{font-size:1.05rem;margin:.2rem 0 .6rem;color:var(--ink)}
.meta{color:var(--mute);font-size:.9rem;line-height:1.6;overflow-wrap:anywhere}
table{width:100%;border-collapse:collapse;font-size:.9rem}td,th{border-top:1px solid var(--line);padding:.5rem .4rem;text-align:left;vertical-align:top;overflow-wrap:anywhere}
a{color:var(--blue);overflow-wrap:anywhere}pre{white-space:pre-wrap;overflow-wrap:anywhere;background:#ffffff;border:1px solid var(--line);border-radius:10px;padding:.8rem;font-size:.8rem;max-height:320px;overflow:auto;color:var(--ink)}
.fd-demo-q{display:block;width:100%;text-align:left;margin:.35rem 0;background:#ffffff;color:var(--ink);border:1px solid var(--line);border-radius:10px;padding:.55rem .8rem;cursor:pointer;font:inherit}
.fd-demo-q:hover{border-color:var(--blue)}
.plans{display:grid;grid-template-columns:1fr 1fr;gap:.8rem}
.plan{background:#ffffff;border:1px solid var(--line);border-radius:12px;padding:1rem;display:flex;flex-direction:column}
.plan b{font-size:1.15rem;color:var(--blue)}
.plan p{color:var(--mute);line-height:1.5;margin:.4rem 0 .8rem;flex:1}
.plan a{display:block;text-align:center;background:var(--lime);color:var(--ink);text-decoration:none;font-weight:700;border-radius:10px;padding:.7rem .9rem}
@media (max-width:640px){.plans{grid-template-columns:1fr}h1{font-size:1.4rem}}
</style>
</head>
<body>
<main>
<h1>${esc(p.name || "Your business")}</h1>
<p class="sub">Built from ${builtFrom} — try the chat bubble at the bottom right or the questions below.</p>
<div class="card"><h2>Try these</h2>${demo || '<p class="meta">No sample questions yet.</p>'}</div>
<div class="card"><h2>About this business</h2><p class="meta">
Business name: ${shownOrMissing(p.name)}<br>
What you sell: ${shownOrMissing(p.whatTheySell)}<br>
Services: ${shownOrMissing((p.services || []).join("; "))}<br>
Opening hours: ${hoursValue}<br>
Location: ${shownOrMissing([p.location?.city, p.location?.region].filter(Boolean).join(", "))}<br>
Phone number: ${shownOrMissing(p.contact?.phone)} · Email address: ${shownOrMissing(p.contact?.email)}<br>
The way you talk to customers: ${shownOrMissing((p.tone || []).join(", "))}
${unknownLine ? `<br>${esc(unknownLine)}` : ""}
</p></div>
${(kit.warnings || []).length ? `<div class="card"><h2>Owner review — please confirm (${(kit.warnings || []).length})</h2><ul class="meta">${(kit.warnings || []).map((w) => `<li>${esc(w)}</li>`).join("")}</ul></div>` : ""}
<div class="card"><h2>Voice-agent script (preview)</h2><p class="meta">Greeting: ${esc(kit.voiceAgent?.greeting || "")}</p><pre>${esc(kit.voiceAgent?.systemPrompt || "")}</pre></div>
<div class="card"><h2>Questions it can answer (${(kit.faqs || []).length})</h2><table>${faqRows || "<tr><td>No questions extracted yet.</td></tr>"}</table></div>
<div class="card" id="plans"><h2>Keep this assistant</h2>
<div class="plans">
<div class="plan"><h3>Keep It</h3><p><b>$49</b> setup, then <b>$29/mo</b>. One small piece of code for this site, plus a download of everything we built.</p><a data-plan="keep_it" data-kit="${esc(kitId)}" href="${esc(plansHref)}">Keep it live</a></div>
<div class="plan"><h3>Agency</h3><p><b>$199/mo</b>. Up to 10 client sites. Each client gets their own preview and code.</p><a data-plan="agency" data-kit="${esc(kitId)}" href="${esc(plansHref)}">Start with Agency</a></div>
</div>
</div>
</main>
<script src="/assets/deploy-widget.js" data-deploy-id="${esc(kitId)}" async></script>
<script src="/assets/ph.js" defer data-posthog-project="598301"></script>
<script type="module">
import { captureBuyClick } from "/assets/deploy-buy.js";
document.querySelectorAll(".fd-demo-q").forEach(function (b) {
  b.addEventListener("click", function () {
    if (window.__fdChat) { window.__fdChat.open(); setTimeout(function () { window.__fdChat.ask(b.textContent); }, 350); }
  });
});
document.querySelectorAll("[data-plan]").forEach(function (el) {
  el.addEventListener("click", function (e) {
    e.preventDefault();
    var props = { plan: el.getAttribute("data-plan") || "", kit_id: el.getAttribute("data-kit") || "", page: "/deploy/" };
    try {
      var q = new URLSearchParams(location.search);
      var dest = new URL(el.getAttribute("href"), location.origin);
      ["utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content"].forEach(function (k) {
        var v = q.get(k);
        if (v) {
          props[k] = v.slice(0, 100);
          dest.searchParams.set(k, v.slice(0, 100));
        }
      });
      var token = q.get("token");
      if (token) dest.searchParams.set("token", token);
      captureBuyClick(props);
      setTimeout(function () { location.href = dest.pathname + dest.search + dest.hash; }, 60);
    } catch (err) {
      location.href = el.getAttribute("href");
    }
  });
});
</script>
</body>
</html>`;
}

// ---------- kit assembly (shared by the Netlify handler and local test CLI) ----------

/**
 * Turn an optional raw LLM kit + deterministic facts into a grounded kit.
 * LLM gaps are filled from facts (also grounded), then groundKit() verifies
 * every phone/email/location/FAQ source against the crawl. With no usable
 * LLM output this returns the deterministic fallback kit.
 */
export function assembleKit({ facts, crawl, llmRaw = null, llmError = null, model = null }) {
  if (llmRaw && typeof llmRaw === "object") {
    const raw = llmRaw;
    raw.profile = {
      name: facts.name,
      tagline: facts.tagline,
      whatTheySell: facts.whatTheySell,
      services: facts.services || [],
      hours: facts.hours || [],
      location: facts.location,
      tone: facts.tone || [],
      ...(raw.profile || {}),
    };
    raw.profile.contact = {
      phone: facts.phones?.[0] || null,
      email: facts.emails?.[0] || null,
      contactPage: facts.contactPage,
      ...(raw.profile?.contact || {}),
    };
    if (!raw.profile.services?.length) raw.profile.services = facts.services;
    if (!raw.profile.hours?.length) raw.profile.hours = facts.hours;
    if (!raw.faqs?.length) raw.faqs = fallbackFaqs(facts, crawl.pages);
    if (!raw.demoQuestions?.length) raw.demoQuestions = fallbackDemoQuestions(facts);
    const { kit } = groundKit(raw, crawl);
    // Grounding can legitimately empty an LLM list whose entries all failed
    // the junk filters; backfill from the deterministic (already filtered)
    // facts so grounded catalogue content is never lost.
    if (!kit.profile.services?.length && facts.services?.length) {
      kit.profile.services = [...facts.services].slice(0, 10);
    }
    // Top up thin FAQ sets with grounded fallback FAQs (services, owners,
    // booking channel, hours, location, contact) up to 6.
    if ((kit.faqs || []).length < 4) {
      const normQ = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9à-ÿ ]/g, " ").replace(/\s+/g, " ").trim();
      const seenQ = new Set(kit.faqs.map((f) => normQ(f.q)));
      const seenA = new Set(kit.faqs.map((f) => normQ(f.a)));
      for (const f of fallbackFaqs(facts, crawl.pages)) {
        if (kit.faqs.length >= 6) break;
        if (seenQ.has(normQ(f.q)) || seenA.has(normQ(f.a))) continue;
        seenQ.add(normQ(f.q));
        seenA.add(normQ(f.a));
        kit.faqs.push(f);
      }
    }
    kit.grounding.llmUsed = true;
    kit.grounding.model = model;
    return kit;
  }
  const kit = buildFallbackKit({ facts, crawl, llmUsed: false });
  if (llmError) kit.grounding.llmError = String(llmError).slice(0, 160);
  return kit;
}
