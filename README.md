# EzerMate Systems

POS and business technology website for ezermatesystems.com.

Use Node.js 22 or later. Run `npm install`, copy the Lucide and JsBarcode files as described below and run `npm start`. The server listens on PORT (default 3000). JavaScript checks: `npm run check`. Railway uses the Dockerfile and /health endpoint.

The POS playground uses sample products and processes no real orders or payments. The website form saves inquiries to the platform inbox and attempts a notification through Resend. A stored lead is accepted even if email is unavailable. If storage fails, email delivery alone can still succeed. The API returns the latest 1,000 inquiries to authenticated platform administrators. Check the inbox as well as the configured recipient mailbox.

## Sales and quotations

- In Admin Control, select Website pricing on the Dashboard or under Sales Inquiries. Ezermate Pro describes the retail POS feature set. Existing access, fees and plan assignments stay unchanged. The Pro description can be inserted into the public scope or an individual quote. Publish a positive monthly amount and its scope, or clear the amount for quote-only pricing. Both fields are public. Browser refresh fetches the latest offer.
- Open a website inquiry to set a private fee, setup cost, scope and validity date. Saving creates a numbered revision and marks the lead Quoted. Copy or print the quotation to share it manually. Previous revisions stay private. Won and Closed inquiries must be reopened for editing.
- A quote never changes access or bills a customer. Trial applications appear in New Account Applications. After manual identity confirmation and approval, manage the subscription in Account Directory. Choose TRIAL with blank expiry for 30 days. Confirm payments separately and enter the agreed fee and paid expiry when activating.
- Owners can open the Dashboard for setup steps, download filtered sales summaries and contact sales for renewal.

## Local regression checks

Start a disposable local PostgreSQL database, set POS_DATABASE_URL to that database, set POS_PUBLIC_ORIGIN to your local HTTP localhost origin with port, and set a test POS_PLATFORM_ADMIN_KEY. Run the server and execute `node tests/commercial.mjs` with the same environment. The test creates sample businesses, users and orders. Use a fresh test database on each run.

Demo illustrations use Microsoft Fluent Emoji (MIT, public/items/LICENSE.txt). The storefront uses DM Sans (OFL, public/dm-sans-license.txt).

Responsive desktop, tablet and mobile layouts; keyboard navigation; reduced-motion support.

## General-purpose commercial POS

The marketing site remains at /; /pos is the new owner/cashier portal and /admin-control is the platform control panel. Configure POS_DATABASE_URL with the dedicated Railway PostgreSQL service reference. Configure a private POS_PLATFORM_ADMIN_KEY (at least 8 characters; a longer randomly generated key is recommended for commercial production) in Railway, not in Git. POS_PUBLIC_ORIGIN optionally allows one exact additional HTTPS origin. The schema is applied non-destructively at startup. /api/pos/health checks initialization.

Registration creates an empty workspace and owner account in PENDING status. Platform administrator verifies the owner manually and sets FREE, TRIAL (30 days by default), PAID, UNPAID or HOLD; expiration is checked server-side. No pricing or fixed feature tiers are assumed. Each business starts with no branches, products, categories or inventory. Owners/admins create locations, categories, items, staff and stock; cashier checkout is limited to the assigned branch. Transactions and stock changes are atomic, prices are server-authoritative, workspace-scoped composite foreign keys prevent cross-workspace relationships. Sales reports and receipts use saved sale snapshots. This is an initial implementation; do not onboard paying customers before two-tenant and concurrency testing, backup restore validation, and account-recovery/identity verification review. No data from Don Mac or Laundry POS is imported.

### Admin Control v2
The retail administration interface has a subscription dashboard, account directory, new account applications, manually confirmed subscription payments and system logs. Approval, subscription status and business access are independent. Owner email confirmation is manual (not OTP). Existing non-pending accounts are preserved as approved; new accounts require review. The manual payment ledger records actual receipts and does not automatically extend access; update subscriptions separately. No franchise royalties or supply-chain features. Fees are entered per business; no hard-coded plan prices.

