# Business rules — what the system does and why

These are the decisions you gave while specifying the system, as the code applies them. If a rule here is wrong for the shop, tell the developer **before** go-live: several (rounding, GST type, old-metal rate, dairy, staff discount limit) are enforced on the server and in the printed papers.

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
- Metal value = **net weight × the rate of the piece's grade**. Gold uses its karat's rate (24K 100%, 22K 91.6%, 18K 75%); silver uses the silver rate. When the karat of a product is corrected, its purity follows, because fine weights are worked out from it.
- Making charge on net weight: **₹ per gram**, a **flat ₹ amount per piece**, or a **% of the metal value**.
- **Standard making charge** (December 2026): set per branch and metal by the admin (any branch, or all at once) or by that branch's owner. It counts for every product without the tick *Custom making charge* (`customMaking: false`), at the branch that makes the bill, on the web, on the phone and without internet. A product from before the tick existed counts as having its own. A change counts at once for new bills; a finished bill keeps the charge it was made with. A bill made without internet with an older standard charge is treated like one with an older rate (Sync review). For the staff discount limit, the standard charge is the item's own.
- Stone / diamond value is added as entered.
- Jewellery + making (+ GST on a GST bill) − old metal − dairy savings used = net payable (then rounded). Advance held for the customer is applied as a *payment*, not a price change.

## 4. GST and the two kinds of bill
- **GST-registered branch: the person who makes the bill chooses, bill by bill.** Sales staff, the owner and the admin can all choose **GST bill** (the default: a GST tax invoice, 3% as CGST + SGST) or **Without GST** (a bill of supply: no GST, its own numbering, titled BILL OF SUPPLY). *(Decided by the shop, December 2026. It replaces the earlier rule that a registered branch had no choice.)*
- **Unregistered branch:** always a bill of supply. GST cannot be chosen there.
- The choice is stored on the bill with the name of the person who made it, cannot be changed once the bill is finished, and works the same on the web till, on the phone app and without internet. Reports and the GST summary keep the two kinds apart, so the accountant can see every bill made without GST. The system does not judge whether a sale may be billed without GST; that is for the shop and its CA.
- Only the Admin can change a branch's registration (audited).
- **Paper**: bills and credit notes print on **A4** by default, receipts (advance, dues, dairy) on **A5** (half of A4). **80 mm thermal roll** can be chosen for both. Each branch sets its defaults (Branches → *Paper for printouts*) and the cashier can pick another paper for any single print. The facts are the same on every paper; customer papers never show old-metal weights, purity or rate.
- **Photos on the bill**: each item can carry one photo. It is the main photo of the product, or one taken while billing. A photo taken while billing belongs to **that bill only**; the product keeps its own. The photo is fixed on the bill when it is finished, so a later change of the product's photos does not change old bills. The cashier can switch the photos off for a bill, and choose again for each print. Photos print on A4 and A5, never on 80 mm paper. A missing photo never stops a bill.
- **An item that is not in the system** can be sold on a bill by anybody who may make bills. Needed: name, metal, karat or purity, gross weight. Optional: net weight, stone value, making charge, HSN, HUID, photo. It is priced with the same rates, GST and rounding as any other item, with and without internet. When the bill is finished the server records the piece by itself, with its own SKU, so stock, HUID, reports and returns work as usual: it comes into stock and goes out again on the same bill. It is hidden from search and from the public catalog. *Products → Only items typed on a bill* lists them all, so the owner can check what was sold this way. If such a piece is returned, it becomes an ordinary product: it is in stock, can be sold again and shows in the public catalog; the owner then gives it a category.
- **Where such a piece came from** can be entered afterwards on its product page, by the owner of the branch that sold it or the admin. *Products → Only items typed on a bill → Source not entered yet* shows what is still open. The answer corrects the books behind it, in one step:
  - **Vendor:** the vendor is on the item. If the cost is entered too, a purchase goes on the vendor's account (cash, or metal in fine weight plus making). No stock is added, because the piece is sold already.
  - **Another branch:** the owner chooses the item as that branch has it. That branch gets a request on its Transfers page; when its owner confirms, the pieces leave **its** stock, and their HUID goes over to the sold item. If he says no, nothing changes and the reason is shown on the item. Without choosing an item, only the branch is noted.
  - **Combined stock:** pieces and weight are taken out of the chosen lot of the branch that sold it. The item takes over the lot's category and vendor.
  - The answer can be changed or taken off: what it corrected is put back first. Two cases need the admin: a confirmed piece of another branch, and an entered purchase (cancel the purchase first).
