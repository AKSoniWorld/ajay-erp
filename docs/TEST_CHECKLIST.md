# Test checklist — run this by hand before the first real bill

About an hour on the real server, with demo data (`SEED_DEMO=true`) or a few real products. Tick each line. Anything that does not behave as written is a bug — write down the screen, what you did, and the red message.

Use three accounts: **Admin**, an **Owner** of branch A, and **Sales staff** of branch A. Have two branches (A registered for GST, B unregistered) and a label printer.

## A. Setup (Admin)
1. [ ] Sign in; change the Admin password.
2. [ ] **Branches**: A = GST registered with a valid GSTIN; B = not registered. A wrong GSTIN is refused.
3. [ ] **Rates**: set SALE (24K, 22K, 18K, Silver), EXCHANGE (gold, silver), MARKET (24K gold, silver). Changing a rate by more than 10% asks for confirmation.
4. [ ] **Staff**: create the Owner and the Sales staff for branch A. Staff cannot see Rates edit, Branches, Staff or Audit in the menu.
5. [ ] **Products**: add a 22K gold chain (gross 10.000 g, net 10.000 g, making ₹ per gram), a silver anklet, and a piece with a stone value. Each gets a SKU and a QR.
6. [ ] Opening stock: 5 of the chain at A.
6a. [ ] Add a ring with a category but **no subcategory** and **no opening stock** → it is saved and has 1 piece at A.
6b. [ ] Add an item with **This item has a HUID** ticked and two HUIDs typed → 2 pieces, and both HUIDs are listed on its page. Open it again, **Add to stock** 1 piece with its HUID → 3 pieces.
6c. [ ] **Categories** → **Upload many pictures**: choose the pictures and their metal, **Save** → they are listed with their pictures. Do it once more → nothing is added twice. On the phone, pull down to sync → the same categories under that metal; the row Ladies, Gents, Bachha, Others chooses among them.
6d. [ ] Hide a category with a product in it → refused. Hide an empty one → it is gone from the lists; add the same name again → it is back.
6e. [ ] **Making charge**: set ₹ per gram for gold and % for silver. Add a silver Payal for ladies **without** the tick *Custom making charge* → its code is `SIL-LAD-PAY-…`; on a bill its making charge is that % of the metal value. Add one **with** the tick → its own charge. Change the standard charge → the first one follows, the second does not, a finished bill neither.
6f. [ ] On the phone: add an item, press **Save and add next** → only photo and weight are asked again, and the code of the saved item is shown.
7. [ ] **Print tag**: test tag, then the chain's tag. Size is right; the QR scans with a phone and reads `AJ:<SKU>`.

## B. Selling at branch A (Sales staff)
8. [ ] Scan the chain's QR → it is added. Add the silver anklet by search.
9. [ ] Hand-check one line: net weight × rate + making. The screen matches your calculator.
10. [ ] GST appears (3%); net payable is a **whole rupee** with a *Round off* line.
11. [ ] Pay by split Cash + UPI that does **not** add up → Finish is disabled. Make it add up → bill finishes; PDF shows GST invoice, correct number (`PREFIX-FY-000001`), amount in words.
12. [ ] Stock of the chain dropped by 1.
13. [ ] **Old gold**: add 10 g gross, 1 g less, 91.6% → fine weight 8.244 g shown; amount = fine × exchange rate; it is subtracted from the total. The PDF shows only the amount (no weights, purity or rate).
14. [ ] Staff cannot leave a due; Owner can ("Leave … as customer due").
15. [ ] **Staff discount limit**: as Owner set 5% and ₹2,000 (*Money → Staff discount limit*). As Staff give ₹2,000 off a ₹77,250 bill → fine; ₹2,001 → refused with the reason; making charge 0 → refused. As Owner the same bill is accepted.
15a. [ ] **Without GST** at branch A as Staff → bill of supply with a `…-BS-…` number and no GST; Reports show it apart from the GST bills.
15b. [ ] Add a **PAN** to a customer → it is printed on the next bill. A wrong PAN is refused; an empty one is fine.

