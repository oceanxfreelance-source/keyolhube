# OceanX Procure: User Guide

Plain-language instructions for using OceanX Procure, from first sign-up to reports.

## 1. Getting started

1. **Create an account.** Use your work email and a password of at least 10 characters.
2. **Register your organisation.** Choose **Council**, **Private company**, **Sole proprietorship** or **Other**. This choice
   decides which modules you get, and only OceanX can change it later:
   - **Council (Council Edition):** works *alongside VIYA*. OceanX keeps your internal management
     records. Official purchase orders and payment vouchers are still made in VIYA, and you type
     their reference numbers into OceanX.
   - **Private company (Business Edition):** the full purchasing cycle inside OceanX: request,
     approval, quotations, purchase order, delivery, invoice and payment.
   - **Sole proprietorship (Sole Proprietorship Edition):** everything a private company gets. Approvals start
     switched off, so you are never waiting for yourself. The owner can switch them on or off any
     time in **Settings → Financial settings → Approvals**. While they are off, requests, purchase
     orders, invoices and budget changes are approved when you submit them; budget limits and the
     invoice check against the PO still apply, and the audit log notes "approved without approval".
     Companies can use the same switch (it starts on). Councils always use approvals.
   - **Other:** core budgeting, requests and approvals.
3. **Set up** (the Overview page shows a checklist):
   - organisation profile and logo (Settings);
   - departments;
   - team invitations. Each person gets a link to join. Email sending is not connected yet, so
     copy the link and send it yourself.
   - the financial year.

## 2. Roles and permissions

Every person has one or more **roles**, for example Employee, Department head, Procurement officer,
Finance officer, Manager or Owner.

- Each role is a set of permissions you can edit under **Settings → Roles**.
- The menu only shows what a person is allowed to use.
- The system never lets anyone approve their own request, purchase order or invoice. This holds
  even for owners, and the database enforces it as well as the screens.

## 3. Budgets

1. **Budgets → Financial years:** create the year, then mark it **Open**. Requests can only use an
   open year.
2. **Activity codes:** your budget headings, in any format (for example `211-01` or `FB-100`).
   Sub-activities are allowed.
3. **Budget lines:** an amount for an activity code. A line can also be limited to one department
   or project, and can have an owner.
   - **Warn** lets people go over the line with a warning.
   - **Block** stops them.
4. **Changes:** revisions, extra allocations and transfers between lines. Each change is requested
   by one person and approved by another.

Each budget line shows six figures:

| Figure | Meaning |
| --- | --- |
| **Allocation** | The money given to the line. |
| **Requested** | In submitted requests that are not approved yet. Shown for information, not deducted. |
| **Committed** | Reserved by approved requests and purchase orders. |
| **Spent** | Approved invoices, or VIYA payments recorded by councils. |
| **Paid** | Payments recorded. |
| **Available** | Allocation − committed − spent. |

## 4. Purchase requests and approvals

1. **Purchase Requests → New:** add the items, quantities and estimated prices, choose the
   activity code, and save a draft or submit.
2. **On submission:**
   - The budget is checked.
   - The system picks the approval route from the rules under **My Approvals → Workflows**. A
     route can depend on amount, department, activity code, category, priority, or on the request
     going over budget.
3. **Approvers** see the request in **My Approvals** and can approve, reject or ask for changes.
   - If an approver is away, they can delegate to someone else.
   - If no approver is available, the organisation owners act as backup.
4. **On final approval,** the amount is committed against the budget.

## 5. Suppliers and quotations

1. **Suppliers:** keep the supplier register.
   - Bank details are encrypted. Only finance staff can reveal them, and every reveal is logged.
   - A blocked supplier cannot be used.
2. **Procurement:** shows approved requests waiting for sourcing.
   1. Create an RFQ (request for quotation).
   2. Type in each supplier's quotation.
   3. Compare the quotations side by side. The system points out facts: the lowest price, expired
      quotes, quotes above the approved amount and non-compliant quotes.
3. **Selection is always a person's decision.** The system never picks the cheapest automatically.
   - The person selecting must write a reason.
   - If the choice is not the lowest compliant quotation, a fuller reason is required.

## 6. Council Edition: tracking VIYA

On the request page, record VIYA reference numbers as they are created:

- VIYA purchase requisition
- VIYA purchase order
- VIYA goods received note
- VIYA payment voucher (PV)
- payment

The request shows its internal stage, for example "Entered in VIYA" or "PV sent for payment".

- Recording a **VIYA payment** reference with an amount marks that amount as spent and paid in
  your budget.
- OceanX never creates official council purchase orders or payment vouchers.

## 7. Business Edition: orders, deliveries, invoices and payments

1. **Purchase order:** create it from the selected quotation, then send it for approval.
   - A different person must approve it.
   - Once approved, mark it as issued and send the PDF to the supplier.
   - On approval, the budget commitment becomes the PO total.
2. **Goods receiving:** count what arrived. Partial deliveries and rejected items are fine.
   Receipts cannot be edited afterwards.