- Bill numbers: `PREFIX-FY-000001` for GST invoices and `PREFIX-BS-…` for bills of supply, in sequence per branch. The number belongs to the financial year of the bill's own date: a bill made offline on 31 March and sent on 1 April is numbered in the old year.
- A finished bill is **sealed** (hash) and never edited. Mistakes are corrected by a **credit note** (Owner/Admin, with a reason), for the whole bill or for some of its items, as often as needed until everything is back. The pieces (with their HUID and stones) go back into stock.
  - **Value:** taken from the bill itself: its rate, and the item's share of the discount and GST. Today's rate plays no part. All credit notes of a bill together come to exactly that bill.
  - **Order:** what is still unpaid of that bill comes off the customer's due first. The rest is paid back (cash, UPI, card, bank or cheque), kept as the customer's **advance** for the next bill, or taken off other dues.
  - **Old gold, dairy savings, gold saved earlier, metal account and advance** used on the bill stay used. Their value is part of the amount that is paid back or kept as advance. Old gold is never given back as metal.
  - **Loyalty points** that were used come back as points, not as money. Points the items had earned are taken off again.
  - **HUID:** when only some of the pieces come back, the HUID of each returned piece is chosen.
  - An **exchange** is a return kept as advance, followed by a new bill that uses the advance.
- **Staff discount limit**: the most that sales staff may take off one bill, set per branch by the **admin** (any branch, or all at once) or by that branch's **owner** (*Money → Staff discount limit*). It can be a percent of the full price with GST, an amount, or both (then the lower one counts); 0 means no discount; empty means no limit. A making charge set below the item's own counts as discount too. Owner and admin have no limit. The till and the phone show the limit and refuse more; a bill made offline above the limit (for example because the limit was lowered meanwhile) is kept for the owner to decide. Every change of the limit is in the audit trail.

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

**Mobile numbers** follow one rule everywhere (customers, staff, vendors, karigars, WhatsApp number of a branch, sign-in; web panel, app and server): 10 digits that start with 6, 7, 8 or 9. A number typed or pasted with +91, 0, spaces or dashes is cleaned first. A number belongs to one customer only; the message says whose it is.

## 8. No cash limit
The system sets no limit on cash received from a customer, and shows no warning for large amounts. *(Decided by the shop after talking to its CA, December 2026.)* Only a cash **loan** of ₹20,000 or more asks for a confirmation (see Loans).