15c. [ ] **Photos**: bill an item that has a photo → the photo is on the line and on the A4 invoice. Take another photo for the same item on the next bill → the new one is printed there, the product keeps its own. Untick the photos → invoice without photos. 80 mm never has photos.
15d. [ ] **Item not in the system**: as Staff bill a "Test payal", silver, 5 g, with a making charge and a HUID → the bill is finished and prints like any other. As Owner: *Products → Only items typed on a bill* lists it with 0 pieces. Return it → 1 piece, and it can be found while billing.
15e. [ ] **Its source**: open that item. *Vendor* with *Enter the purchase too* ₹500 → the vendor's cash balance is ₹500 higher and no stock is added. Bill two more such items, once with *Combined stock* → the lot has one piece less; *Take off* → it is back. Once with *Another branch* and its item → the owner of that branch sees the request, presses *Yes, it was our piece* → his stock is one less.
15f. [ ] **Vendor**: add a product with *Add new vendor* → it is on the product and on the vendor's page. As Staff open the same product → no vendor is shown.

## C. Customer accounts and dairy
16. [ ] Receive an **advance** ₹5,000 → receipt prints. Use ₹2,000 of it on a bill → advance tile drops to ₹3,000.
17. [ ] **Dairy**: Owner creates a bonus scheme (11 months, ₹1,000). Collect 2 instalments in one go → receipt; paid 2 of 11.
18. [ ] Use ₹500 of the dairy balance on a bill → the system asks to confirm the **bonus will be cancelled**; confirm → scheme shows bonus cancelled.
19. [ ] Customer page: statements for advance, due, dairy and purchases agree with what you did.

### Custom orders
C1. [ ] As Staff: **Custom orders → New order** for a new customer. A mobile number with 9 digits, or one that starts with 1, is refused with the reason; `+91 98765 43210` is accepted. Add two design photos and ₹20,000 advance → the order opens; the slip shows estimate, advance and day; the day book has the advance.
C2. [ ] As Owner: give it to a karigar, **Give metal** 12 g → the karigar page shows it. **Send the work to the karigar** → the slip has the designs, no price and no customer.
C3. [ ] **Ready** with 10.250 g and ₹1,500 labour → his gold goes down, his labour goes up, no new combined stock.
C4. [ ] **Make the bill** → customer, weight, making charge and advance are there. Finish → the bill shows the order number, the order shows the bill number, and the customer's advance is used.
C5. [ ] A second order: **Cancel** → the advance is still in the customer's account.
C6. [ ] **Needs a change** on a ready order: *Close the job* is refused on the karigar page until the piece is ready again.
C7. [ ] On the phone: menu → *Custom orders* → the same steps; *Add photo of the design* offers camera and gallery.

## D. Bill types, returns, integrity
20. [ ] Switch to branch B and make a bill: it is a **bill of supply** (no GST, `…-BS-…` number).
21. [ ] Owner: **Return items** on a bill with two items → return one: its price, share of discount and GST are shown; stock and HUID come back; credit note issued. Return the other later → both credit notes together equal the bill. Staff do not see the button.
21a. [ ] Return a bill that was paid partly with **old gold** → the full value is given back as money or advance; the old gold stays in raw stock. Return a bill with a **due** → the due goes down first.
21b. [ ] Pay a bill by **Bank / cheque** with a number → it is in the day book and in the *UPI, card and bank book*, not in the drawer cash.
21c. [ ] Set the branch's **UPI ID**, make a bill with UPI, press **Show UPI QR**, scan it with a phone → the right name and the exact amount are filled in. Pay ₹1 once to check the account.
21d. [ ] Add a **GSTIN** with one wrong letter to a customer → refused. With the right one → printed on his GST bill, not on a bill without GST.
21e. [ ] In the morning, before setting the rate → *Today's rate is not set* on Home, New bill and the phone. Press **The rate is the same today** → it goes away everywhere within a minute.
22. [ ] **Check integrity** on a bill → "Intact".
22a. [ ] **Paper size**: print the same bill on A4, A5 and 80 mm (selector next to *Print*) → all show the same facts; A5 is half the page, 80 mm fits the thermal roll. Print an advance receipt on A5 (default) and on A4. Change the branch default under Branches → *Paper for printouts* and print again → the selector starts on the new default.

