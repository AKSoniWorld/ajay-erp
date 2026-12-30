# Offline sync protocol (for the PWA / POS client)

**Goal:** the POS keeps selling with no internet; everything is sent to the server when the connection returns.

## What lives on the device (IndexedDB)
`products`, `categories`, `customers`, `rates`, `stock` (this branch), `dairy` (scheme balances), `outbox`, `meta` (per-collection `nextSince`).

## Pull (online, on login and every ~60 s)
`GET /api/v1/sync/pull/{products|categories|customers|stock|dairy|rates}?branchId=…&since=<nextSince>&limit=500`
→ `{ items, hasMore, nextSince, serverTime }`. Upsert every item by `_id`; store `nextSince`; if `hasMore`, call again immediately. Rows equal to `since` are re-sent on purpose (safe to upsert). `rates` returns one object `{ GOLD_24K|GOLD_22K|GOLD_18K|SILVER: { SALE|EXCHANGE|MARKET: { id, ratePerGramPaise, at } } }`. `stock` needs `branchId`.

## Selling offline
Price on the device from cached `products` + `rates` using the same rules as the server (net g × grade rate + making, 3% GST unless the bill is without GST (always so in an unregistered branch), old metal = fine weight × 22K exchange rate, rupee round-off). Print a **provisional receipt** `OFF-<deviceId>-<n>` — it is not a tax invoice. Queue an operation:

```json
{ "clientUuid": "<uuid v4>", "type": "SALE",
  "payload": { "branchId": "…", "customerId": "…" | omitted, "customer": { "name": "…", "mobile": "…" } (new customer),
    "lines": [{ "productId": "…", "qty": 1 }], "exchanges": [...], "dairy": [{ "schemeId": "…", "amountPaise": 0, "confirmForfeitBonus": false }],
    "advancePaise": 0, "taxMode": "GST" | "NON_GST", "rateOverrides": { "GOLD_22K": 700000 } (owner/admin), "payments": [{ "mode": "CASH" | "UPI" | "CARD" | "BANK", "amountPaise": 0, "ref": "cheque or transfer number" (optional) }], "allowDue": false,
    "clientTotals": { "finalPayable": 7725000 }, "offlineAt": "<ISO time of the sale>", "provisionalNo": "OFF-D1-12", "remarks": "…" } }
```
A line can also carry `huids`, `makingType` with `makingValue`, and:
- `photo`: address of a picture that was sent to `POST /uploads` before (needs a connection). Without it the server puts the main photo of the product on the bill. `printPhotos: false` on the bill switches the photos off.
- `newItem`: an item that is not in the system: `{ "name", "metal": "GOLD"|"SILVER"|"DIAMOND", "karat" | "purityPct", "grossMg", "netMg"?, "stoneValuePaise"?, "hsn"? }`, with `makingType` and `makingValue` on the line. `productId` is then a **new** 24-character hex id made by the device (`newRecordId`), and the server saves the piece under it when the bill is finished. The rules are in `packages/shared/src/new-item.ts` (`newItemProblem`, `productOfNewItem`), used by the server and the till.

A product may have **no `subcategoryId`**.

A category (main: `parentId: null`; subcategory: the `_id` of its category) has `places` (where it is offered: `GOLD-LADIES`, `SILVER-BACHHA` …; a subcategory without any is offered wherever its category is) and can have `pictures` (address of a picture for a place, or under `ALL` for everywhere) and `code`. A hidden one comes with `active: false`.

A product can have `group` (`LADIES`, `GENTS`, `BACHHA`, `OTHERS`). With `customMaking: false` its own `makingType` and `makingValue` do not count: use `standardMaking[metal]` of the branch (`GET /branches`), and no making charge when that is missing (`withMaking` in `packages/shared/src/catalogue.ts`).

`taxMode` is what the customer was billed with; without it the branch's setting applies, and `GST` is refused for an unregistered branch. Also queued: `{ "type": "DAIRY_PAYMENT", "payload": { "schemeId", "amountPaise", "mode", "ref" } }`.

## Push (online)
`POST /api/v1/sync/push { deviceId, ops: [ … up to 100 … ] }` → `{ results: [ { clientUuid, status, … } ], serverTime }`, in the same order. Send the outbox in creation order; replay is always safe (same `clientUuid` → same result, never a second sale).

| status | meaning | device action |
|---|---|---|
| `APPLIED` | done; `invoiceNumber` (official) / `receiptNo` returned, stock updated | replace the provisional number with `invoiceNumber`; remove from outbox |
| `NEEDS_REVIEW` | the server priced it differently (`error` says how) or could not finalize; a draft was kept | keep it, show "the owner has to check it", and push the same op again now and then: once the owner has finished it the answer is `APPLIED` with the `invoiceNumber` |
| `RESOLVED` | the owner handled it another way | show "handled by the owner" |
| `FAILED` | rejected (bad date, no permission, invalid payload, dairy not usable…) | keep in outbox, show `error`; fix and re-send with the **same** `clientUuid`, or give up |
| `PROCESSING` | another request is applying it | retry shortly |

