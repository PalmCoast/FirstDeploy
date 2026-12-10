// Writes static pages:
//   site/ai-receptionist/index.html
//   site/ai-receptionist/<industry>/<city>/index.html
//   site/demos/<industry>/index.html
// and refreshes the matching block in site/sitemap.xml.
// Run: node scripts/build-receptionist-pages.mjs
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { CITIES, INDUSTRIES, canonicalUrl, pagePath } from "./receptionist-copy.mjs";
import { EXAMPLE_BY_ID } from "../functions-src/deploy/examples.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const site = join(root, "site");
const OG = "https://firstdeploy.ai/deploy/og-deploy.png";
const LASTMOD = "2026-12-10";

const esc = (value) =>
  String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

const CSS = `
:root{--ink:#0b1f4d;--blue:#1f6bff;--lime:#8be11f;--line:#d9e2f0;--mute:#50617a;--panel:#f5f9ff}
*{box-sizing:border-box}
html,body{margin:0;max-width:100%;overflow-x:hidden}
body{font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;background:#fff;color:var(--ink)}
.wrap{max-width:880px;margin:0 auto;padding:0 1rem 3rem}
.site-head{max-width:880px;margin:0 auto;padding:1rem;display:flex;justify-content:space-between;align-items:center;gap:.8rem;flex-wrap:wrap}
.logo{display:block;height:52px;width:auto;max-width:100%}
.site-head nav{display:flex;gap:1rem;flex-wrap:wrap}
.site-head nav a{color:var(--mute);text-decoration:none}
h1{font-size:2.15rem;line-height:1.15;margin:.35rem 0 .7rem;overflow-wrap:anywhere}
h2{font-size:1.35rem;margin:1.4rem 0 .5rem}
p,li{color:#33475f;line-height:1.6}
a{color:var(--blue)}
.banner,.card{background:var(--panel);border:1px solid var(--line);border-radius:14px;padding:1rem 1.1rem;margin:1rem 0}
.banner strong{color:var(--ink)}
.cta{display:inline-block;background:var(--lime);color:var(--ink);font-weight:700;text-decoration:none;border-radius:10px;padding:.75rem 1.1rem;margin:.3rem 0}
.cta:hover{filter:brightness(.96)}
.links{display:flex;flex-wrap:wrap;gap:.45rem;margin:.4rem 0 0;padding:0;list-style:none}
.links a,.cities a{display:inline-block;border:1px solid var(--line);background:#fff;border-radius:999px;padding:.3rem .7rem;text-decoration:none;color:var(--ink);overflow-wrap:anywhere}
.cities{display:grid;grid-template-columns:repeat(auto-fill,minmax(11.5rem,1fr));gap:.45rem;margin:.5rem 0 1rem;padding:0;list-style:none}
.faq h3{font-size:1.02rem;color:var(--ink);margin:0;padding-top:.85rem;border-top:1px solid var(--line)}
.faq p{margin:.35rem 0 .85rem}
footer{border-top:1px solid var(--line);margin-top:2rem;padding:1.2rem 1rem 2rem;color:var(--mute);font-size:.9rem}
footer nav{display:flex;gap:.9rem 1.2rem;flex-wrap:wrap;justify-content:center}
footer .fine{text-align:center;margin:0 0 .4rem}
dl{display:grid;grid-template-columns:8.5rem 1fr;gap:.35rem .8rem;margin:.4rem 0}
dt{font-weight:700;color:var(--ink)}
dd{margin:0;overflow-wrap:anywhere}
@media (max-width:640px){
  h1{font-size:1.65rem}
  .logo{height:42px}
  dl{grid-template-columns:1fr}
  .site-head{align-items:flex-start}
}
`;

