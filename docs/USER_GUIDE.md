# User guide — Ajay Jewellers system

Written for the people at the counter and in the office. Technical setup is in `DEPLOYMENT.md`; the reasons behind the rules are in `BUSINESS_RULES.md`.

## Every morning (Admin)
1. Sign in and open **Rates**. Update the SALE rates (Gold 24K / 22K / 18K, Silver), the EXCHANGE rates (old gold and old silver) and, if you deal with suppliers that day, the MARKET rates. Give a reason; a change of more than 10% asks you to confirm.
2. The rate strip at the top of every screen shows today's rates to everyone. Until the rate is set for the day, a yellow note says *Today's rate is not set*. If nothing changed, press **The rate is the same today**.
3. Make sure every till has been opened **once with internet** today, so it has the latest copy for offline use.

## Making a bill (New bill)
1. **Find the piece**: scan the QR on the tag (handheld scanner, or the camera button on a phone/tablet), or type its name or SKU (`F2`). Items out of stock cannot be added.
   - **Item not in the system:** press **+ Item not in the system**, type its name, metal, karat and weight (making, stone value, HUID and photo are optional) and press **Put on the bill**. *Change details* corrects it before the bill is finished. The system records the piece by itself.
   - **Photos:** the photo of the product is on the line. **New photo** under the item takes another one for this bill only. Untick *Print the photos on the invoice* for a bill without photos.
2. **Customer** (`F3`): search by name or mobile, or add a new one. A bill needs a customer.
3. Change the quantity with − and +. The amount on each line and the totals update by themselves.
4. **Old gold or silver** (`F4`): choose the metal, type gross and less weight (net is worked out), the purity, and you see the fine weight and the amount. The rate is the shop's; you cannot change it.
5. **Dairy savings** (`F5`): if the customer has a scheme with a balance, enter how much to use. If it is a bonus scheme that is not complete, the system asks you to confirm that the bonus will be cancelled — ask the customer first.
6. **Advance**: if the customer has advance money with us, enter how much to use.
7. **Payment** (`F8`): pick Cash / UPI / Card / Bank or cheque; add another line to split. For UPI, press **Show UPI QR**: the customer's app opens with the shop's UPI ID and the exact amount. Check that the money has arrived before you finish. The amounts must add up to the net payable. Owners and the Admin can leave the balance as a *customer due*.
8. **Finish** (`F9`). Print or open the PDF. `Enter` starts the next bill.

**Paper size:** next to every *Print* button there is a small paper selector: A4, A5 (half of A4) or 80 mm (thermal roll). It starts on the branch's setting; change it for one print if you wish. The Admin sets the defaults on the Branches screen (*Paper for printouts*).

Good to know: the net payable is always a whole rupee, with the small difference shown as *Round off*. In a GST-registered branch choose **GST bill** or **Without GST** for each bill; an unregistered branch always makes a *bill of supply* with no GST.
**Discount:** sales staff see how much they may take off the bill. The admin or the branch's owner sets this under **Money → Staff discount limit**. A lowered making charge counts too. For more, ask the owner to make the bill.
**PAN:** you can add it to a customer (optional). It is then printed on that customer's bills. A **GSTIN** can be added too, for a customer who buys for a business; it is printed on GST bills.

## Custom orders (jewellery made for one customer)
Open **Custom orders** (on the phone: menu → *Custom orders*).
1. **New order**: choose the customer, or press *New customer* and type name and mobile number. Then what is to be made, gold or silver, karat, estimated weight and cost, delivery date, remark, photos of the design, and the advance. Under the cost you see what the metal is worth at today's rate. Print or send the **order slip**.
2. **Give to a karigar** (Owner/Admin): choose him and the day. **Give metal** writes down what he takes. **Send the work to the karigar** shares a slip with the designs; it shows no price and no customer.
3. **Ready: the piece is back** (Owner/Admin): type the real weight and his labour. Tick *All left-over metal is back* when his job is settled. **Tell the customer on WhatsApp** opens a message.
4. **Make the bill**: the till opens with the customer, the piece with its real weight, and the advance already taken off. Check the making charge, take the rest of the money and finish.

If something has to be altered, or the weight was typed wrongly, press **Needs a change**. **Cancel the order** keeps the advance in the customer's account. Late orders are counted in red, and everything that is due soon is under **Reminders**.