Rules the server applies: priced with the rates **in force at `offlineAt`**; `offlineAt` must not be >5 min in the future or >30 days old; a discount above the staff limit of the branch is held for review, never lost; stock may go **negative** (invoice flagged `negativeStock`); customers are matched by mobile (an existing record is never overwritten).

## Conflicts
Masters (products, customers, rates…) are changed only on the server — **last write wins**, every change is in the audit log; devices never push master edits. Invoices, dairy payments and ledgers are append-only, so they never conflict.

## Review queue (owner/admin)
`GET /api/v1/sync/ops` (default: `NEEDS_REVIEW` + `FAILED`, scoped to the user's branches), each with `sale` (customer, amount and payments on the device, the server's price) or `dairy`. `POST /api/v1/sync/ops/:id/finish` finishes a held bill at the amount the customer paid, with the date and rates of the sale (`PosService.finishAsCharged`); a second call gives the same bill. `POST /api/v1/sync/ops/:id/resolve { note }` when it was handled another way.

## UI
Status pill: Online · Offline · Syncing n · Review n · Failed n (retry button). Show offline receipts clearly as provisional.

## What the web app queues today
`SALE` (new customers are sent inline with the sale) and `DAIRY_PAYMENT` (`schemeId, branchId, amountPaise, mode, ref, offlineAt, provisionalNo`; recorded for the time in `offlineAt`). Advances, account receipts and all other entries need a connection. A device must have opened the app online at least once so its local copy (products, customers, rates, stock, dairy balances) exists. Provisional receipt numbers look like `OFF-<device>-<n>` and are never tax invoices; the official number is issued when the sale is accepted.


**Finishing a bill with a connection** uses the same id. The till creates the draft with a `clientUuid`, keeps a copy of the bill in its outbox, then calls `/finalize`. A clear answer (done, or a 4xx refusal) removes the copy. With no clear answer (connection lost, 30 s without an answer, 5xx) the same bill goes through `/sync/push` under the same `clientUuid`, where the server finds the draft or the finished invoice. The cashier is never asked to finish it a second time, and closing the page in the middle does not lose or repeat it. The rule lives in `finishOnce` in `packages/shared/src/offline.ts`.

**Money, metal and stock entries** take an optional `requestId` (up to 60 characters). The same id is recorded once: a repeat returns the first answer with `savedEarlierAt`, and the same id with other details, or for somebody else, is refused with `ALREADY_SAVED` (409).
- **Which ones:** customer advances, refunds, due payments and corrections; dairy instalments, new schemes and corrections; supplier payments, metal payments, rate cuts and corrections; purchases; loans and loan payments; karigar jobs, payments, metal given, goods received and metal returned; shop expenses and other cash entries; metal account deposits, withdrawals and corrections; raw metal transfers and corrections; gold conversions, rate-locked advances and corrections; loyalty corrections; stock corrections, opening stock, combined stock, stock transfers, loose stones and new products. `POST /bulk-stock/:id/convert` does the same with its `opId`. Actions that can only happen once by nature (cancel, void, close, release, approve) need no id.
- **On the server:** use `saveOnce(conn, what, dto, work)` from `common/utils/once.ts` in place of `conn.transaction(work)`. It writes the id to the collection `once_entries` in the same transaction as the entry. Customer payments and dairy instalments keep the id on their own ledger row instead.
- **In the web app:** use `useSaveOnce` (`offline/saveOnce.ts`) in place of `useMutation`, and show `<UnsureWindow>` while `unsure` is set. The entry and its id stay on the device until the server gives a clear answer. A lost connection, no answer within 30 s or a 5xx is not a clear answer; for an entry that was already tried, neither is 401, 403 or 429, because these come before the server looks at it. Entries still waiting are listed on the Sync page. The phone app follows the same rule for due payments.
- A queued `DAIRY_PAYMENT` uses its `clientUuid` as the `requestId`.