3. **Invoices:** open the PO and choose **Enter invoice**, then copy the supplier's figures.
   - The system checks the invoice against the PO prices and the goods received (the *three-way
     match*).
   - Differences are shown. They are never approved automatically.
   - To approve a mismatched invoice, the approver must write why. The approver cannot be the
     person who entered the invoice.
   - The same supplier invoice number cannot be entered twice.
4. **Payments:** record each payment you made in your bank or by cheque (amount, date, method,
   reference).
   - Part payments are fine.
   - You cannot record more than is owed.
   - A wrong payment can be voided with a reason.
   - **OceanX does not move money.** It keeps the record and updates the budget.

## 8. Asset inventory and stock (both editions)

**Asset inventory** is the fixed asset register: things the organisation owns and uses for more
than a year (vehicles, boats, machinery, computers, furniture, buildings).

- **Register an asset** (Asset Inventory → Register asset). It gets a tag such as
  `AST-2026-0001`; print it on a label and stick it on the item. Record the cost, the date
  acquired, the department, the location and the person responsible (custodian). You can link the
  purchase request it was bought through, or a VIYA PO number.
- **Depreciation** is straight line: cost minus the expected residual value, spread evenly over the
  useful life you enter (for example 3 years for computers, 8 for vehicles). A month counts once it
  has fully passed. Choose "None" for land. The asset page shows the book value today and a
  year-by-year schedule.
- **Move or reassign** an asset when it changes department, location or custodian. **Change its
  status** when it goes in for repair, into storage, or goes missing (a note is required).
  **Log maintenance** with its cost. Attach photos, invoices and warranty documents.
- **Dispose** of an asset when it is sold, scrapped, donated or written off. This needs the
  "dispose" permission (finance officer or owner by default), a reason of at least 10 characters
  and a tick to confirm. The gain or loss against book value is calculated. It cannot be undone.
- Every step is kept in the asset's **history**, which nobody can edit or delete.

**Stock** is for everyday supplies kept in store: cleaning materials, stationery, guest amenities,
spare parts.

1. **Add a stock item** with a code, unit (bottle, box, ream…) and a **reorder level**.
2. **Receive stock** when a delivery arrives: quantity and cost per unit. The system keeps a
   weighted **average cost**.
3. **Issue stock** to a department or a named person. It is valued at the average cost.
4. **Adjust** after a physical count, breakage or expiry, with a reason.

Stock can never go below zero: the database itself refuses it. Items at or below their reorder
level are flagged as **low stock** on the Stock page and on the overview, with a link to raise a
purchase request. Reports: fixed asset register, asset disposals, stock on hand and stock used by
department.

## 9. Sales and customers (companies and sole proprietors)

Councils do not see this section.

1. **Set up tax first** (Settings → Tax). Enter your TIN, tick "We are registered for GST" if you
   are, and write the footer printed on invoices (for example your bank account). GST 8% and
   Tourism GST (TGST) 17% are already there, with zero-rated and exempt. If you are not registered
   you can still invoice, but without GST.
2. **Add customers** (Customers): name, TIN, address, payment terms in days.
3. **Add products and services** (Products & Services) with a price and tax rate, so lines fill in
   by themselves. You can also type any line by hand.
4. **Quote** (Sales & Invoicing → New quote). Mark it sent, accepted or declined. An accepted quote
   becomes an invoice with one click.
5. **Invoice** (New invoice). It stays a draft you can change until you press **Issue**. Issuing
   gives it its number (SI-2026-0001) and it can no longer be edited. Download the PDF and send it.
6. **Record money received** on the invoice page. Part payments are fine. The invoice shows
   Unpaid, Part paid, Paid or Overdue by itself.
7. **Credit note** if you over-charged or goods came back: it reduces what the customer owes.
8. **Void** a mistake with a reason. An invoice with money received or credited cannot be voided:
   void the receipt or credit note first.

The customer page shows a **statement** for any dates, also as PDF. Reports: sales by customer, aged
receivables (who owes what, by how late), GST summary for your MIRA return, and receipts register.
GST figures are a helper for your return; check them before you file.

## 10. Dashboards, reports and documents

- **Overview:** shows what needs your attention, the budget for the open year and spending by
  month. It is different for each role.
- **Reports & Analytics:**
  - budget utilisation;
  - spend by department;
  - spend by supplier;
  - request cycle times;
  - open commitments;
  - payments register (companies);
  - fixed asset register and asset disposals;
  - stock on hand and stock used by department;
  - sales by customer, aged receivables, GST summary and receipts register (companies);
  - VIYA status (councils).

  Each report can be downloaded as **Excel, CSV or PDF**, and every download is logged.
- **Documents:** your organisation's library (policies, contracts, templates) and every file
  attached to records you are allowed to see.
- **Audit Log:** a permanent record of who did what and when. Nobody can change or delete it.

## 11. Good to know

- **Money** is stored exactly, with no rounding errors, in your organisation's currency (MVR by
  default).
- **Times** are shown in your organisation's time zone (Indian/Maldives by default).
- **Files:** PDF, PNG, JPEG or WebP, up to 4 MB each.
- **Not yet available:**
  - email notifications;
  - password reset by email;
  - multi-currency;
  - online subscription billing.