## When the internet is down
New bill keeps working. A yellow bar says *Working offline*. Prices are worked out on the device with the last saved rates, and the bill is saved on the device ("Saved on this device") with a **provisional receipt** (OFF-… number) — give that to the customer; it is not a tax invoice. Advance balances are not available offline. **Dairy** also works: find the scheme, press **Collect**, print the slip.
When the connection returns the bills are sent by themselves (see the **Sync** pill at the top). The official bill number is issued then. If a bill cannot be accepted — for example the rate changed in between and the amount no longer matches — it appears under **Sync → Needs your decision**. An Owner or the Admin sees what the customer paid and what the system expected, and presses **Finish at ₹…, as the customer paid**. The date of the sale is kept.

## Returns and mistakes
Open **Bills**, find the bill (by its number, or the customer's name or mobile), and (Owner/Admin) press **Return items**. Choose what came back (and its HUID, if only some pieces came back). The screen shows what it is worth on that bill. If the bill is not fully paid, that part comes off the due first. The rest you pay back or keep as the customer's **advance**. Give the reason and press **Take the items back**: the pieces are in stock again and a numbered credit note is made. Old gold stays with the shop; its value is part of the amount. For an exchange, keep the amount as advance and make a new bill that uses it. **Check integrity** confirms a bill has not been altered.

## Customers and their accounts
Open **Customers**. Each customer shows four tiles — advance, due, dairy, purchases — each with its own statement. **Receive advance** and **Collect dues** give a numbered receipt (Print receipt). The Admin can refund an advance (Owner too) or correct and write off a balance, with a reason.

## Dairy savings
**Dairy** lists all schemes. Owner/Admin: **New scheme** — customer, start date, monthly amount, 6 / 11 / 12 months, normal or bonus. On a scheme page press **Collect instalment**, choose how many months (paying ahead is fine), take cash/UPI/card and print the receipt. The page shows paid, usable balance, missed months, and whether the bonus is pending, added or cancelled.

## Categories
Every product has a **metal** (Gold, Silver, Diamond), a **group** (Ladies, Gents, Bachha, Others), a **category** (Ring, Payal …) and, if you like, a **design** (Dulhan Payal …). A category exists only once: Ring serves gold and silver, ladies, gents and children. **Categories** (Owner and Admin) is where you tick where it is offered. The phone app shows the same after its next sync, about a minute later; nothing has to be installed again.
- **Add category**: name, ticks (rows Gold, Silver, Diamond; columns Ladies, Gents, Bachha, Others), 3-letter code, position in the list, picture. **+ Add design** adds one to a category; without ticks it is offered wherever its category is.
- **Pictures**: each ticked place can have its own, so that Ring shows another picture for gents than for ladies. Tap a picture to choose another one. Without a picture the phone shows the photo of the newest item.
- **Code**: part of the product codes, RNG in `SIL-LAD-RNG-0001`. The ERP proposes one. It cannot be changed any more once a product has it on its tag.
- **Edit** changes a name; products stay in the category. **Hide** takes it off the lists; it is refused while products are in it. Adding the same name later brings it back.
- **Upload many pictures**: choose the metal and many files at once, look at the list, press **Save**. The file name says where a picture belongs: `Ring (Gents).jpg` is the category Ring for gents, `Payal - Lari Payal (Ladies).jpg` is the design Lari Payal of Payal. In front there can be numbers for the position, and in square brackets the code: `05 Payal [PAY] - 2 Lari Payal (Ladies).jpg`. Categories that do not exist are added; the ones you have keep their name and picture, unless you tick **Replace pictures that are there already**. You can do it again at any time: nothing is added twice.
- Subcategories such as *Ladies Ring* or *Gents Chain* only say who the category is for. The page lists them and offers **Turn them into groups**: their products get the group, stay in the category and keep their codes and tags.

## Products and tags
**Products**: choose metal, for whom, category and, if you like, the design; the name is proposed. Then karat, gross and net weight, stone value and photos. Size, stone weight, handmade or machine-made go into the **Description**. The **product code** is given by the ERP, for example `SIL-LAD-PAY-0001` (metal, group, category, number). It never changes, because it is on the tag; older codes such as `G-000001` stay valid. **Custom making charge**: not ticked, the standard one counts (next section); ticked, the product has its own. **Opening stock** is 1 piece when you leave it empty. It gets a SKU and a QR automatically. Tick **This item has a HUID** and type the HUID numbers in the box below it. To add more pieces later, open the product and use **Add to stock** (with their HUIDs, if they have any). **Vendor** is optional: who made or supplied the piece. Choose him, or press **Add new vendor**. In the list you can show the products of one vendor.
**Items typed on a bill**: tick *Only items typed on a bill* to see the pieces that were sold without being in the system, and *Source not entered yet* for those that still need an answer. Open one and choose under **Where did this piece come from?** *Vendor* (tick *Enter the purchase too* if you owe him for it), *Another branch* (choose the item from its stock; its owner confirms on his Transfers page, then his stock goes down), or *Combined stock* (choose the lot; pieces and weight are taken out of it). **Change** and **Take off** put back what was corrected. The first photo is the main one: press *Make main photo* on another photo to change that. Press **Print tag** (or tick several pieces and press **Print tags**). Use *Browser print* with any label printer that has a driver; *Direct USB* on Chrome/Edge for printers that take their own language. Always print a **test tag** first on a new printer.

## Making charge
**Money → Making charge** (Owner and Admin): the standard making charge of each branch, for gold, silver and diamond apart or one for all, as ₹ per gram, % of the metal value or ₹ per piece. It counts for every product where *Custom making charge* is not ticked. The admin can set it for all branches at once; an owner sets the one of his own branch. A change counts for new bills at once, finished bills never change. Products from before keep the charge they have; for those without any the page offers **Use the standard making charge for them**.

## Stock and transfers
**Stock** shows what each branch holds. Items shown in red with a minus are oversold — count them and use **Correct count** (give a reason). **Add stock** records first stock; for goods bought from a supplier use **Purchases** instead.
**Transfers**: press **Send goods to a branch**, choose the branch, the pieces and (if they have any) which HUIDs go, and press **Send**: they leave your stock now. The owner of the other branch sees a notice on his home page and presses **Accept — goods received**, or **Reject** with a reason; then the goods are your stock again. Until he answers you can press **Take back**. If another branch sold one of your pieces without scanning it, its owner can ask you to confirm that here: **Yes, it was our piece** takes it out of your stock.

## Suppliers and purchases
**Suppliers** shows what you owe or are owed in **cash**, **fine gold** and **fine silver**, separately. **New purchase**: supplier, branch, items (tick *Pay for the metal in fine weight* when the metal is to be paid in gold/silver, so only the making is cash; wastage is not calculated), GST, and any payment made now. On a supplier page: **Pay cash**, **Give metal**, **Rate cut** (turn cash owed into fine weight, or back, at the MARKET rate), and statements for each account.

## Loans against jewellery
**Loans → New loan** (Owner/Admin): choose the customer, type the amount, and the interest as % or as ₹ per month; the other one follows. The screen shows the interest until the due date and the total to pay by then. Enter each pledged item with its weight and value, and press **Add photo of the jewellery** to take pictures of it. Print the **pledge slip** for the customer.
When the customer pays, enter the amount and press **Save payment**. A box opens with **Print the slip** and **Send to customer**. On a phone the slip opens in the share list (choose WhatsApp); on a computer it is downloaded and the chat opens, so attach the file there. For an older payment press **Slip** in the history of the loan.

## Reports
**Reports**: pick a report, a date range (Today / Last 7 days / This month / Last month) and a branch; download **CSV** (opens in Excel) or **PDF**. GST invoices and bills of supply are kept apart. The Admin's **Business overview** shows sales by branch, stock, dairy, old metal on hand, and what is owed.

## Admin tasks
- **UPI ID** (Money → *UPI ID for the QR*, also for branch owners): enter the branch's UPI ID, then pay ₹1 with your own phone to check that it reaches the right account.
- **Branches**: GST registered (with GSTIN) or not, state, address, WhatsApp number, how old gold appears on customer papers, tag printer settings, close a branch.
- **Staff**: add people, set the role (Admin / Owner / Sales staff) and branches, reset a password, stop someone signing in.
- **Audit trail**: who changed what and when — it cannot be edited.

## The whole system on the phone
In the phone app, open the menu and tap **Advanced**. The four groups (Sell and customers, Stock, Money and reports, Admin and settings) hold the same screens as this web panel, and everybody sees only what his role allows. You are signed in already, in the branch chosen in the app. These screens need internet. Selling, items, bills and dairy savings have their own screens in the app, which also work without it.

## Customers browsing (public catalog)
Share `https://<your site>/catalog`. Customers see pieces, karat, weight and which shop has them, and can message the shop on WhatsApp. No prices are shown.

## If something looks wrong
- *"No rate set"*: the Admin has not set that rate today (Rates page).
- *A bill will not finish*: read the red message — it names the problem (payment does not match the total, stock, discount above the limit).
- *The app looks old after an update*: close it and reopen once with internet.
- *A tag prints blank or the wrong size*: check the label size on the Branches screen and print a test tag.
- Anything else: note the bill number and the time, and tell the Admin — the audit trail will show what happened.
