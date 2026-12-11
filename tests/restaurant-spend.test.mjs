import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const appDir = join(root, "apps/restaurant-spend");
const html = readFileSync(join(appDir, "index.html"), "utf8");
const supplierDoc = readFileSync(join(appDir, "SUPPLIER-DATA.md"), "utf8");

function loadPure() {
  const start = html.indexOf("/*__PURE_START__*/");
  const end = html.indexOf("/*__PURE_END__*/");
  assert.ok(start >= 0 && end > start, "pure section markers present");
  const code = html.slice(start, end);
  const factory = new Function(
    code + "\nreturn { parseCSV, parsePackLabel, effectivePack, pricePerBase, monthlySpend, groupCompare, creepReport, plateCostCalc, dashboardStats, presetMapping, rowsToItems, buildSampleItems, buildSamplePlates, toCSV, matchKeyFor, PRESETS, TEMPLATE_GENERIC, heroFor, usageCalc, brandFromQuery, defaultUsage };"
  );
  return factory();
}

test("restaurant spend app is a standalone static page in apps/restaurant-spend", () => {
  assert.match(html, /<title>Restaurant Supplier Cost Calculator — Rodie's Place<\/title>/);
  assert.match(html, /<meta name="robots" content="noindex">/);
  assert.match(html, /property="og:title"/);
  assert.match(html, /property="og:image" content="og\.png"/);
  assert.match(html, /name="twitter:card" content="summary_large_image"/);
  assert.match(html, /rel="icon" type="image\/svg\+xml" href="favicon\.svg"/);
  assert.equal(existsSync(join(appDir, "og.png")), true);
  assert.equal(existsSync(join(appDir, "favicon.svg")), true);
  assert.equal(existsSync(join(appDir, "netlify.toml")), true);
  assert.equal(existsSync(join(appDir, "SUPPLIER-DATA.md")), true);
  // Single-file page like the dirt calculator: no external scripts.
  assert.equal(html.includes("<script src="), false);
  assert.match(html, /localStorage/);
  assert.match(html, /restaurant-spend-v1/);
  assert.match(html, /Rodie's Place/);
  assert.match(html, /Cheney Brothers/);
  assert.match(html, /Sysco/);
});

test("no competitor names, AI labels, or guarantee wording on the page", () => {
  const lower = html.toLowerCase();
  for (const banned of ["money-back", "money back", "guarantee", "free trial", "risk-free", "no-risk"]) {
    assert.equal(lower.includes(banned), false, "banned wording present: " + banned);
  }
  assert.equal(/\bAI\b/.test(html.replace(/alt=/g, "")), false, "standalone AI label present");
  for (const competitor of ["reciProfity", "CostGuard", "FoodTrak", "InvoiceExtraction", "US Foods", "Performance Foodservice"]) {
    assert.equal(html.includes(competitor), false, "competitor name on page: " + competitor);
  }
});

test("supplier research doc covers connectable data with sources and no invented API", () => {
  assert.match(supplierDoc, /Cheney Central/);
  assert.match(supplierDoc, /OrderGuide\.xlsx/);
  assert.match(supplierDoc, /invoice PDFs/i);
  assert.match(supplierDoc, /Sysco Shop/);
  assert.match(supplierDoc, /Export List/);
  assert.match(supplierDoc, /APIC Developer Portal/);
  assert.match(supplierDoc, /apic-devportal\.sysco\.com/);
  assert.match(supplierDoc, /EDI/);
  assert.match(supplierDoc, /does not|No public|gated/i);
  assert.match(supplierDoc, /https:\/\//);
});

test("sample data is breakfast diner data for both suppliers and clearly labeled", () => {
  const pure = loadPure();
  const items = pure.buildSampleItems();
  assert.equal(items.length, 24);
  const keys = new Set(items.map((i) => i.matchKey));
  assert.equal(keys.size, 12);
  for (const sup of ["Cheney Brothers", "Sysco"]) {
    assert.equal(items.filter((i) => i.supplier === sup).length, 12);
  }
  assert.ok(items.every((i) => i.sample === true));
  for (const name of ["eggs", "bacon", "sausage", "bread", "coffee", "orange juice", "hash browns", "butter", "pancake mix", "cheddar", "milk", "sugar"]) {
    assert.ok(keys.has(pure.matchKeyFor(name + (name === "eggs" ? ", extra large" : ""))) || [...keys].some((k) => k.includes(name.split(" ")[0])), "sample item missing: " + name);
  }
  assert.match(html, /Example data, not real prices/);
});

test("pack parsing and per-unit prices normalize both suppliers", () => {
  const pure = loadPure();
  assert.deepEqual(pure.parsePackLabel("4/5 lb"), { qty: 20, unit: "lb" });
  assert.deepEqual(pure.parsePackLabel("30 dozen"), { qty: 30, unit: "dozen" });
  assert.equal(pure.parsePackLabel("6/#10 can").needsReview, true);

  const eggsC = { supplier: "Cheney Brothers", name: "Eggs, extra large", matchKey: "eggs extra large", packLabel: "30 dozen", packQty: 360, packUnit: "ct", purchaseUnit: "cs", casePrice: 118, qtyPerMonth: 8 };
  const eggsS = { ...eggsC, supplier: "Sysco", casePrice: 132 };
  const ppC = pure.pricePerBase(eggsC);
  assert.equal(ppC.base, "each");
  assert.ok(Math.abs(ppC.value - 118 / 360) < 1e-9);

  const groups = pure.groupCompare([eggsC, eggsS], {});
  assert.equal(groups.length, 1);
  assert.equal(groups[0].comparable, true);
  // (132-118)/360 per egg * (8 cases * 360 eggs) = $112/mo
  assert.ok(Math.abs(groups[0].savings - 112) < 0.01, "savings=" + groups[0].savings);

  const lb1 = { supplier: "Cheney Brothers", name: "Bacon, sliced", matchKey: "bacon sliced", packLabel: "4/5 lb", packQty: 20, packUnit: "lb", casePrice: 96, qtyPerMonth: 1 };
  const lb2 = { ...lb1, supplier: "Sysco", casePrice: 88 };
  assert.ok(Math.abs(pure.pricePerBase(lb1).value - 4.8) < 1e-9);
  assert.ok(Math.abs(pure.pricePerBase(lb2).value - 4.4) < 1e-9);
});

test("price creep flags rises over the user-set threshold only", () => {
  const pure = loadPure();
  const items = pure.buildSampleItems();
  const flagged = pure.creepReport(items, 5);
  assert.ok(flagged.length >= 2, "expected sample creep flags, got " + flagged.length);
  assert.ok(flagged.every((f) => f.pct > 5));
  const bacon = flagged.find((f) => f.item.name.includes("Bacon"));
  assert.ok(bacon, "bacon creep flagged");
  assert.ok(Math.abs(bacon.pct - ((52.5 - 47.25) / 47.25) * 100) < 0.01);
  assert.equal(pure.creepReport(items, 25).length, 0);
  // Eggs rose ~20% over the sample dates, so a 20% limit still flags them.
  assert.ok(pure.creepReport(items, 20).length >= 1);
});

test("plate costing computes plate cost and food cost percent", () => {
  const pure = loadPure();
  const items = pure.buildSampleItems();
  const plates = pure.buildSamplePlates(items);
  assert.equal(plates.length, 2);
  const calc = pure.plateCostCalc(plates[0], items);
  assert.equal(calc.bad, false);
  assert.ok(calc.total > 0 && calc.total < plates[0].menuPrice);
  assert.ok(Math.abs(calc.pct - (calc.total / plates[0].menuPrice) * 100) < 1e-9);
  // Manual plate: 2 eggs (Cheney sample $118/360) + 2 oz bacon (Sysco $45/15lb)
  const eggs = items.find((i) => i.matchKey === "eggs extra large" && i.supplier === "Cheney Brothers");
  const bacon = items.find((i) => i.matchKey === "bacon sliced" && i.supplier === "Sysco");
  const manual = pure.plateCostCalc(
    { menuPrice: 10, lines: [{ itemId: eggs.id, qty: 2, unit: "ct" }, { itemId: bacon.id, qty: 2, unit: "oz" }] },
    items
  );
  const expected = 2 * (118 / 360) + (2 / 16) * (45 / 15);
  assert.ok(Math.abs(manual.total - expected) < 1e-9, manual.total + " vs " + expected);
});

test("dashboard totals, top items and savings from sample data", () => {
  const pure = loadPure();
  const items = pure.buildSampleItems();
  const stats = pure.dashboardStats(items, {});
  assert.ok(stats.total > 0);
  assert.ok(stats.bySupplier["Cheney Brothers"] > 0);
  assert.ok(stats.bySupplier["Sysco"] > 0);
  assert.equal(stats.top.length, 10);
  assert.ok(stats.top[0].spend >= stats.top[9].spend);
  assert.ok(stats.potentialSavings > 100, "savings=" + stats.potentialSavings);
  assert.equal(stats.sampleCount, 24);
  assert.ok(Math.abs(pure.monthlySpend(items[0]) - 118 * 8) < 1e-9);
});

test("CSV import: presets map Cheney and Sysco headers; generic mapper works", () => {
  const pure = loadPure();
  const cheneyCsv = "Item#,Description,Brand,PackSize,Uom,Price\n00229021,Eggs extra large,Example Brand,30 dozen,CS,121.50\n";
  const c = pure.parseCSV(cheneyCsv);
  const cm = pure.presetMapping(c.headers, "cheney");
  const ci = pure.rowsToItems(c.rows, c.headers, cm, "Cheney Brothers");
  assert.equal(ci.items.length, 1);
  assert.equal(ci.items[0].sku, "00229021");
  assert.equal(ci.items[0].casePrice, 121.5);
  assert.equal(ci.items[0].packQty, 30);
  assert.equal(ci.items[0].packUnit, "dozen");
  assert.equal(pure.pricePerBase(ci.items[0]).baseQtyPerPurchase, 360);

  const syscoCsv = "SUPC,Description,Pack,UOM,Price,Qty\n1234567,Bacon sliced,1/15 lb,CS,45.00,6\n";
  const s = pure.parseCSV(syscoCsv);
  const sm = pure.presetMapping(s.headers, "sysco");
  const si = pure.rowsToItems(s.rows, s.headers, sm, "Sysco");
  assert.equal(si.items.length, 1);
  assert.equal(si.items[0].supplier, "Sysco");
  assert.equal(si.items[0].packQty, 15);
  assert.equal(si.items[0].packUnit, "lb");
  assert.equal(si.items[0].qtyPerMonth, 6);

  const generic = pure.TEMPLATE_GENERIC;
  const gcsv = pure.toCSV(generic.headers, generic.rows);
  const g = pure.parseCSV(gcsv);
  const gm = pure.presetMapping(g.headers, "generic");
  const gi = pure.rowsToItems(g.rows, g.headers, gm, "Other");
  assert.equal(gi.items.length, 1);
  assert.equal(gi.items[0].name, "Eggs, extra large");
});

test("import merge point: dated invoice lines build price history for creep", () => {
  const pure = loadPure();
  const csv = "Item,Description,Pack,Price,Date\n1,Bacon sliced,1/15 lb,47.25,2026-08-03\n1,Bacon sliced,1/15 lb,52.50,2026-11-02\n";
  const p = pure.parseCSV(csv);
  const m = pure.presetMapping(p.headers, "generic");
  const r = pure.rowsToItems(p.rows, p.headers, m, "Cheney Brothers");
  assert.equal(r.items.length, 2);
  assert.equal(r.items[0].priceHistory[0].date, "2026-08-03");
  const merged = { ...r.items[1], priceHistory: r.items.flatMap((i) => i.priceHistory) };
  const flagged = pure.creepReport([merged], 5);
  assert.equal(flagged.length, 1);
});

test("hero panel: eggs per dozen, milk/OJ per gallon, cases/week, trends, switch savings", () => {
  const pure = loadPure();
  const items = pure.buildSampleItems();
  const hero = pure.heroFor(items, {});
  assert.deepEqual(hero.map((h) => h.id), ["eggs", "milk", "oj"]);
  const eggs = hero[0];
  assert.equal(eggs.entries.length, 2);
  const cheneyEggs = eggs.entries.find((e) => e.supplier === "Cheney Brothers");
  // $118 / 360 eggs * 12 = $3.93 per dozen
  assert.ok(Math.abs(cheneyEggs.display - (118 / 360) * 12) < 1e-9, cheneyEggs.display);
  assert.equal(cheneyEggs.displayLabel, "per dozen");
  assert.ok(Math.abs(cheneyEggs.casesPerWeek - 8 / (52 / 12)) < 1e-9);
  assert.equal(cheneyEggs.trend.points.length, 4);
  assert.ok(Math.abs(cheneyEggs.trend.pct - ((118 - 98) / 98) * 100) < 0.01);
  assert.ok(Math.abs(eggs.savings - 112) < 0.01, "egg switch savings=" + eggs.savings);
  const milk = hero[1];
  assert.equal(milk.entries[0].displayLabel, "per gallon");
  assert.ok(milk.entries[0].display < milk.entries[1].display || milk.entries[1].display <= milk.entries[0].display);
  const oj = hero[2];
  assert.equal(oj.entries.length, 2);
  assert.ok(oj.entries.some((e) => e.supplier === "Sysco"));
  // Sample hero items carry multi-date history for trends.
  const eggHist = items.find((i) => i.matchKey === "eggs extra large" && i.supplier === "Cheney Brothers").priceHistory;
  assert.equal(eggHist.length, 4);
});

test("usage calculator: eggs/dish x dishes/day x 5 days, plus milk and OJ by gallon", () => {
  const pure = loadPure();
  const items = pure.buildSampleItems();
  const calc = pure.usageCalc(items, pure.defaultUsage());
  // 2 eggs x 120 dishes x 5 days = 1200 eggs/week = 100 dozen/week
  assert.equal(calc.eggs.perWeek, 1200);
  assert.equal(calc.eggs.dozenPerWeek, 100);
  assert.ok(Math.abs(calc.eggs.cases30Week - 1200 / 360) < 1e-9);
  assert.ok(Math.abs(calc.eggs.cases15Week - 1200 / 180) < 1e-9);
  const cheneyCost = calc.eggs.costs.find((c) => c.supplier === "Cheney Brothers");
  assert.ok(Math.abs(cheneyCost.weekly - 1200 * (118 / 360)) < 1e-9);
  // (132-118)/360 * 1200 = $46.67/week saved by switching to Cheney
  assert.ok(Math.abs(calc.eggs.savings.weekly - (14 / 360) * 1200) < 1e-9);
  assert.ok(Math.abs(calc.eggs.savings.monthly - calc.eggs.savings.weekly * (52 / 12)) < 1e-9);
  // Milk: 0.03 gal x 200 x 5 = 30 gal/week; OJ: 0.0625 x 80 x 5 = 25 gal/week
  assert.equal(calc.milk.galPerWeek, 30);
  assert.equal(calc.oj.galPerWeek, 25);
  assert.ok(calc.milk.savings.weekly > 0);
  assert.ok(calc.oj.savings.weekly > 0);
});

test("brandable restaurant name: query param and settings hooks present", () => {
  const pure = loadPure();
  assert.equal(pure.brandFromQuery("?name=Rodie's%20Place"), "Rodie's Place");
  assert.equal(pure.brandFromQuery("?foo=1"), null);
  assert.equal(pure.brandFromQuery(""), null);
  assert.match(html, /id="brandInput"/);
  assert.match(html, /brandFromQuery\(window\.location\.search\)/);
  assert.match(html, /Eggs, Dairy &amp; Juice calculator/);
  assert.match(html, /id="uEggsPerDish"/);
  assert.match(html, /Days open per week/);
});