## 9. Suppliers
- Three separate balances: **cash**, **fine gold**, **fine silver**. Positive = we owe them; negative = they owe us (paid ahead).
- A purchase of gold/silver can be **settled in fine weight** (we owe fine metal, plus making in cash) or in cash.
- We pay in **cash**, or in **metal** (fine weight, or net × purity; optionally taken out of the branch's old-metal stock).
- **Rate cut**: cash owed can be turned into fine weight owed, or back, at the **MARKET** rate on that day.
- **Vendor of a product** (optional): each product can carry the vendor who made or supplied it, so that a quality problem can be taken up with him. It is entered when the product is added or later, on the web and on the phone; a new vendor can be added right there. A purchase, or an item made from a purchased combined lot, fills it in when it is still empty. Owners and the admin see it, sales staff and the public catalog do not. The vendor's page lists all his products, also those that are sold.
- A purchase adds stock to a branch. It can be cancelled by the Admin only while that stock is still there.
- **Wastage** of a supplier is not calculated (left out for now, December 2026). Fine weight owed is net weight × purity. The admin can enter an agreed wastage as a correction on the supplier's account.
- A payment by **bank** is in the day book, the daily cash report and the *UPI, card and bank book*, like cash, UPI and card. It never counts as cash in the drawer.

## 10. Stock and transfers
- **A new product starts with 1 piece** in the branch where it is entered, when the number is left empty (or with one piece for each HUID typed). Type 0 for a product that has no piece yet. The product, its pieces and its HUIDs are saved together or not at all. More pieces can be added later on the product's own page.
- **Subcategory is optional.** Only the category is needed.
- **Metal and group** (ladies, gents, bachha, others) belong to the product; a category is kept once and ticked for the metals and groups it is offered in. Categories, designs, ticks, codes and pictures are kept in the ERP by the owner and the admin (`product.write`). Nothing about them is built into the programs. A category cannot be hidden while active products are in it.
- **Product code** (SKU): `SIL-LAD-PAY-0001` = metal (GLD, SIL, DIA), group (LAD, GEN, BAB, COM), code of the category, number of at least 4 digits, counted for each such prefix. Given by the server, never changed later, also not when the group or category is corrected. Without a group (items typed on a bill, an older phone app) the short form `G-000001` is used. Old codes stay valid.
- Stock changes only through recorded movements (opening, purchase, sale, transfer, return, count correction). Counts are corrected by typing the real count with a reason.
- A **transfer** is between two branch owners; the admin is not needed (December 2026). The owner of the sending branch makes it and hands the goods over: the pieces leave his stock **at once**. The owner of the receiving branch **accepts**, and the pieces are his stock, or **rejects** with a reason, and they are the sender's stock again. Until he has answered, the sender can take the goods back. The whole quantity is accepted or rejected; shortages are fixed by a count correction. The home page tells each owner what waits for his answer. An owner can choose every branch, but he sees nothing of another branch except its name. The admin can do all of this for any branch.
- Transfers that were waiting for an approval before this change: the sending branch can still send or cancel them, without approval.
- **HUIDs travel with their pieces.** The sender chooses which HUIDs go (nothing to choose when all pieces go or none has a HUID). On the way they cannot be sold. Once accepted they belong to the new branch, which can bill them on the till and on the phone. When the goods are rejected or taken back, the HUIDs go back too.
- A bill made offline may take stock below zero; it is allowed and flagged so someone counts it.

## 11. QR tags
QR only (no barcode). The QR holds `AJ:<SKU>`. Tag sizes 40×25 mm and 50×25 mm. Tags show short name, SKU, karat/purity, gross and net weight, and the branch.

## 12. Who can do what
Admin: everything, all branches. Owner (own branches): bills, products, stock, transfers (send, accept, reject), purchases, suppliers, dairy (create and collect), credit notes, reports for the branch. Sales staff: make bills (GST or without GST, discount up to the branch's limit), collect dairy instalments, see products and their own bills and sales. Admin only: head-office rates, branches, staff, audit trail, head-office overview, all-branch reports, dairy/customer/supplier balance corrections, purchase cancellation. Exact table: `packages/shared/src/index.ts`.

## 13. Public catalog
NO METAL prices, making charges, costs or exact quantities ever leave the server for the public pages. Customers see the piece, its karat and weight, which shop has it, and a WhatsApp button. No price is shown: it follows the day's rate and is quoted on request.

## Decided in December 2026
1. **Wastage** on supplier work: not calculated, left out for now (section 9).
2. **Hindi labels**: not required. The screens stay in English with a few common words such as *Jama* and *Baaki*.
3. **Dairy instalments offline**: built (see *Offline bills and dairy instalments*).
4. **Thermal bill printing** on 80 mm paper: built (section 4).
5. **PAN** of a customer: an optional field. When it is filled in, it is printed on that customer's bills. It is hidden in the audit trail and is not part of the copy that phones and tills keep for offline use.
6. **GSTIN** of a customer: an optional field for customers who buy for a business. Its check character is verified, and it must fit the PAN when both are filled in. It is printed on that customer's **GST** bills only.
7. **Bank or cheque** is a way of paying everywhere money is taken or given: bills, dues, advances, refunds, dairy, gold, loans, karigar. The cheque or transfer number is optional and is kept with the payment. It is not drawer cash.
8. **Returns** of single items, and of bills with old gold, dairy savings, advance, points or a due: built (section 4).
9. **Today's rate:** when a selling rate was last set before today, the owner, the staff and the phones see a reminder. It **only reminds**: bills can still be made. The admin (or the branch owner, for the branch's own rate) can confirm *The rate is the same today* with one press.
10. **UPI ID:** each branch has one, set by the admin or the branch owner, never by sales staff. Bills show a QR with this ID and the exact amount. The system cannot see whether the money arrived: check the bank's message or sound box before finishing the bill.
11. **Product page:** one piece by default, stock added on the product's page, optional subcategory, HUID numbers next to the tick (section 10).
12. **Bill:** photos of the items, and items that are not in the system (section 4).
13. **Loans:** photos, interest in ₹, fuller pledge slip, a slip for every collection (see *Loans against jewellery*).
14. **Vendor** on each product, optional (section 9), and the **source** of items typed on a bill (section 4).
15. **Transfers** between branch owners: one sends, the other accepts or rejects (section 10).
16. **Custom orders** and one rule for **mobile numbers**: built (see *Custom orders* and section 7).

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
- **Safety:** lots are debited with guarded atomic updates inside the invoice transaction, so the same gold can never be used twice or over-used. Finalized bills keep the lot, locked rate, bill rate and value, and are never re-priced. When such a bill is returned, the value of the gold on that bill is paid back or kept as advance (section 4); the lot stays used.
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

- **HUID**: each hallmarked piece has a 6-character HUID, registered (owner/admin, on the product's page when *This item has a HUID* is ticked, while adding stock, or on Stock page → HUID) up to the number of pieces held. HUID is optional for every product: HUIDs can be recorded for any item and picked on a bill, and nothing is blocked by default. Only an item the owner explicitly marks *Make HUID compulsory on the bill* cannot be billed without one HUID per piece. Either way the bill stores and prints the HUIDs that were chosen. Finalizing marks each HUID SOLD (once); a credit note puts it back in stock. A HUID belongs to the branch that holds the piece and moves with a transfer (section 10). For a piece that was transferred before this was so, type its HUID at the new branch (Stock → HUID): it is brought over, for as many pieces as that branch holds.
- **Loyalty points**: earned on a bill's taxable value (default 1 point per ₹100) when it is finalized; used on a later bill like a dairy/gold adjustment — after tax, so GST and making are unchanged. Defaults: 1 point = ₹1, at least 100 points, at most 20% of a bill (admin can change). Points are an immutable ledger with a guarded balance; a credit note takes back the points the bill earned (as far as still held). When a bill that *used* points is returned, those points come back.
- **Day book**: a read-only view over every money movement — bills and refunds, customer advance/refund/due payments, dairy instalments, supplier payments, gold rate-locked advances, loans, karigar payments and cash entries. Nothing is stored twice.
- **Daily cash report**: opening cash (set once per branch) + cash received − cash paid = expected closing; UPI, card and bank are shown but are not drawer cash. The owner records the counted cash and the difference for the day. Shop expenses and cash put in/taken out are entered as cash entries with voucher numbers (void only). **A closed day** takes no new entry and no void from the owner; only the admin can do that. If the expected cash of a closed day changes anyway (an admin's entry, or a bill made offline that day and sent later), the report says by how much, and the day can be counted and closed again.
- **Loans against jewellery** (owner/admin): items are pledged with an appraised value; the loan is at most 75% of it (configurable). Simple interest per month on a 30-day month on the principal outstanding, posted whenever money moves, so paying principal lowers the interest from that day. Payments go to interest due, then principal; items are released only when nothing is owed. The interest can be typed as **₹ per month or as %**; each sets the other (at most 10% a month). Interest is counted **per day** (30 days = one month), so a loan of 12 calendar months costs a little more than 12 times the monthly amount. Each pledged item can have up to 5 **photos**; they are printed on the pledge slip (not on 80 mm paper). The **pledge slip** shows the loan amount, the rate, the interest per month in ₹, the interest up to the due date and the total to pay by then. **Every collection has its own numbered slip** with the interest and principal paid, what is still owed, and the date: print it or send it to the customer. The slip of an older collection can be printed again from the loan's history. A cash loan of ₹20,000 or more needs an explicit confirmation. Admin can mark a loan defaulted (items stay held).
- **Karigar job work** (owner/admin): metal is issued to a karigar for a job (optionally out of raw metal stock), finished goods are received with the labour charge (optionally into a combined stock lot), unused metal is returned, labour is paid. Everything is in fine weight; when a job is closed the wastage (given − goods back − returned) is fixed.
- **SMS**: customers' birthday/anniversary greetings go out automatically at 09:00 IST (once per customer per year); reminders about dairy instalments, dues and loans are sent by the owner from the Reminders page. Opted-out customers and invalid numbers are recorded as "not sent". With no gateway configured, messages are queued and shown but not sent.
- **Reminders** are worked out from live records and disappear when dealt with; only hand-written notes are stored.

### Custom orders
Jewellery made for one customer: **New → With karigar → Ready → Billed**, or **Cancelled**. Money, metal and stock stay in the books that exist already; the order only joins them.
- **The order**: customer, what is to be made, gold (karat) or silver (purity), pieces, estimated weight and cost, delivery date, remark, up to 8 photos of sample designs. Everybody who sells can take one, for his branch. Number `PREFIX-CO-FY-000001`. Estimates bind nobody.
- **Advance**: it is the customer's ordinary advance (own receipt number, day book, cash report) with the order's number in the note. More can be added until the order is billed or cancelled. When the customer is chosen for another bill, the till says how much of his advance was paid for an order.
- **Karigar** (owner, admin): giving him the order opens a karigar job for it. Metal is given and returned on that job as always. Another karigar can take over only while the first has no metal and no labour open.
- **Ready** (owner, admin): the real weight leaves the karigar's metal account and his labour is added to what we owe him, in the same step. The piece does **not** become stock: it waits for its customer, and the page shows it under *Ready*. *Receive goods* and *Close the job* are therefore refused on the job of an order while the karigar has its piece, also when it went back to him. *Needs a change* gives the piece back: its weight and labour are taken back and entered again later. An order that no karigar made can be marked ready by the counter, without labour.
- **The bill** is a normal bill: the real weight, the rate of the day, the branch's standard making charge (all can be changed as on any bill), GST, returns. The advance is taken off by itself, up to what is payable; what is left stays the customer's advance. If a part of it was used elsewhere or paid back, the till says so. The bill names the order, and finishing it closes the order in the same transaction, so an order is billed once. It needs a connection. A bill for the order must have its piece on it and be for the same customer.
- **Where the piece came from** is known when a karigar made it, so the owner is not asked for the source as with other items typed on a bill. Without a karigar he is.
- **Cancelling** (owner, admin): the advance stays in the customer's account, for another bill or to be paid back there. A job without open metal is closed; otherwise it stays open as an ordinary job. A finished piece goes into combined stock.
- **Papers**: a slip for the customer (order, estimate, advance, day) and one for the karigar with the designs, without price and customer. What the karigar earns is shown to owner and admin only.
- **Reminders** list open orders from 7 days before the delivery date.

### SMS gateway settings (environment)
`SMS_PROVIDER=HTTP` and `SMS_GATEWAY_URL` (placeholders `{{to}} {{message}} {{templateId}} {{sender}}`), `SMS_GATEWAY_METHOD`, `SMS_GATEWAY_HEADERS` (JSON), `SMS_GATEWAY_BODY`, `SMS_GATEWAY_CONTENT_TYPE`, `SMS_SENDER_ID`, `SMS_SUCCESS_REGEX`. `SMS_PROVIDER=CONSOLE` only logs (development). Other: `SHOP_NAME`, `SCHEDULER_ENABLED`, `LOAN_MAX_LTV_PCT`, `LOAN_CASH_LIMIT_PAISE`.

## Offline bills and dairy instalments

A bill saved on a till or phone while offline can be GST or without GST, exactly like a bill made with a connection, and carries that choice to the server together with any rate typed for the bill. The server applies the same rules as always: no GST in an unregistered branch, and a typed rate only from the owner or admin and within 25% of the branch's rate at the time of the sale. A bill that names no tax mode is taxed by the branch's setting. Bills that an older server refused for naming a tax mode are sent again automatically under the same id, so they are applied once.

**A bill the server cannot finish by itself** (its price differs because an item or a rate had changed, the discount is above the staff limit, …) is kept as a draft and shown to the owner under **Sync → Needs your decision**, with the customer, the items, what was paid and the server's price. **Finish at the amount paid** keeps the date and rates of that sale; the difference goes onto the bill as discount (the customer paid less) or as less discount, then a higher making charge (paid more). The bill keeps both amounts and who decided. The device that made the bill gets the official number by itself.

**Dairy instalments** can be collected on the web till without internet, for schemes of the till's own branch. The customer gets a provisional slip; the instalment is recorded once, for the day it was taken, and the official receipt number is given when it is sent.

## Signing in

A device stays signed in for as long as it is used; after 7 days without use it asks for the password again (`REFRESH_TTL_DAYS`). One login can be used on up to ten devices or browsers; an eleventh signs out the one that was not used for the longest time. Weak internet, several tabs of one browser or several devices at once never sign anybody out. If a copied sign-in is noticed, only that one device is signed out. Changing a password or switching a user off signs out all devices of that user.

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

A customer can deposit fine gold/silver with the shop and later use it on a bill (after tax, like the other adjustments, valued at that day's rate) or withdraw it. The account is an append-only statement with guarded balances; an admin can correct it. When such a bill is returned, the value of the metal on that bill is paid back or kept as advance (section 4). Raw metal can be sent from one branch to another and its stock corrected (owner/admin).

## Accounting books (Reports page)

Working statements for your accountant, built from existing records (nothing stored twice): cash book and UPI/card/bank book (per branch, with opening and running balance), GST summary (collected less paid on purchases, by day/month/year/financial year; bills of supply shown apart; credit notes subtracted), HSN summary, income and spending, and balances today (admin).
- They are **not filed returns** and the income statement is **not a profit-and-loss**: the cost of each piece sold is not tracked, so profit cannot be worked out.
- **IGST is not handled** (decided: skipped). All sales are treated as within the state.
- Balances today leave out dairy schemes and loans, and do not value inventory.

## WhatsApp

A WhatsApp button on a bill and on a customer opens WhatsApp with the message ready (wa.me link) and a person presses Send. Nothing is sent by the server and files cannot be attached automatically (download the bill PDF and attach it). Customers marked "do not message" are not offered the link. Automatic WhatsApp sending would need a WhatsApp Business provider and is not included.