## The Android phone app
The Android app (repo `ajay-jewellers-android-app`, version 3.7 and later) is a second client of this protocol, next to the web till.
- **Pull**: `products`, `categories`, `customers`, `dairy` (3.11), and the branch's own `rates` and `stock` (`branchId`), every minute while it is open.
- **Selling with a connection**: `POST /pos/invoices` with a `clientUuid`, then `/finalize`, so stock is checked. If the answer is lost at any point, the same bill is pushed later as a `SALE` with the **same `clientUuid`**; `createDraft` then finds the existing invoice, so it is never recorded twice.
- **Pricing without a connection**: `erp/Pricing.java` in the app is a copy of `packages/shared/src/pricing.ts`. **Change both together**, or bills made offline end up in *Needs review*.
- **Items that are not in the system**: typed on the Sell screen and sent as `newItem`, with and without a connection. `erp/NewItem.java` follows `packages/shared/src/new-item.ts`; change both together.
- **Photos**: a photo taken for a bill goes to `POST /uploads` at once (needs a connection), its address to the line's `photo`. `printPhotos: false` is sent when they are switched off.
- **Items**: `POST /products` with `branchId`, `openingQty` and `huids` in one step; `POST /inventory/adjust` with `huids` for more pieces; `POST /huid` for pieces that are in stock already.
- **Tax mode**: always sent, so a bill without GST can wait on the phone like any other.
- **HUID**: chosen from `GET /huid?status=IN_STOCK&productId=…&branchId=…` while billing, sent as `huids` on the line. An item with `huidRequired` cannot be billed until its list has been loaded.
- **Staff discount limit**: `staffDiscount` from `GET /branches`, checked on the phone with a copy of `staffDiscountAllowed`. The server checks again; a bill made offline above the limit is held for the owner.
- **PAN and GSTIN**: a PAN is sent as `pan` with a new customer, or in the `customer` object of an offline `SALE` (where `gstin` is accepted too). It fills an empty field and never replaces one. The app changes both on its Customers screen.
- **Returns** (owner/admin, needs a connection): `POST /pos/invoices/:id/return-quote` with the chosen `lines` gives the value, `POST /pos/invoices/:id/credit-note` saves it. The app keeps the request with its `requestId` until it has a clear answer, and sends the same one again if the answer was lost. Without `lines` everything that is left is returned.
- **UPI QR**: made on the phone from `upi` in `GET /branches` (`upi://pay?pa=…&am=…`), the same as `upiLink` in `packages/shared`.
- **Rate reminder**: from `at` of each selling rate in `/sync/pull/rates`, the same rule as `ratesNotSetToday`. It never blocks a bill. `POST /rates/same-today` (admin) and `POST /rates/branch/:id/same-today` (owner) confirm the old rate.
- **Held bills**: the phone sends a bill that is in *Needs review* again with every sync. The server only answers how it stands, and `APPLIED` or `RESOLVED` clears it from the phone.
- **Vendor of an item** (3.8, owner and admin): `supplierId` of a product, optional. The list comes from `GET /suppliers`, a new one is added with `POST /suppliers`. `GET /products/:id` gives the vendor's name to owners and the admin only. `supplierId` is sent only when it was chosen or changed.
- **Dairy savings** (3.11): `POST /dairy/schemes/:id/payments` with a `requestId`; without a clear answer the same id is pushed later as the `clientUuid` of a `DAIRY_PAYMENT`. Savings used on a bill are sent as `dairy` on the draft or the offline `SALE`, with `confirmForfeitBonus` when the customer agreed to lose the bonus; until the bill is settled the phone keeps that amount reserved. `erp/Dairy.java` follows `apps/api/src/engines/dairy.engine.ts`; change both together. New schemes need a connection (`POST /dairy/schemes`).
- **Only on the pages under Advanced** (below): conversion of dairy savings to gold and corrections of a dairy balance, advance, gold entitlement, metal account and loyalty points used on a bill, a rate or making charge typed for one bill, loans, supplier accounts, purchases, transfers, karigars, day book, reports, the source of items typed on a bill, and everything of the admin.

### Pages of the ERP inside the app (3.13)
The app's menu **Advanced** opens the web panel's own pages in a window inside the app, so every feature is there with one set of rules. They need a connection.
- **Recognised by** `window.AjayApp` (`lib/phone.ts`), which only the app provides. The other side is `ErpPageActivity.java` in the app's repo; change both together. `/in-app.json` tells the app that this ERP is new enough (`pagesForTheApp`: 1 = the pages, 2 = custom orders too; the app asks for the number that a page needs, `ErpScreens.level`); an older one answers with its start page.
- **Sign-in**: the page gets the app's user, branch and access token, and asks the app for a new token when one is refused. The refresh code never leaves the app: used twice, it would end the session. Nothing of it is stored in the page.
- **No second offline copy**: the page has no service worker and downloads no catalogue. Its outbox still works for a bill that is cut off while it is being finished and for `useSaveOnce`; the app is told how many entries are open and does not let anybody sign out before they are settled.
- **Files and prints** go to the phone: PDFs are opened, reports and *Send* open the share list, tags use Android's print screen.
- **Look**: `app/PhoneFrame.tsx` leaves out the header and the menu. The rules under `.in-app` in `index.css` turn tables with more than three columns into cards (`lib/phoneTables.ts` reads the headings) and windows into sheets. A new page needs nothing extra if it uses the usual `<table>` with a `<thead>` and `Modal`.
- **A new page in the menu** (`lib/nav.ts`) also goes into the app's `erp/ErpScreens.java`.
- **Custom orders** (3.14) are such a page with its own row in the app's menu: `/orders`. Its bill is made on `/pos?order=<id>`. A bill sent with `orderId` closes the order; the order's piece is the line whose `productId` is the order's id. The app's own till does not send `orderId`.