### UI design system
The POS and Admin Control use native HTML/JavaScript, shadcn/ui-inspired accessible component patterns, and locally served Lucide 0.468.0 SVG icons (https://lucide.dev; ISC license). Docker copies the pinned package bundle into public/vendor. For local development after npm install, copy node_modules/lucide/dist/umd/lucide.min.js to public/vendor/lucide.js before starting. Search stays inside the item, report and directory pages.

Workspace appearance is owner-only and persisted per workspace: display name, resized raster logo, primary/sidebar/background colors, content mode, sidebar layout and chart preference. Charts use server-scoped sales data and native SVG/CSS, not React Recharts. The platform administration theme stays independent.

## Receipt printers and cash drawers

Open **Account → Thermal printer & cash drawer** on each register. The browser saves settings locally for that workspace. Choose 58 mm (32 columns) or 80 mm (42 columns). Save, then run **Test print**.

- **Browser / system printer** uses the system print dialog. Select the matching roll in the driver, disable headers and footers, and check scaling on the actual printer. This mode sends no ESC/POS drawer command.
- **Direct USB** uses WebUSB for ESC/POS USB printer-class devices with a bulk output endpoint. Select the printer once per signed-in session. A driver may hold exclusive access. Use browser mode if WebUSB cannot access it. USB auto-print is optional. A disconnected register waits for manual selection before printing.
- **Android · RawBT** requires a separately installed and configured RawBT app. On a compatible Android device connect via USB OTG or use a supported printer paired through RawBT. Choose the app's raw ESC/POS mode. The Print button hands receipt data to the app. A handoff does not verify physical delivery. Use browser mode for characters outside the direct printer's basic Latin repertoire.
- Connect a compatible drawer to the printer's drawer port. The owner or admin can select pin 2 or pin 5 according to the hardware manual and confirm a drawer test. Disable any independent drawer-open-on-print option in the printer driver or RawBT. The default is off. These are local controls, not a physical access lock.
- On a newly committed cash sale use **Print & open drawer**, **Print only**, or **Open drawer only**. USB auto-print combines printing and the drawer pulse for fresh cash sales when both are enabled. A command that may have reached the printer is never automatically retried. Check the drawer before reprinting. Reprints, duplicate checkout requests and noncash sales do not send a drawer pulse.

For local hardware regression tests, run `python tests/hardware.py` with Playwright, Chromium and PyMuPDF installed, using the same disposable localhost setup as the commercial checks. Set CHROMIUM_PATH if needed. The test uses a simulated USB printer and intercepts Android intents. Verify paper feed, physical drawer operation and Android handoff at the counter before rollout.

## Retail workflows at /pos

- **Owners** can set an earning rate under Customers → Reward settings. Zero pauses rewards and preserves balances. One whole point gives ₱1 off. A linked customer earns the configured percentage of the paid amount, rounded down to whole points. Refunds restore redeemed points and remove points earned, even when that results in a negative balance.
- **Employees** lets the owner set a cashier’s maximum percentage discount and allow full refunds of that cashier’s own sales. Both start disabled. Reload a signed-in register after changing its permissions. The API checks access on every operation.
- **Items** groups products with the same category and variant group on one tile. Give each size or color its own name and SKU. Optional add-ons are separate products, each with its own price and stock behavior.
- **Point of Sale** is available to assigned cashiers. For a keyboard-style scanner, focus search and scan an exact SKU followed by Enter. Choose the customer by member code. Tap their name to redeem points. Held tickets keep products and quantities under the cashier and branch. They reserve no stock. Recheck prices, rewards and discounts on recall.
- **Shifts** are optional. Open a shift before selling to count cash. Pay in and Pay out record movements separately from operating expenses. Expected cash equals opening cash plus cash sales and pay-ins, less cash refunds attributed to the drawer and pay-outs. Compare this with the final count. A sale outside an open shift stays outside its reconciliation.
- **Transactions** shows the latest 200 receipts. Refund the customer separately through the original payment method. Record the full refund once, enter a reason and choose whether to restock. Only items recorded as stock-tracked at sale time can return automatically. For older receipts, verify stock and adjust it manually. Owners and admins can attribute a cash refund to the original cashier’s current open drawer if it supplied the cash.
- **Inventory** with All branches selected includes a restock planner. It projects demand from the last 28 days of non-refunded sales, adds the low stock threshold and subtracts on-hand stock. Filter and export the estimates. Review incoming orders and seasonality before placing orders. Select a source branch to transfer stock. Both balances and movement logs update immediately.
- **Reports** uses Manila dates. Net sales subtract ticket discounts, redeemed points and refunds. Refunds appear on the date recorded. Product cost reverses only when the return is designated for restocking. Estimated net subtracts included tax, product costs and recorded expenses. The dashboard shows product and category amounts before ticket reductions. Detailed Reports allocate ticket reductions to the items. The dashboard compares net sales to the immediately preceding period of the same length.

The upgrade adds catalog and receipt metadata and widens quantity columns from whole numbers to exact decimals with three fractional places. Test upgrades and repeated startup against disposable PostgreSQL before release. Preserve the added tables and columns if reverting code so sale and return history remains available. Older reporting code does not understand refund entries.

## Items and Reports

Open /pos as the business owner or administrator. Cashiers use the configured choices on the register. Reload existing tills after release and after editing rules.

- **Items → Item list** filters by stock, availability, category, barcode, SKU and name. Select items for bulk changes. CSV export includes basic item data for the matching list. Use the import template to create up to 150 unique items per batch. Categories must exist. Import does not overwrite existing products. Set photos, modifiers, add-ons and component recipes in the editor.
- **Add item** shows a register tile preview and expected unit margin. Leave the price empty to request a positive amount at checkout. Zero is a fixed free price. Measured units support up to three decimals. Set each bundle's usage of individually stocked components. Refunds use the saved recipe even if the item has since changed. Stock planning includes component demand.
- **Categories**, **Modifiers** and **Discounts** have separate editors. A modifier choice adds its configured price and cost per selling unit. Assign groups from the item editor. Standalone add-on products have their own stock and appear under item sales. Named percentage and fixed PHP discounts support minimum spend and optional inclusive dates. Cashier percentage limits apply to both.
- **Reports** provides Summary, Items, Categories, Employees, Payments, Receipts, Modifiers, Discounts, Taxes and Branches. Set a branch, date range, daily hours and selling employee. Overnight hours use the matching early and late minutes of each date. Refunds are attributed to the selling employee on the refund date. Choose columns per report and browser. CSV export follows the selected filters and columns across pages.
- **Report calculations** use centavos. Net sales are amounts paid less returns, inclusive of any configured tax. Ticket reductions and points are allocated proportionally across items, with cumulative rounding to preserve the total. The optional tax label and rate record a portion already included in the price after reductions. Gross profit subtracts that portion and recorded cost. Older sales without a tax snapshot stay unclassified. Modifier revenue is part of item sales and must not be added again. Taxes is an operational report and does not file tax returns.

## Store operations

Docker copies `node_modules/jsbarcode/dist/JsBarcode.all.min.js` into `public/vendor/barcode.js`. Do the same for a local run. JsBarcode 3.11.6 (MIT) generates Code 128 labels locally. Print a test label before printing a batch. Kitchen slips and labels use the system print dialog. Receipt printers keep their existing USB and Android settings.

Owners can use Settings to enable attendance, kitchen routing for completed sales, a second window for customer totals, dining type, low stock alerts and scale codes. Refresh registers after changing settings. Shifts and open tickets start enabled. Scale labels use EAN-13 with prefix 20–29, five digits matching a SKU or barcode, five digits of grams and a check digit. Exact catalog codes take priority. Automatic summaries require RESEND_API_KEY and a reviewed owner address. They run every 15 minutes after 08:00 Manila time, at most one successful summary per store account per day. Stock cannot go negative.

Use Employees → Access rights for custom staff roles. Branch reporting includes costs, receipts and customer names. Customer management spans all stores in the business. Only owners may issue PINs and trust browsers. A six-digit PIN and employee email open an eight-hour register session on a trusted browser at the assigned branch. Register trust expires in 90 days. Use password sign-in for back office rights. Help contains a private team board and a separate shared conversation with Admin Control → Support chat. Both retain the latest 100 messages on screen.

Inventory orders and counts share the checkout lock. A purchase only credits received quantities. Closing a partial order leaves received stock intact. Transfer dispatch deducts at source until the destination receives it or the sender recalls it. Counts reject changed on-hand balances. Production adds a tracked output and deducts listed inputs in one transaction. Use separate batches of up to 500 lines. Valuation uses current catalog costs and excludes in-transit goods. Purchase costs and production records do not automatically reprice items.

Integrations → Connect app issues a read-only token once. Keep it on a server. Use HTTPS GET with an Authorization header containing Bearer followed by a space and the token. Select only required scopes and rotate before expiry (1–90 days). The items endpoint returns SKU, name, price in centavos and active status. Stock lists recorded balances. Sales returns up to 1,000 latest payments with refund timestamps. Paths are `/api/pos/connect/items`, `/api/pos/connect/stock` and `/api/pos/connect/sales`. Revocation takes effect on the next request.

## Guided setup and plans

- Add a stable, unique lesson ID in `guideLessons` in `public/workspace.js` when shipping a feature. Include the destination page, a visible selector, the action and a short explanation. Use a new ID for a materially changed lesson. Increment the asset version in `public/pos.html`. The next POS open shows all unseen lessons for that person's role. The guide completes only at Finish. POS completion belongs to each employee, Admin Control completion to the browser. Replay from Help or Account.
- In Account Directory → Manage, FREE grants basic access to an approved workspace with no expiry or charge. It blocks additional branches, new warehouse documents, transfers, new timecards, advanced reports and API connections. Free requires at most one active branch. Downgrades preserve existing records. Existing API access pauses while Free. New trial registrations still need approval. No automatic downgrades.
- TRIAL and existing custom PAID subscriptions have Pro access. For monthly sales goals select PAID and assign Ezermate Business. Only an owner sets targets. They repeat each month and use Manila dates. Account upgrade requests enter Sales Inquiries and never post a payment. Active monthly fees sum the configured subscription amounts for active paid accounts.
- Item and category icons use local artwork from `public/items` or resized raster images. Clear an icon to use tile color.

## Pending cash

On an open register during an outage, only simple cash tickets can be queued. Confirm cash taken and keep this browser open. Digital, held, loyalty, discounted and kitchen orders require a live connection. Pending items are in local browser storage for the original business, branch and employee. Clearing browser data or losing the device can lose them. On reconnect the register retries with the original request ID. Server time at sync determines the sale date. The server checks permissions, price, stock and shift again. Reprint from Transactions. Automatic printing and drawer opening are skipped on replay.

Review conflicts through Pending cash with a manager. Check Transactions before manually resolving any sale. A manual reconciliation records a note and blocks replay without posting a sale. Review these notes in Transactions → Cash reconciliations. Run `python tests/workspace.py` against a disposable local database with the same environment as the hardware tests.