## E. Offline
23. [ ] Open the app once online on the till. Turn the internet **off**.
24. [ ] New bill: yellow *Working offline* bar; search, scan, price, finish → "Saved on this device"; print the provisional receipt (no weights/rates of old metal).
25. [ ] Turn the internet **on**: the Sync pill empties; the bill now has an official number under Bills; stock is right.
26. [ ] Change a rate (Admin) while a till is offline with a saved bill made *before* the change → on sync the bill is accepted at the old rate (the one in force when it was made).
26a. [ ] Take a till offline, change an item's making charge from another device, bill that item offline, go online → the bill is under *Sync → Needs your decision*; press **Finish at …** → it has a number, the date of the sale, and the amount the customer paid. The till shows the number after a minute.
26b. [ ] Offline: Dairy → Collect 1 instalment → slip printed. Online again → one payment on the scheme, with a receipt number.
26c. [ ] Open the app in two tabs and on a phone with the same login. Work for an hour, switch the internet off and on a few times → nobody is asked to sign in again.
26d. [ ] Offline: bill an item that is not in the system → after the internet is back the bill has a number and the same amount.

## F. Stock, transfers, suppliers
27. [ ] **Transfer** 2 chains A → B, without the admin: owner A sends (A's stock drops at once); owner B sees the notice on his home page and accepts (B's stock rises). Send one more and reject it as B with a reason → A's stock is back. Send one more and take it back as A. Staff have no Transfers page.
27a. [ ] **HUID**: give two of three chains a HUID, transfer one of these → the sender chooses the HUID. After *Accept*, staff at B can choose it on a bill, on the web and on the phone; A no longer sees it.
28. [ ] **Correct count** on a piece with a reason → shows in Movements.
29. [ ] **Supplier**: new purchase of the chain with *fine weight* ticked, plus a ₹ making → cash and fine gold owed shown; stock rises. **Pay cash** to settle part of the gold at the market rate → fine owed drops by amount ÷ rate. **Rate cut** converts cash owed to fine. **Give metal** from old-metal stock works only if enough is on hand.
29a. [ ] **Pay** a supplier by Bank → it is in the day book.
29b. [ ] **Close a day**, then add an expense to it as Owner → refused; as Admin → accepted, and the day shows that it changed.

29c. [ ] **Loan** (Owner): ₹50,000 with interest ₹1,000 a month → the % shows 2. Add two photos of the item. The pledge slip shows the photos, the interest per month, the interest until the due date and the total.
29d. [ ] Collect ₹5,000 on the loan → **Print the slip** and **Send to customer** work (try the second one on a phone with WhatsApp). The slip shows interest, principal and what is still owed. Open the loan again → **Slip** in the history prints the same one.

## G. Reports, audit, public
30. [ ] **Reports → Sales** for today: totals equal the sum of the bills; GST and bill-of-supply rows are separate. Download CSV (opens in Excel) and PDF.
31. [ ] Admin **Business overview** shows the figures above (sales, stock, dairy, old metal, dues).
32. [ ] **Audit trail** lists today's changes with the right person; passwords never appear.
33. [ ] `https://<site>/catalog` in a phone browser with **no sign-in**: pieces show with no prices and no counts; the WhatsApp button opens a chat with the piece named.

## H. Safety
34. [ ] A Sales staff cannot open `/branches`, `/users`, `/audit`, `/rates` edit (they get nothing or a refusal).
35. [ ] Sign out and sign in again; an expired session sends you to the sign-in page, not an error screen.
36. [ ] Restore a backup onto a spare database once (`DEPLOYMENT.md` §4) and open it.

**Go-live only when every line passes.**