function head({ title, description, canonical, jsonLd }) {
  const ld = JSON.stringify(jsonLd).replace(/</g, "\\u003c");
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
<link rel="canonical" href="${esc(canonical)}">
<link rel="icon" href="/deploy/favicon.svg" type="image/svg+xml">
<meta property="og:type" content="website">
<meta property="og:site_name" content="Deploy in 2 Minutes">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:url" content="${esc(canonical)}">
<meta property="og:image" content="${OG}">
<meta property="og:image:type" content="image/png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="Deploy in 2 Minutes — Always open. Even when you're closed.">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${esc(title)}">
<meta name="twitter:description" content="${esc(description)}">
<meta name="twitter:image" content="${OG}">
<meta name="twitter:image:alt" content="Deploy in 2 Minutes — Always open. Even when you're closed.">
<script type="application/ld+json">${ld}</script>
<style>${CSS}</style>
</head>`;
}

function header() {
  return `<body>
<header class="site-head">
<a href="/" aria-label="First Deploy home"><img class="logo" src="/deploy/logo.svg" alt="Deploy in 2 Minutes" width="360" height="120"></a>
<nav>
<a href="/ai-receptionist/">By city</a>
<a href="/deploy/">Deploy</a>
<a href="/demos/plumber/">Examples</a>
</nav>
</header>`;
}

function footer() {
  return `<footer>
<p class="fine">First Deploy · Palm Coast, FL · AgentHive Inc</p>
<nav>
<a href="/ai-receptionist/">AI receptionist by city</a>
<a href="/deploy/">Deploy in 2 Minutes</a>
<a href="/">Home</a>
<a href="/privacy">Privacy</a>
<a href="/terms">Terms</a>
</nav>
</footer>
</body>
</html>`;
}

function faqBlock(faqs) {
  const visible = faqs
    .map((item) => `<h3>${esc(item.q)}</h3>\n<p>${esc(item.a)}</p>`)
    .join("\n");
  return `<section id="faq" class="faq">\n<h2>Common questions</h2>\n${visible}\n</section>`;
}

function faqLd(faqs) {
  return {
    "@type": "FAQPage",
    mainEntity: faqs.map((item) => ({
      "@type": "Question",
      name: item.q,
      acceptedAnswer: { "@type": "Answer", text: item.a },
    })),
  };
}

function write(rel, html) {
  const path = join(site, rel);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, html);
}

function cityPage(industry, city, cityIndex) {
  const faqs = industry.faqs(city);
  const canonical = canonicalUrl(industry, city);
  const title = industry.title(city);
  const description = industry.description(city);
  const angle = industry.angles[cityIndex % industry.angles.length];
  const body = industry.body.join(" ");
  const prev = CITIES[(cityIndex + CITIES.length - 1) % CITIES.length];
  const next = CITIES[(cityIndex + 1) % CITIES.length];
  const siblings = INDUSTRIES.filter((item) => item.slug !== industry.slug);
  const jsonLd = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "WebPage",
        url: canonical,
        name: title,
        description,
        isPartOf: { "@id": "https://firstdeploy.ai/#website" },
        primaryImageOfPage: { "@type": "ImageObject", url: OG, width: 1200, height: 630 },
        inLanguage: "en-US",
      },
      faqLd(faqs),
    ],
  };
  const html = `${head({ title, description, canonical, jsonLd })}
${header()}
<main class="wrap">
<p class="banner"><strong>For a real ${esc(industry.titleNoun)} website.</strong> The chat example linked below is a fictional business. It does not call, text, or email anyone.</p>
<h1>${esc(industry.h1(city))}</h1>
<p>${esc(industry.lead)}</p>
<p>${esc(city.note)}</p>
<p>${esc(body)}</p>
<p>${esc(angle)} In ${esc(city.name)}, that is the after-hours job: answer what the site already says, and take a message for the rest.</p>
<p>Deploy in 2 Minutes reads the website you already have and shows a chat assistant in about 2 minutes. Keep It is $49 to set up and $29 a month. It is built by AgentHive Inc in Palm Coast, Florida, the team behind 70+ live AI apps.</p>
<p><a class="cta" href="/deploy">Paste your website. Live in about 2 minutes.</a></p>
<p><a href="/demos/${esc(industry.demoId)}/">Try the example ${esc(industry.name)} assistant (${esc(industry.demoName)})</a></p>
${faqBlock(faqs)}
<h2>Nearby pages</h2>
<ul class="links">
<li><a href="${esc(pagePath(industry, prev))}">${esc(industry.name)} in ${esc(prev.name)}</a></li>
<li><a href="${esc(pagePath(industry, next))}">${esc(industry.name)} in ${esc(next.name)}</a></li>
${siblings.map((item) => `<li><a href="${esc(pagePath(item, city))}">${esc(item.name)} in ${esc(city.name)}</a></li>`).join("\n")}
<li><a href="/ai-receptionist/">All industries and cities</a></li>
</ul>
</main>
${footer()}`;
  write(join("ai-receptionist", industry.slug, city.slug, "index.html"), html);
  return canonical;
}

function indexPage() {
  const title = "AI receptionist pages by industry and city | Deploy in 2 Minutes";
  const description = "After-hours website chat for plumbers, dental offices, med spas, HVAC shops, law offices, and auto repair, in Palm Coast and other US cities. Paste your site and see it in about 2 minutes.";
  const canonical = "https://firstdeploy.ai/ai-receptionist/";
  const faqs = [
    {
      q: "What is on these pages?",
      a: "Each page is about after-hours questions for one industry in one city, and how a website chat assistant answers from the business's own site.",
    },
    {
      q: "Are the demo businesses real?",
      a: "No. The six demos are fictional examples. They do not call, text, or email anyone, and they do not use a real business name or a real phone number.",
    },
    {
      q: "How much does the assistant cost?",
      a: "Keep It is $49 to set up and $29 a month. You paste your website address and see a preview in about 2 minutes.",
    },
    {
      q: "Who builds it?",
      a: "AgentHive Inc in Palm Coast, Florida, the team behind 70+ live AI apps.",
    },
  ];
  const jsonLd = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "WebPage",
        url: canonical,
        name: title,
        description,
        isPartOf: { "@id": "https://firstdeploy.ai/#website" },
        primaryImageOfPage: { "@type": "ImageObject", url: OG, width: 1200, height: 630 },
        inLanguage: "en-US",
      },
      {
        "@type": "ItemList",
        itemListElement: INDUSTRIES.map((industry, index) => ({
          "@type": "ListItem",
          position: index + 1,
          name: industry.name,
          url: `https://firstdeploy.ai/demos/${industry.demoId}/`,
        })),
      },
      faqLd(faqs),
    ],
  };
  const groups = INDUSTRIES.map((industry) => {
    const cities = CITIES.map(
      (city) => `<li><a href="${esc(pagePath(industry, city))}">${esc(city.name)}</a></li>`
    ).join("");
    return `<section class="card">
<h2>${esc(industry.name[0].toUpperCase() + industry.name.slice(1))}</h2>
<p>${esc(industry.lead)}</p>
<p><a href="/demos/${esc(industry.demoId)}/">Example ${esc(industry.name)} assistant</a></p>
<ul class="cities">${cities}</ul>
</section>`;
  }).join("\n");
  const html = `${head({ title, description, canonical, jsonLd })}
${header()}
<main class="wrap">
<h1>AI receptionist pages by industry and city</h1>
<p>These pages are for small businesses whose customers write after the door is locked: a plumber, a dental office, a med spa, an HVAC shop, a law office, or an auto repair shop. Florida cities come first, starting with Palm Coast, then other large US metros.</p>
<p>The assistant answers from the website you already have. If the site does not say it, the assistant says so and takes a message. Paste your address and see that on your own pages in about 2 minutes. Keep It is $49 to set up and $29 a month, from AgentHive Inc, the team behind 70+ live AI apps.</p>
<p><a class="cta" href="/deploy">Paste your website. Live in about 2 minutes.</a></p>
${groups}
${faqBlock(faqs)}
</main>
${footer()}`;
  write(join("ai-receptionist", "index.html"), html);
  return canonical;
}

