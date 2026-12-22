# Business rules — what the system does and why

These are the decisions you gave while specifying the system, as the code applies them. If a rule here is wrong for the shop, tell the developer **before** go-live: several (rounding, GST type, old-metal rate, dairy, cash limit) are enforced on the server and in the printed papers.

## 1. Money, weight, rounding
- Currency is ₹ (INR) only. Amounts are stored as whole **paise**; weights as whole **milligrams**. Nothing is stored as a decimal, so there are no rounding drifts.
- A bill's **net payable is a whole rupee**: rounded to the nearest rupee (50 paise goes up). The difference is shown as its own **Round Off** line. Payments must add up to exactly the net payable.
- Numbers use the Indian format (₹ 1,23,456.00); times are IST.

## 2. Rates (set by the Admin only, every change is recorded with a reason)
- **SALE**: Gold 24K, 22K and 18K each have their own rate; Silver has one rate (no purity %).
- **EXCHANGE**: what you pay for old metal — Gold (22K basis) and Silver.
- **MARKET**: 24K gold and silver, used only to settle suppliers between cash and fine metal.
- Rate history is never overwritten. A change of more than 10% from the last rate needs an extra confirmation (typing mistakes). A bill made offline is priced with the rate that was in force when it was made.

## 3. Pricing a sale
- Metal value = **net weight × the rate of the piece's grade**. Gold uses its karat's rate (24K 100%, 22K 91.6%, 18K 75%); silver uses the silver rate.
- Making charge on net weight: **₹ per gram**, a **flat ₹ amount per piece**, or a **% of the metal value**.
- Stone / diamond value is added as entered.
- Jewellery + making (+ GST if the branch is registered) − old metal − dairy savings used = net payable (then rounded). Advance held for the customer is applied as a *payment*, not a price change.

## 4. GST and the two kinds of bill
- The **branch** decides: a **GST-registered** branch issues a **GST tax invoice** (3% as CGST + SGST); an **unregistered** branch issues a **bill of supply** (no GST, its own numbering, titled BILL OF SUPPLY).
- There is no per-bill choice. Only the Admin can change a branch's registration (audited). Reports keep the two kinds separate. *(A request to choose "no GST" per customer bill was declined: that would be tax evasion.)*
- **Paper**: bills and credit notes print on **A4** by default, receipts (advance, dues, dairy) on **A5** (half of A4). Each branch sets its defaults (Branches → *Paper for printouts*) and the cashier can pick A4 or A5 for any single print. The content is identical on both sizes; customer papers never show old-metal weights, purity or rate on either.
- Bill numbers: `PREFIX-FY-000001` for GST invoices and `PREFIX-BS-…` for bills of supply, in sequence per branch.
- A finished bill is **sealed** (hash) and never edited. Mistakes are corrected by a **credit note** (Owner/Admin, with a reason), which brings the stock back and records the refund. Bills that used old metal, dairy savings, advance, or left a due cannot be reversed automatically — handle those by hand.

## 5. Old gold and silver (exchange)
- Fine weight = **net weight × purity %**. Value = fine weight × the **EXCHANGE** rate (gold: 22K gold exchange rate; silver: silver exchange rate). The rate is the Admin's, never typed by the cashier.
- Customer papers (bill, dairy receipt, advance receipt) show **only the amount** and, if the branch allows it, the **total fine weight (jama)**. They never show gross, less, net weight, purity or rate. Owners and the Admin can see the full detail on the bill page.
- Old metal taken goes into the branch's raw-metal stock and can later be given to a supplier.

## 6. Dairy savings
- Tenures: **6, 11 or 12 months**. Whole-rupee monthly amount; instalments are whole multiples of it (paying ahead is allowed). Scheme types: **normal**, or **bonus** (1–3 extra instalments added when every instalment is paid).
- The balance can be used on a bill **at any time** during the tenure, at any branch, by the same customer. **Using a bonus scheme's savings before it is complete cancels the bonus**; the cashier must confirm it.
- Missed months are counted; a scheme past its end date but not fully paid shows as "past end date".
- Only the Admin can correct a dairy balance by hand.

## 7. Customer accounts (kept separately)
**Advance** (money we hold), **Due** (money they owe), **Dairy**, **Purchases** (net of returns) and **Old metal** (internal). A due arises only when an Owner or the Admin allows a bill to be part-paid; sales staff cannot leave a due. Each receipt is numbered. Only the Admin can correct or write off a balance.

## 8. NO Cash limit
Cash received from one customer in one day — bill payments, dairy instalments, advances and dues **together** — HAS NO Cash limit

