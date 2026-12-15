import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const html = readFileSync(join(root, "site/dirt-price-calculator/index.html"), "utf8");

test("dirt price calculator is one static page with sample prices in CONFIG", () => {
  assert.match(html, /<title>Dirt Price Calculator<\/title>/);
  assert.equal(html.includes("<script src="), false);
  assert.equal(html.includes("<link rel="), false);
  assert.match(html, /const CONFIG = \{/);
  assert.match(html, /Our truck \(delivered\)/);
  assert.match(html, /Your truck \(you pick up\)/);
  assert.match(html, /Good \(screened topsoil\)/);
  assert.match(html, /Middle \(sandy fill\)/);
  assert.match(html, /Cheap \(clay\/rock fill\)/);
  assert.match(html, /yardsPerLoad: 18/);
  assert.match(html, /roadFactor: 1\.25/);
  assert.match(html, /mileagePerMile: 3\.5/);
  assert.match(html, /loadFee: 75/);
  assert.match(html, /loadFee: 40/);
  assert.match(html, /price: 450/);
  assert.match(html, /price: 250/);
  assert.match(html, /price: 120/);
  assert.match(html, /function haversineMiles/);
  assert.match(html, /https:\/\/www\.google\.com\/maps\/dir\/\?api=1&origin=/);
  assert.match(html, /All prices on this page are sample data/);
  assert.match(html, /If you haul it yourself you'd pay/);
  assert.match(html, /Copy quote/);

  const pits = [...html.matchAll(/name: "Pit (\d+) - ([^"]+)"/g)];
  assert.deepEqual(
    pits.map((match) => match[2]),
    [
      "Ocala",
      "Leesburg",
      "Clermont",
      "Sanford",
      "DeLand",
      "Kissimmee",
      "Lakeland",
      "Haines City",
      "Bartow",
      "Titusville",
    ],
  );

  const cities = [...html.matchAll(/\{\s*name: "([^"]+)",\s*zip: "(\d{5})"/g)].map((match) => match[1]);
  assert.deepEqual(cities, [
    "Orlando",
    "Winter Park",
    "Apopka",
    "Daytona Beach",
    "Palm Coast",
    "Melbourne",
    "Tampa",
    "Brandon",
    "Plant City",
    "The Villages",
    "Gainesville",
    "Lake Wales",
    "Winter Haven",
    "Deltona",
    "St. Cloud",
    "Poinciana",
    "Mount Dora",
    "Ormond Beach",
    "Cocoa",
    "Lake Mary",
  ]);
});
