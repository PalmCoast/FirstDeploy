// Round-10 screenshots: landing (hero / preview-ready / plans) and paid
// success page at 1440 and 390 widths. Serves site/ locally and stubs the
// deploy APIs with a sample kit + paid checkout-status payload, so the
// screenshots need no network secrets. Usage: node scripts/screenshot-pages.mjs
import { createServer } from "node:http";
import { readFileSync, existsSync, mkdirSync } from "node:fs";
import { join, extname, resolve } from "node:path";
import { chromium } from "playwright-core";

const ROOT = resolve("site");
const OUT = resolve("deploy-test-results/screenshots");
mkdirSync(OUT, { recursive: true });

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".json": "application/json",
  ".ico": "image/x-icon",
};

const server = createServer((req, res) => {
  const url = new URL(req.url, "http://127.0.0.1");
  let path = decodeURIComponent(url.pathname);
  if (path.endsWith("/")) path += "index.html";
  const file = join(ROOT, path);
  if (!file.startsWith(ROOT) || !existsSync(file)) {
    res.writeHead(404).end("not found");
    return;
  }
  res.writeHead(200, { "content-type": MIME[extname(file)] || "application/octet-stream" });
  res.end(readFileSync(file));
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${server.address().port}`;

const SAMPLE_KIT = {
  id: "dk_shottest123",
  version: 9,
  profile: {
    name: "Palm Coast Sample Salon",
    whatTheySell: "Haircuts, color, and smoothing services in Palm Coast.",
    services: ["Women's haircut & style $75+", "Men's haircut & style $30+", "Full Natural Hair color"],
  },
  faqs: [{ q: "What are your hours?", a: "Tue–Sat, 9–5." }],
  unknowns: ["Gift cards"],
  demoQuestions: ["What are your hours?", "Do you offer smoothing treatments?"],
  business: { name: "Palm Coast Sample Salon" },
};

async function stubApis(page) {
  await page.route("**/api/deploy/generate", (route) =>
    route.fulfill({ status: 202, contentType: "application/json", body: JSON.stringify({ jobId: "job_shot1", status: "queued" }) })
  );
  await page.route("**/api/deploy/status/**", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ status: "done", id: SAMPLE_KIT.id, kit: SAMPLE_KIT, previewUrl: `/deploy/preview/${SAMPLE_KIT.id}` }),
    })
  );
  await page.route("**/api/deploy/chat", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ answer: "We're open Tue–Sat, 9–5.", source: "faq" }) })
  );
  await page.route("**/api/deploy/checkout-status**", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        ok: true,
        paid: true,
        plan: "keep_it",
        kitId: SAMPLE_KIT.id,
        accountId: null,
        businessName: "Palm Coast Sample Salon",
        embedSnippet: `<script src="${base}/assets/deploy-widget.js" data-deploy-id="${SAMPLE_KIT.id}" async></scr` + "ipt>",
        downloadUrl: `${base}/api/deploy/download/${SAMPLE_KIT.id}?session_id=cs_test_shot`,
        previewUrl: `${base}/deploy/preview/${SAMPLE_KIT.id}`,
        customer: "cus_shot",
        subscription: "sub_shot",
      }),
    })
  );
}

const browser = await chromium.launch({ executablePath: "/usr/bin/google-chrome", args: ["--no-sandbox"] });
let failures = 0;
const check = (label, ok, extra = "") => {
  console.log(`${ok ? "PASS" : "FAIL"} ${label} ${extra}`);
  if (!ok) failures += 1;
};

async function landingShots(width, height, suffix) {
  const page = await browser.newPage({ viewport: { width, height } });
  await stubApis(page);
  await page.goto(`${base}/deploy/`, { waitUntil: "networkidle" });
  await page.screenshot({ path: join(OUT, `landing-hero-${suffix}.png`) });
  const overflow0 = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  check(`landing hero ${suffix} no horizontal overflow`, overflow0 <= 1, `(overflow ${overflow0}px)`);

  await page.fill("#business-url", "https://example-salon.test");
  await page.click("#run-btn");
  await page.waitForSelector("#preview:not([hidden])", { timeout: 15000 });
  await page.waitForTimeout(600);
  await page.evaluate(() => document.getElementById("preview").scrollIntoView());
  await page.waitForTimeout(300);
  await page.screenshot({ path: join(OUT, `landing-preview-${suffix}.png`) });

  await page.evaluate(() => document.getElementById("plans").scrollIntoView());
  await page.waitForTimeout(300);
  await page.screenshot({ path: join(OUT, `landing-plans-${suffix}.png`) });
  const overflow1 = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  check(`landing plans ${suffix} no horizontal overflow`, overflow1 <= 1, `(overflow ${overflow1}px)`);
  await page.close();
}

async function successShots(width, height, suffix) {
  const page = await browser.newPage({ viewport: { width, height } });
  await stubApis(page);
  await page.goto(`${base}/deploy/success/?session_id=cs_test_shot`, { waitUntil: "networkidle" });
  await page.waitForSelector("#state-paid:not([hidden])", { timeout: 15000 });
  await page.waitForTimeout(400);
  await page.screenshot({ path: join(OUT, `success-paid-${suffix}.png`), fullPage: true });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  check(`success ${suffix} no horizontal overflow`, overflow <= 1, `(overflow ${overflow}px)`);
  const embed = await page.textContent("#embed-code");
  check(`success ${suffix} shows embed snippet`, (embed || "").includes("data-deploy-id="));
  await page.close();
}

await landingShots(1440, 900, "1440");
await landingShots(390, 844, "390");
await successShots(1440, 900, "1440");
await successShots(390, 844, "390");

await browser.close();
server.close();
console.log(failures ? `DONE with ${failures} failure(s)` : "DONE all checks passed");
process.exit(failures ? 1 : 0);