## 9. Suppliers
- Three separate balances: **cash**, **fine gold**, **fine silver**. Positive = we owe them; negative = they owe us (paid ahead).
- A purchase of gold/silver can be **settled in fine weight** (we owe fine metal, plus making in cash) or in cash.
- We pay in **cash**, or in **metal** (fine weight, or net × purity; optionally taken out of the branch's old-metal stock).
- **Rate cut**: cash owed can be turned into fine weight owed, or back, at the **MARKET** rate on that day.
- A purchase adds stock to a branch. It can be cancelled by the Admin only while that stock is still there.
- *Wastage on supplier work was asked about and is not implemented — see Open questions.*

## 10. Stock and transfers
- Stock changes only through recorded movements (opening, purchase, sale, transfer, return, count correction). Counts are corrected by typing the real count with a reason.
- A **transfer** goes: waiting for approval → approved → sent → received. Stock leaves the sending branch when it is **sent** and reaches the other branch only when it is **received**. The whole quantity must be received; shortages are fixed by a count correction.
- A bill made offline may take stock below zero; it is allowed and flagged so someone counts it.

## 11. QR tags
QR only (no barcode). The QR holds `AJ:<SKU>`. Tag sizes 40×25 mm and 50×25 mm. Tags show short name, SKU, karat/purity, gross and net weight, and the branch.

## 12. Who can do what
Admin: everything, all branches. Owner (own branches): bills, products, stock, transfers (create **and** approve), purchases, suppliers, dairy (create and collect), credit notes, reports for the branch. Sales staff: make bills, collect dairy instalments, see products and their own bills and sales. Admin only: rates, branches, staff, audit trail, head-office overview, all-branch reports, dairy/customer/supplier balance corrections, purchase cancellation. Exact table: `packages/shared/src/index.ts`.

## 13. Public catalog
NO METAL prices, making charges, costs or exact quantities ever leave the server for the public pages. Customers see the piece, its karat and weight AND TOTAL PRICE, which shop has it, and a WhatsApp button.

## Open questions (not decided yet)
1. **Wastage** on supplier work: should it be tracked (a % added to what we owe in fine metal)? Not built.: LETS BUILD
2. **Hindi labels** for the counter screens: not built; fonts and layout are ready. : REQUIRED
3. **Dairy instalments offline**: the server can accept them later, the screen currently needs the internet.: LETS BUILD
5. **Thermal bill printing**: bills and receipts are A4/A5 PDFs; no 80 mm receipt printer route.: LETS BUILD

## Making charge, metal rate on the bill, branch rates

- **Making charge** is chosen per item on the New Bill screen: per gram, fixed amount, or % of metal value (starts from the product's own setting). The method, value and resulting amount are saved on the bill line and printed on the invoice (Making column, method under the item name, and a Jewellery value / Making charges summary).
- **Rate on the invoice**: each line shows the gold/silver rate per gram that was applied. Old-metal (exchange) rates are never printed.
- **Editing the rate on a bill**: users with `invoice.rate.edit` (admin, owner) can type a rate per grade for one bill. It must be within 25% of the branch's rate. The typed rate, the shop rate it replaced and who typed it are stored; cashiers (STAFF) cannot edit.
- **Rate hierarchy** (selling rates): admin's head-office rate is the default for all branches → a branch owner (`rate.branch.set`) may set the branch's own rate, which affects only that branch and stays until the owner chooses "Use head-office rate" → a branch with no rate of its own uses the latest head-office rate. Old-metal and supplier rates stay head-office only.
- **History**: every rate change is kept (append-only). A finished bill stores the rate it used and the content seal covers it, so later rate changes never alter it.

## Gold entitlement: dairy rate cut and gold rate-locked advance

Two separate transaction types, one result: a **gold entitlement** (a lot of 22K or 18K gold with its own locked rate) that is used later against a jewellery bill.

- **Dairy rate cut** (`gold.convert`: owner/admin): the scheme's balance (all, or part) is converted at the scheme branch's selling rate (branch override, else head office). The dairy balance is debited once, with a dairy ledger line. Converting before a bonus scheme is complete cancels the bonus (must be confirmed).
- **Gold rate-locked advance** (`gold.convert`): money received now (cash/UPI/card) or part of the ordinary advance already held is locked at the branch's current selling rate. The money is recorded on the entitlement; no second advance balance is created.
- **Rate and grams are a permanent snapshot.** grams = money ÷ rate, rounded down to whole milligrams. Money too small for another mg stays where it was (dairy scheme / advance). The owner sees the rate and grams before confirming and the server refuses if the rate moved meanwhile.
- **On a bill** (`gold.redeem`): grams are taken from a lot and valued at the bill's own rate for that purity, so the customer keeps the benefit of the locked weight. Only gold of the same purity that is on the bill can be offset. Making charges, GST and other charges are calculated as usual on the full jewellery value; gold only reduces the payable. Partial use is allowed; each lot shows what is left.
- **Safety:** lots are debited with guarded atomic updates inside the invoice transaction, so the same gold can never be used twice or over-used. Finalized bills keep the lot, locked rate, bill rate and value, and are never re-priced. Bills that used gold cannot be credited automatically; an admin gives the gold back with a lot adjustment.
- **Admin only** (`gold.reverse`): reverse an unused entitlement (money goes back to dairy/advance, or is refunded) and correct the gold left in a lot. Every step is in the immutable gold ledger with date, branch, user, invoice.
- Used at any branch (like dairy); each entry records the branch where it happened.

## Supplier purchases, combined (bulk) stock and the stock dashboard

- **Purchase button**: every supplier page has a *Purchase* button (supplier preset and locked) and a list of that supplier's purchases. A purchase updates stock, the supplier's cash and fine-metal accounts and an optional first payment in one transaction (unchanged rules).
- **Combined lot**: several pieces entered together by metal, purity, category, piece count and total net weight (gross optional) — from the Stock page ("Add combined stock") or as a *combined stock* line on a supplier purchase. A lot is not sellable and is not in branch stock or POS until individual items are made from it.
- **Making items from a lot** (owner/admin, `inventory.write`): in one transaction the items' pieces and weight (pieces × the product's own weights) are taken out of the lot with a guarded atomic update, the pieces are added to branch stock (movement type *From combined stock*) and a history row links the product, the stock movement and the lot. Items must be the same metal, purity (karat) and category. Nothing is deducted implicitly: ordinary "Add stock" and purchases touch a lot only when the user picks it. A repeated request (same operation id) changes nothing.
- **Leftover weight**: when all pieces are itemised but a few mg remain, the owner writes it off with a reason (recorded as a variance). If the itemised weights add up to *more* than the lot, only an admin can correct the lot.
- **Admin only**: undo a conversion (stock is taken back only if still unsold), void an untouched lot, correct what is left. A purchase containing a combined lot can be cancelled only while the lot is untouched.
- **Dashboard** (Stock page → Dashboard): per branch and overall — 22K, 18K (and 24K) gold weight, fine gold (net × purity, per piece), silver and fine silver, category-wise pieces and weight, branch comparison, filters by branch / metal / purity / category. Itemised stock and combined (not yet itemised) stock are shown apart and added; converting a lot moves weight between the two without changing the total. Only positive stock is counted; oversold (negative) items are flagged separately. Old metal from exchanges is shown as its own card and is not part of jewellery totals. Owners see only their own branches; admins see all.

## HUID, loyalty, day book, loans, karigar, SMS and reminders

- **HUID**: each hallmarked piece has a 6-character HUID, registered (owner/admin, Stock page → HUID) up to the number of pieces held. HUID is optional for every product: HUIDs can be recorded for any item and picked on a bill, and nothing is blocked by default. Only an item the owner explicitly marks *Make HUID compulsory on the bill* cannot be billed without one HUID per piece. Either way the bill stores and prints the HUIDs that were chosen. Finalizing marks each HUID SOLD (once); a credit note puts it back in stock. A HUID belongs to its product, not to a branch: it can be sold wherever the piece is.
- **Loyalty points**: earned on a bill's taxable value (default 1 point per ₹100) when it is finalized; used on a later bill like a dairy/gold adjustment — after tax, so GST and making are unchanged. Defaults: 1 point = ₹1, at least 100 points, at most 20% of a bill (admin can change). Points are an immutable ledger with a guarded balance; a credit note takes back the points the bill earned (as far as still held). Bills that *used* points cannot be credited automatically; an admin adjusts.
- **Day book**: a read-only view over every money movement — bills and refunds, customer advance/refund/due payments, dairy instalments, supplier payments, gold rate-locked advances, loans, karigar payments and cash entries. Nothing is stored twice.
- **Daily cash report**: opening cash (set once per branch) + cash received − cash paid = expected closing; UPI and card are shown but are not drawer cash. The owner records the counted cash and the difference for the day. Shop expenses and cash put in/taken out are entered as cash entries with voucher numbers (void only; an admin must void on a closed day).
- **Loans against jewellery** (owner/admin): items are pledged with an appraised value; the loan is at most 75% of it (configurable). Simple interest per month on a 30-day month on the principal outstanding, posted whenever money moves, so paying principal lowers the interest from that day. Payments go to interest due, then principal; items are released only when nothing is owed. A cash loan of ₹20,000 or more needs an explicit confirmation. Admin can mark a loan defaulted (items stay held).
- **Karigar job work** (owner/admin): metal is issued to a karigar for a job (optionally out of raw metal stock), finished goods are received with the labour charge (optionally into a combined stock lot), unused metal is returned, labour is paid. Everything is in fine weight; when a job is closed the wastage (given − goods back − returned) is fixed.
- **SMS**: customers' birthday/anniversary greetings go out automatically at 09:00 IST (once per customer per year); reminders about dairy instalments, dues and loans are sent by the owner from the Reminders page. Opted-out customers and invalid numbers are recorded as "not sent". With no gateway configured, messages are queued and shown but not sent.
- **Reminders** are worked out from live records and disappear when dealt with; only hand-written notes are stored.

### SMS gateway settings (environment)
`SMS_PROVIDER=HTTP` and `SMS_GATEWAY_URL` (placeholders `{{to}} {{message}} {{templateId}} {{sender}}`), `SMS_GATEWAY_METHOD`, `SMS_GATEWAY_HEADERS` (JSON), `SMS_GATEWAY_BODY`, `SMS_GATEWAY_CONTENT_TYPE`, `SMS_SENDER_ID`, `SMS_SUCCESS_REGEX`. `SMS_PROVIDER=CONSOLE` only logs (development). Other: `SHOP_NAME`, `SCHEDULER_ENABLED`, `LOAN_MAX_LTV_PCT`, `LOAN_CASH_LIMIT_PAISE`.

## Offline bills and tax mode

A bill saved on a till while offline never carries a tax mode: the server decides GST / without GST from the branch's setting and refuses a bill that names one, so a device cannot choose how a sale is taxed. The till therefore prices offline bills (and bills for a customer created offline) with the branch's tax mode and locks the GST toggle while doing so. Bills saved by an older version of the till (which did name a tax mode and were refused) are repaired automatically: the field is dropped and the bill is re-sent under the same id, so it is applied once and nothing is lost.

## Backups and restore

Backups run in their own container: each dump is checked (a damaged or empty dump is never kept), the newest `BACKUP_MIN_KEEP` are always kept even if old, nothing is deleted when a backup fails, and a copy can be encrypted (`BACKUP_PASSPHRASE`) and sent off-site. Restoring (`scripts/restore.sh`) checks the file and passphrase before touching anything and asks you to type `RESTORE`. Admins see a warning in the app when the last good backup is older than `BACKUP_STALE_HOURS` (default 36).

## Reports by month, year and financial year; purchase report

Sales and purchase reports group by day, month, calendar year or Indian financial year (April–March, shown as 2026-27), in India time. Purchases can also be grouped by supplier. Cancelled purchases are left out. Day/month reports cover at most 366 days, yearly ones 10 years.

## Invoice template

The look and wording of the bill PDF can be edited (Invoice template page): shop name, header and footer lines, terms, logo (small PNG/JPEG), and which columns and lines show. A branch uses its own template, else the global one (admin only), else the standard one. Legally required parts (title, GSTIN, bill number/date, HSN, tax lines, place of supply) cannot be removed. A preview is shown before saving; Reset returns to the standard.

## Diamond jewellery (separate module)

Stones are registered one by one (certificate number, carat, cost, price) and are IN_STOCK, SET, SOLD or VOID. A diamond piece is built by setting stones into a piece; it is billed one piece at a time and the bill prints its stones. Finalising marks the stones SOLD; a credit note releases them. Diamond stock is not mixed into gold/silver stock totals.

## Karigar stock (separate)

Metal given to a karigar is held in a separate per-karigar, per-purity register (fine weight is what counts). It is shown as "Metal with karigars" on the stock dashboard and is never added to jewellery totals. Finished goods received always go into a combined stock lot (category and pieces are required). An admin can rebuild the holdings from the ledger.

## Metal accounts and raw metal between branches

A customer can deposit fine gold/silver with the shop and later use it on a bill (after tax, like the other adjustments, valued at that day's rate) or withdraw it. The account is an append-only statement with guarded balances; an admin can correct it. Bills that used metal-account gold cannot be credited automatically. Raw metal can be sent from one branch to another and its stock corrected (owner/admin).

## Accounting books (Reports page)

Working statements for your accountant, built from existing records (nothing stored twice): cash book and UPI/card book (per branch, with opening and running balance), GST summary (collected less paid on purchases, by day/month/year/financial year; bills of supply shown apart; credit notes subtracted), HSN summary, income and spending, and balances today (admin).
- They are **not filed returns** and the income statement is **not a profit-and-loss**: the cost of each piece sold is not tracked, so profit cannot be worked out.
- **IGST is not handled** (decided: skipped). All sales are treated as within the state.
- Balances today leave out dairy schemes and loans, and do not value inventory.

## WhatsApp

A WhatsApp button on a bill and on a customer opens WhatsApp with the message ready (wa.me link) and a person presses Send. Nothing is sent by the server and files cannot be attached automatically (download the bill PDF and attach it). Customers marked "do not message" are not offered the link. Automatic WhatsApp sending would need a WhatsApp Business provider and is not included.
