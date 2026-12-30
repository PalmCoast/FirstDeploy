#!/usr/bin/env node
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(fileURLToPath(import.meta.url));
const srcDir = join(root, "src");
const distDir = join(root, "dist");
const content = JSON.parse(readFileSync(join(root, "content.json"), "utf8"));

function esc(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function replaceBetween(html, startMarker, endMarker, replacement, label) {
  const start = html.indexOf(startMarker);
  const end = html.indexOf(endMarker);
  if (start === -1 || end === -1 || end < start) {
    throw new Error(`Missing markers for ${label}: ${startMarker} ... ${endMarker}`);
  }
  return html.slice(0, start + startMarker.length) + "\n" + replacement + "\n          " + html.slice(end);
}

function menuSectionsHtml() {
  const parts = [];
  for (const group of content.menuGroups) {
    parts.push(`<h2>${esc(group.title)}</h2>`);
    if (group.note) parts.push(`<p class="menu-note">${esc(group.note)}</p>`);
    for (const section of group.sections) {
      parts.push(`<section class="menu-section" aria-labelledby="menu-${esc(section.title.toLowerCase().replace(/[^a-z0-9]+/g, "-"))}">`);
      const headingId = `menu-${section.title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
      parts.push(`<h3 id="${esc(headingId)}">${esc(section.title)}${section.note && section.title.startsWith("Kid") ? ` <small>${esc(section.note)}</small>` : ""}</h3>`);
      if (section.note && !section.title.startsWith("Kid")) {
        parts.push(`<p>${esc(section.note)}</p>`);
      }
      parts.push(`<div class="menu-grid">`);
      for (const item of section.items) {
        parts.push(
          `<article class="card menu-item"><div class="menu-item-head"><h4>${esc(item.name)}</h4><span class="price">${esc(item.price)}</span></div>` +
            (item.description ? `<p>${esc(item.description)}</p>` : "") +
            `</article>`,
        );
      }
      parts.push(`</div></section>`);
    }
  }
  return parts.join("\n");
}

function specialsHtml() {
  if (!content.specials?.length) return `<p>No specials listed right now. Call <a href="tel:+13862834647">(386) 283-4647</a> to ask what's on today.</p>`;
  const cards = content.specials
    .map(
      (item) =>
        `<article class="card"><div class="menu-item-head"><h3>${esc(item.name)}</h3><span class="price">${esc(item.price)}</span></div>` +
        (item.description ? `<p>${esc(item.description)}</p>` : "") +
        `</article>`,
    )
    .join("\n");
  return `<div class="cards">${cards}</div>\n<p>${esc(content.specialsNote ?? "")}</p>`;
}

function hoursListHtml() {
  return content.hours
    .map((h) => {
      const closed = !h.opens;
      return `<li data-day="${esc(h.day)}"><span data-day-name>${esc(h.day)}</span><span${closed ? ' class="closed"' : ""}>${esc(h.label)}</span></li>`;
    })
    .join("\n          ");
}

function walk(dir) {
  const out = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) out.push(...walk(full));
    else out.push(full);
  }
  return out;
}

// Clean dist and copy src -> dist
rmSync(distDir, { recursive: true, force: true });
mkdirSync(distDir, { recursive: true });
cpSync(srcDir, distDir, { recursive: true });

// Inject generated fragments
const menuPath = join(distDir, "menu.html");
let menuHtml = readFileSync(menuPath, "utf8");
menuHtml = replaceBetween(menuHtml, "<!-- MENU_SECTIONS:START -->", "<!-- MENU_SECTIONS:END -->", menuSectionsHtml(), "menu sections");
writeFileSync(menuPath, menuHtml);

const indexPath = join(distDir, "index.html");
let indexHtml = readFileSync(indexPath, "utf8");
indexHtml = replaceBetween(indexHtml, "<!-- SPECIALS:START -->", "<!-- SPECIALS:END -->", specialsHtml(), "specials");
writeFileSync(indexPath, indexHtml);

const visitPath = join(distDir, "visit.html");
let visitHtml = readFileSync(visitPath, "utf8");
visitHtml = replaceBetween(visitHtml, "<!-- HOURS_LIST:START -->", "<!-- HOURS_LIST:END -->", hoursListHtml(), "hours list");
writeFileSync(visitPath, visitHtml);

// Stripe deposit placeholder: enable only when a real URL is set in content.json
const cateringPath = join(distDir, "catering.html");
let cateringHtml = readFileSync(cateringPath, "utf8");
if (content.stripeDepositUrl) {
  cateringHtml = cateringHtml
    .replace('href="#" aria-disabled="true" data-stripe-deposit', `href="${esc(content.stripeDepositUrl)}" data-stripe-deposit`)
    .replace("Deposit link coming soon", "Pay a deposit")
    .replaceAll('class="btn btn-outline btn-disabled"', 'class="btn btn-outline"');
  writeFileSync(cateringPath, cateringHtml);
}

// ---- Validation ----
const errors = [];
const warnings = [];
function check(cond, message) {
  if (!cond) errors.push(message);
}

const distMenu = readFileSync(menuPath, "utf8");
const distIndex = readFileSync(indexPath, "utf8");
const distVisit = readFileSync(visitPath, "utf8");
const distCatering = readFileSync(cateringPath, "utf8");

for (const group of content.menuGroups) {
  for (const section of group.sections) {
    for (const item of section.items) {
      check(distMenu.includes(esc(item.name)), `Menu item missing from dist/menu.html: ${item.name}`);
      check(distMenu.includes(esc(item.price)), `Menu price missing from dist/menu.html: ${item.name} ${item.price}`);
    }
  }
}
for (const item of content.specials ?? []) {
  check(distIndex.includes(esc(item.name)), `Special missing from dist/index.html: ${item.name}`);
}
for (const h of content.hours) {
  check(distVisit.includes(`data-day="${h.day}"`), `Hours missing for ${h.day}`);
}
check(distCatering.includes('data-netlify="true"'), "Catering form missing data-netlify");
check(distCatering.includes('name="catering-party-inquiry"'), "Catering form name missing");
check(distCatering.includes("data-stripe-deposit"), "Stripe deposit placeholder missing");

for (const page of ["index.html", "menu.html", "catering.html", "visit.html"]) {
  const html = readFileSync(join(distDir, page), "utf8");
  check(html.includes('<meta name="robots" content="noindex">'), `${page} missing noindex (demo mode)`);
  check(html.includes('property="og:image"'), `${page} missing og:image`);
  check(html.includes("summary_large_image"), `${page} missing twitter large-image card`);
  // JSON-LD parse where present
  for (const match of html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) {
    try {
      const data = JSON.parse(match[1]);
      check(data["@type"] === "Restaurant", `${page} JSON-LD is not a Restaurant`);
      check(Boolean(data.hasMenu), `${page} JSON-LD missing hasMenu`);
      check(Boolean(data.servesCuisine), `${page} JSON-LD missing servesCuisine`);
      check(Boolean(data.openingHoursSpecification), `${page} JSON-LD missing openingHoursSpecification`);
    } catch (err) {
      errors.push(`${page} JSON-LD does not parse: ${err.message}`);
    }
  }
}

for (const required of ["og.png", "favicon.ico", "favicon.svg", "apple-touch-icon.png", "robots.txt", "sitemap.xml"]) {
  check(existsSync(join(distDir, required)), `Missing dist file: ${required}`);
}
const robots = readFileSync(join(distDir, "robots.txt"), "utf8");
check(/Disallow:\s*\//.test(robots), "robots.txt should Disallow all in demo mode");

const bannedCopy = [/guarantee/i, /money-?back/i, /free trial/i];
for (const file of walk(distDir)) {
  if (!/\.(html|css|js)$/.test(file)) continue;
  const text = readFileSync(file, "utf8");
  for (const pattern of bannedCopy) {
    check(!pattern.test(text), `Banned wording ${pattern} found in ${relative(root, file)}`);
  }
  // No orange/rust palette tokens in CSS
  if (file.endsWith("styles.css")) {
    check(!/#(?:e67|d354|ff7f|ff8c|a0522d|b7410e|cc5500)/i.test(text), "styles.css contains an orange/rust hex token");
    check(!/\borange\b|\brust\b/i.test(text), "styles.css contains the word orange/rust");
  }
}

if (!content.stripeDepositUrl) warnings.push("stripeDepositUrl is empty — deposit button stays a placeholder (expected until owner provides the Stripe link).");

const fileCount = walk(distDir).length;
console.log(`Built ${fileCount} files into dist/`);
if (warnings.length) for (const w of warnings) console.log(`Warning: ${w}`);
if (errors.length) {
  for (const e of errors) console.error(`Error: ${e}`);
  process.exit(1);
}
console.log("Validation passed: menu, specials, hours, JSON-LD, OG/Twitter cards, noindex demo mode, Netlify form, and required files.");
console.log(`Relative path check: dist files under ${relative(process.cwd(), distDir) || "dist"}`);
void sep;