function writeDemo(industry) {
  const kit = EXAMPLE_BY_ID[industry.demoId];
  const title = `Example: ${kit.profile.name} chat assistant | Deploy in 2 Minutes`;
  const description = `${kit.profile.name} is a fictional ${industry.titleNoun}. This example chat answers only from a short made-up profile. It does not call, text, or email anyone.`;
  const canonical = `https://firstdeploy.ai/demos/${industry.demoId}/`;
  const faqs = kit.faqs.map((item) => ({ q: item.q, a: item.a }));
  const jsonLd = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "WebPage",
        url: canonical,
        name: title,
        description,
        isPartOf: { "@id": "https://firstdeploy.ai/#website" },
        primaryImageOfPage: { "@type": "ImageObject", url: OG, width: 1200, height: 630 },
        inLanguage: "en-US",
      },
      faqLd(faqs),
    ],
  };
  const hours = kit.profile.hours.map((line) => `<li>${esc(line)}</li>`).join("");
  const services = kit.profile.services.map((line) => `<li>${esc(line)}</li>`).join("");
  const html = `${head({ title, description, canonical, jsonLd })}
${header()}
<main class="wrap">
<p class="banner"><strong>Example business. Not a real company.</strong> ${esc(kit.profile.name)} is fictional. This chat does not call, text, or email anyone. Nothing you type is sent to a business.</p>
<h1>${esc(kit.profile.name)}</h1>
<p>${esc(kit.profile.tagline)} ${esc(kit.profile.whatTheySell)}</p>
<p>Open the chat button and ask about hours, prices, or a visit. The assistant answers from the short profile on this page. For a real business, paste your own website and see an assistant in about 2 minutes. Keep It is $49 to set up and $29 a month.</p>
<p><a class="cta" href="/deploy">Paste your website. Live in about 2 minutes.</a></p>
<section class="card">
<h2>Example profile</h2>
<dl>
<dt>Hours</dt><dd><ul>${hours}</ul></dd>
<dt>Services</dt><dd><ul>${services}</ul></dd>
<dt>Phone</dt><dd>${esc(kit.profile.contact.phone)} (fictional)</dd>
<dt>Email</dt><dd>${esc(kit.profile.contact.email)} (not a real inbox)</dd>
</dl>
</section>
${faqBlock(faqs)}
<p><a href="/ai-receptionist/${esc(industry.slug)}/palm-coast/">After-hours ${esc(industry.name)} questions in Palm Coast</a></p>
</main>
<footer>
<p class="fine">First Deploy · Palm Coast, FL · AgentHive Inc</p>
<nav>
<a href="/ai-receptionist/">AI receptionist by city</a>
<a href="/deploy/">Deploy in 2 Minutes</a>
<a href="/">Home</a>
<a href="/privacy">Privacy</a>
<a href="/terms">Terms</a>
</nav>
</footer>
<script src="/assets/deploy-widget.js" data-deploy-id="${esc(industry.demoId)}" data-endpoint="/api/deploy/demo-chat" data-kit-endpoint="/api/deploy/demo-kit/${esc(industry.demoId)}" async></script>
<script>
window.addEventListener("load", function () {
  var tries = 0;
  var timer = setInterval(function () {
    if (window.__fdChat && window.__fdChat.open) { window.__fdChat.open(); clearInterval(timer); }
    if (++tries > 30) clearInterval(timer);
  }, 100);
});
</script>
</body>
</html>`;
  write(join("demos", industry.demoId, "index.html"), html);
  return canonical;
}

const urls = [indexPage()];
for (const industry of INDUSTRIES) {
  CITIES.forEach((city, index) => urls.push(cityPage(industry, city, index)));
  urls.push(writeDemo(industry));
}

const sitemapPath = join(site, "sitemap.xml");
let sitemap = readFileSync(sitemapPath, "utf8");
const block = `<!-- ai-receptionist -->\n${urls
  .map((url) => `  <url><loc>${url}</loc><lastmod>${LASTMOD}</lastmod></url>`)
  .join("\n")}\n  <!-- /ai-receptionist -->`;
if (sitemap.includes("<!-- ai-receptionist -->")) {
  sitemap = sitemap.replace(/<!-- ai-receptionist -->[\s\S]*?<!-- \/ai-receptionist -->/, block);
} else {
  sitemap = sitemap.replace("</urlset>", `${block}\n</urlset>`);
}
writeFileSync(sitemapPath, sitemap);
console.log(`wrote ${urls.length} pages (${INDUSTRIES.length} industries x ${CITIES.length} cities, plus index and demos)`);
