# Restaurant Supplier Cost Calculator

Standalone static app for Rodie's Place (Palm Coast, FL) to compare Cheney
Brothers vs. Sysco prices, spot price creep, and cost plates. Everything runs
in the browser — no backend, no accounts, nothing leaves the device except
CSV files you download yourself.

## Run / deploy

This folder is deploy-ready as its own static site:

- Local: serve this folder with any static server, e.g.
  `npx serve apps/restaurant-spend` or open `index.html` directly.
- Netlify: deploy this folder as the publish directory (`netlify.toml`
  here sets publish to this folder with no build command), or run
  `netlify deploy --dir apps/restaurant-spend`.

`SUPPLIER-DATA.md` documents, with sources, what each supplier actually
exposes (Cheney Central exports, Sysco Shop exports, invoice PDFs, EDI, and
Sysco's gated partner portal) and why this app imports files instead of
logging in.

## What it does

1. **Import** CSV/XLSX from Cheney Central (order guide) or Sysco Shop
   (list/purchase-history export), with column presets per supplier plus a
   generic mapper, paste-CSV, downloadable templates, and manual entry.
2. **Normalize** pack sizes (4/5 lb = 20 lb, 30 dozen = 360 each) into price
   per lb / per each / per fl oz.
3. **Compare** side by side: cheapest source and monthly/yearly savings if
   switched at your monthly quantity.
4. **Price creep**: flag items up more than a % you set (default 5%), using
   dated prices from imports or prices you save by hand.
5. **Plate costing**: menu item + ingredients + portions → plate cost and
   food cost %.
6. **Summary**: monthly spend total, by supplier, by category, top 10 items,
   and total potential savings.
7. **Eggs, Dairy & Juice hero panel + calculator**: cases/week, cost per dozen
   (eggs) / per gallon (milk, OJ) by supplier, dated price trends, and monthly
   switch savings for the three biggest movers. The usage calculator works
   eggs per dish × dishes/day × days open/week (Thu–Mon starts at 5) into
   weekly egg need and 15-dozen / 30-dozen case counts, with milk and OJ by
   the gallon the same way.
8. **Brandable**: set the restaurant name in the Summary card (saved on the
   device), or host a demo link with `?name=Your%20Restaurant`.

Sample breakfast-diner data ships labeled "Example data, not real prices."
Data persists in `localStorage` (`restaurant-spend-v1`) and exports to CSV.

## Limits

- No live supplier login/API connection — prices are as current as your
  last import. See `SUPPLIER-DATA.md`.
- Invoice PDFs are not parsed; bring lines in as CSV/XLSX.
- Sysco FoodTrak `.700` exports are not parsed; use the CSV export.
- Unusual pack text (e.g. "#10 can") may need a hand fix in Step 2.
