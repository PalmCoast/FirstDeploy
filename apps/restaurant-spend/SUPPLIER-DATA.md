# What Cheney Brothers and Sysco actually let a customer connect to

Research notes for Rodie's Place (Palm Coast, FL), which buys from Cheney Brothers
and Sysco. Written 2026-12-11 from public web sources linked below. Nothing here
claims a public API exists unless a source says so.

## Bottom line

For a single restaurant account, the connectable data today is **portal exports
and invoice documents**, not a self-serve API:

- **Cheney Brothers:** Cheney Central order-guide Excel export (current contract
  prices), invoice PDFs viewed/downloaded in Cheney Central, older invoices from
  the sales rep, and EDI through a trading-partner setup.
- **Sysco:** Sysco Shop list exports (Order Guides / Purchase History to CSV with
  pricing), invoice PDFs in Sysco Shop / Sysco Pay, and a gated partner developer
  portal plus trading-partner EDI for integrated accounts.

That is why this app imports CSV/XLSX files and manual entries instead of logging
in to either supplier. Everything stays in the browser; there is no supplier
login in this app.

---

## Cheney Brothers

### Cheney Central portal (customer login)

Cheney Brothers' official services page describes Cheney Central as the web app
for current customers: manage accounts, view scheduled deliveries, view current
orders/deliveries/invoices, view/create/edit custom order guides, order entry,
search the Cheney item book, and menu costing. Credentials come through the
sales rep. [Cheney Central service page](https://www.cheneybrothers.com/services/cheney-central/)

Cheney's own technology brochure lists, for Cheney Central: access invoices and
credits, manage inventory and pars, custom order guides and recipes, menu
costing, and **"export data to Excel or PDF."** [Cheney Brothers technology
brochure (PDF)](https://www.cheneybrothers.com/wp-content/uploads/2021/01/CBI_Sales-Brochure_2021-REV-WEB.pdf)

### Order guide Excel export — the main machine-readable file

- Documented behavior: log in to Cheney Central, open the custom order guide,
  and export it as **OrderGuide.xlsx**. The file contains the guide's products
  and current contract pricing. It is a **current-price snapshot**, not a
  history of delivered invoice lines. [InvoiceExtraction's Cheney guide](https://invoiceextraction.com/cheney-brothers-invoice-to-excel)
- Cheney's public catalog search shows the item-book fields the distributor
  uses per item: **Item#, Description, Brand, Uom, Storage, PackSize, GS1**
  [apps.cheneybrothers.com catalog search](https://apps.cheneybrothers.com/CatSearch/).
  The app's Cheney preset therefore maps item number, description, brand,
  pack size, unit of measure, and price first, then falls back to the generic
  mapper when a real export's headers differ.

### Invoice PDFs and paper invoices

- Cheney Central lets customers view current invoices and credits; the practical
  way to get line-level history is to **save each invoice as a PDF** from the
  portal. Older invoices than the portal shows can be emailed by the Cheney
  sales rep or credit department. The paper invoice left by the driver carries
  the same lines. [InvoiceExtraction's Cheney guide](https://invoiceextraction.com/cheney-brothers-invoice-to-excel)
- Typical invoice-line fields described there: item number, description, pack,
  quantity, catch weight, unit price, and extended price, with invoice number
  and delivery date on each line. This app's import accepts those fields once
  the lines are in CSV/XLSX form; it does not parse invoice PDFs directly.

### EDI (X12)

- Third-party EDI directories list Cheney Brothers trading-partner documents
  including **850 Purchase Order, 855 PO Acknowledgment, 856 Advance Ship
  Notice, and 810 Invoice**, with the 810 sent via SPS Commerce channels.
  [StackSync Cheney Brothers EDI guide](https://www.stacksync.com/edi/cheney-brothers),
  [Cogential IT Cheney EDI page](https://www.cogentialit.com/edi/cheney-brothers/),
  [Orderful Cheney 810 guideline](https://www.orderful.com/network/cheney-brothers/13743/x12-810-invoice)
- Important direction check: in those listings the 810 is the document a
  **supplier sends to Cheney Brothers** to bill Cheney. They do not show a
  self-serve way for a restaurant customer to download its own EDI 810 feed.
  If Rodie's Place wants invoice data by EDI, that is an account setup to
  request from the Cheney rep, not a setting in Cheney Central that the public
  sources describe.

### Public API?

- **No public customer API was found.** One catalog profile records "Has API:
  No public API is recorded for Cheney Brothers," and a scraping service's
  catalog page states plainly that Cheney Brothers does not offer a public data
  API for its catalog. [Akta Cheney profile](https://akta.pro/company-profiles/0007szf/cheney-brothers),
  [Anakin Cheney catalog page](https://anakin.io/catalog/apps-cheneybrothers-com)
- Cheney does run a **Mirakl marketplace** ("cheneyus-prod.mirakl.net") whose
  developer portal and API keys are for marketplace sellers integrating with
  that marketplace.
  [Mirakl developer portal](https://developer.mirakl.com/),
  [Talisa Cheney integration help](https://helpcenter.talisa.io/page/link-talisa-with-cheney-brothers/)
  That is not a restaurant customer's ordering/invoice API, so this app does
  not use it.

---

## Sysco

### Sysco Shop portal (customer login)

Sysco Shop is Sysco's online ordering platform (US site: shop.sysco.com).
Customers sign in, build lists (including from purchase history), order, and
reorder past purchases. Sysco's own pages describe lists, favorites, real-time
order changes, and billing features such as statements and downloadable
purchase histories. [Sysco Shop (Canada) services page](https://www.sysco.ca/services/solutions/sysco-shop),
[Sysco France Shop FAQ](https://shop.sysco.fr/faq)

### List / order-guide / purchase-history exports — the main machine-readable files

Documented export path used by third-party restaurant tools:

1. Log in to Sysco Shop.
2. Open **Lists → Purchase History** (or an Order Guide list).
3. Open the three-dot menu → **Export List**.
4. Turn on **"Include pricing information"** and export as **.CSV**.
   [Hospitality Innovations, "Uploading Sysco Items"](https://hospitality-innovations.notion.site/Uploading-Sysco-Items-29a4dad25bf58092922eeda78d0f8cf8)

Another documented variant exports the order guide in **FoodTrak** format
(a Sysco-formatted file starting with "G" and ending in ".700") from
Lists → Order Guides → Export List.
[reciProfity import/export guide](https://costguard.zendesk.com/hc/en-us/articles/6483727640980-Importing-and-Exporting-Sysco-Shop-and-eSysco-Order-Guide-Templates)

The app's Sysco preset maps the exported CSV's item, description, pack,
unit-of-measure, and price columns first. The FoodTrak `.700` format is a
proprietary fixed format; this app does not parse it — export CSV instead.

### Invoice PDFs, credits, and statements

- In Sysco Shop, delivered orders show an invoice link; clicking the invoice
  number downloads the **PDF**. [Sysco France Shop FAQ](https://shop.sysco.fr/faq)
- Sysco's customer documentation (Sysco Source cheat sheet) shows invoices and
  credits viewed in the browser, downloaded as PDFs, and **exported in various
  formats via the Advanced tab on the Invoice Report page**; statements show
  current and past-due invoices.
  [Sysco Source invoices cheat sheet (PDF)](https://www.syscosource.ca/pnet/customer/manuals/CheatSheetInvoices.pdf)
- Sysco Pay is described by Sysco as the billing side with statements at
  account/location level and the ability to filter and download credit memos
  and purchase histories. [Sysco Shop (Canada) services page](https://www.sysco.ca/services/solutions/sysco-shop)

As with Cheney, this app imports invoice **lines** once they are in CSV/XLSX
form (for example from a portal export or a spreadsheet made from the PDFs);
it does not parse invoice PDFs directly.

### EDI (X12)

- EDI directories list Sysco trading-partner documents **850, 855, 856, 810**
  (plus 860/867/204/214/990 on some channels), routed via iTradeNetwork with
  ISA ID 4225200000, X12 version 4010 for the 810.
  [StackSync Sysco EDI guide](https://www.stacksync.com/edi/sysco),
  [EDISQ Sysco 810 page](https://edisq.com/edi/sysco/810),
  [Sysco 810 guideline PDF via edi.jobisez.com](https://edi.jobisez.com/edi-igs/Sysco%20Corp/iTN_810_1.3_I.pdf)
- Same direction caution as Cheney: the listed 810 flow is a supplier billing
  Sysco. A restaurant getting its own invoice feed by EDI would be a
  trading-partner/account arrangement with Sysco, not a documented self-serve
  download in Sysco Shop.

### Official partner API?

- Sysco **does** operate an official developer portal, the **APIC Developer
  Portal** at apic-devportal.sysco.com, and API indexes built from Sysco's
  published material list Accounts, Orders, Products, Pricing, and Deliveries
  APIs behind it. [APIC Developer Portal](https://apic-devportal.sysco.com/),
  [APIs.io Sysco provider page](https://apis.io/providers/sysco/)
- Access is **gated**: the portal and its Get Started/Guides/FAQs open only
  after sign-in (SAML login), and public pages do not describe a self-serve
  signup for an ordinary Sysco Shop customer.
  [Sysco API Central login](https://sysco-dev.login.apigee.com/login),
  [Fous Sysco Shop automation page](https://fous.com/automate/sysco-shop)
- Sysco's public engineering story describes an internal API supergraph
  (Apollo) powering Sysco Shop itself, consolidated from ordering, product,
  pricing, delivery, and accounts subgraphs.
  [Apollo customer story: Sysco](https://www.apollographql.com/customers/sysco)
  That confirms Sysco runs real APIs internally and for partners; it does not
  make them open to any customer with a login.

So the honest statement is: **Sysco has an official partner/developer API
program, but it is portal-gated and agreement-based. This app does not claim
direct API access and does not have Sysco credentials to use.**

---

## What this app therefore does

1. Imports **CSV/XLSX** files: Cheney Central order-guide exports, Sysco Shop
   list/purchase-history CSV exports, invoice-line spreadsheets, or any CSV
   through the generic mapper. Column presets match the documented fields
   above; if a real export's headers differ, the generic mapper fixes it.
2. Accepts manual entry for anything a portal export does not carry
   (monthly quantity, category, earlier invoice dates for price-creep checks).
3. Normalizes pack sizes (for example "4/5 lb" = 20 lb per case, "30 dozen"
   eggs = 360 each) so Cheney and Sysco prices compare per lb / per each /
   per fl oz instead of per case.
4. Keeps everything in the browser (`localStorage`) with CSV export. No
   supplier login, no backend, no accounts.

## Limits to know

- No live supplier connection: prices are only as current as the last file
  you import or item you type in.
- Invoice PDFs are not parsed by this app; bring the lines in as CSV/XLSX
  (portal export, rep-emailed spreadsheet, or a spreadsheet typed from the
  PDFs).
- Sysco's FoodTrak `.700` export is not parsed; use the CSV export.
- Pack-size text varies ("6/#10 can", "4/1 gal"). The parser handles common
  patterns and every imported item stays editable; fix the pack total by hand
  when a pack means something unusual.
- Catch-weight items (bacon, sausage, meats billed by actual pounds) compare
  correctly only when the pack total is entered in pounds.
