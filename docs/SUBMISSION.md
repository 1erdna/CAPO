# CAPO project submission

## Overview and objectives

CAPO Restobar needs a single system for guest orders, reservations, and staff coordination. The system provides one order queue, validates and records transactions in MongoDB, and lets customers check order and booking status from their phones. Its classroom billing flow demonstrates the connection between an order, invoice and payment receipt.

## Architecture

```mermaid
flowchart LR
  C["Customer browser"] --> A["Express API"]
  S["Staff dashboard"] --> A
  A --> M["MongoDB replica set"]
  M --> A
```

The same Node.js service serves the responsive frontend and JSON API. The customer browser polls for order or reservation updates every three seconds, and the staff queue checks for changes every five seconds. The database contains validated collections, operational indexes, and historical order-line snapshots. The API calculates prices in integer centavos and uses transactions for checkout, reservations and payment records.

## What was implemented

| Area | Workflow |
| --- | --- |
| Customer ordering | Landing page, dine-in or pickup setup, QR table preselection, searchable categorized menu, item modifiers, notes, editable cart, checkout, and guest cancellation while pending |
| Reservations | 90-minute bookings in Philippine time, per-table capacity and overlap checks, guest tracking, staff confirmation, seating, completion, cancellation and no-show |
| Restaurant operations | Staff sign-in, centralized queue, guarded order status changes, assistance calls and bill requests |
| Billing | Itemized order summary, printable demonstration invoice, receipts, balance calculation and a cashier-only or administrator payment action |
| Administration | Menu, categories, availability, table records, QR images, staff accounts, and an optional HTTPS delivery storefront |
| Access | Server-enforced Admin, Staff and Cashier permissions; private tracking keys for guest orders and bookings |

## Requirements traceability

| Trello reference | Implementation |
| --- | --- |
| [Revised use-case diagram](https://trello.com/c/LcVt4vuJ) | QR ordering, pickup, order cancellation, queue, status, service calls, bill and invoice, staff/admin logins, menu controls and external delivery configuration |
| [Class diagram](https://trello.com/c/YGU9ZzRq) | User accounts, customer records, menus and items, tables, order queue, service/bill requests, invoices/receipts and external delivery are represented in the [MongoDB data model](MONGODB-DATA-MODEL.md) |
| [Landing](https://trello.com/c/iwtnpIKQ), [order setup](https://trello.com/c/rQwWT25e), [table selection](https://trello.com/c/U4dErRSj) and [menu](https://trello.com/c/zxa5npXp) | Brown-and-gold visual palette, CAPO serif wordmark, step-by-step order setup, table grid, search, section/category filters, and photo cards |
| [Reservation](https://trello.com/c/FZt0tBvG), [customization](https://trello.com/c/kMq7HIZm) and [checkout](https://trello.com/c/vJoISXG1) | Responsive forms, persisted bookings, validated modifiers, cart review and checkout |
| [Cápo Restobar on Facebook](https://www.facebook.com/profile.php?id=61592608112328) | Customer landing page uses the restaurant’s published name, profile mark, menu highlights, Nazareth address, and phone number. The [posted menu](https://www.facebook.com/photo/?fbid=122099872407420270) is linked on the homepage. |

The GitHub branch audit found the database implementation and no committed frontend or backend. The Trello screenshots show a locally run prototype. This build uses those screens as design references, retains the existing database work and uses illustrative menu images. The screenshot's optional guest account prompt is outside the revised use case and this guest-flow build.

## Decisions and remaining work

- The homepage links to the restaurant’s published Facebook menu. The ordering catalog and reservations are labeled as classroom demo features. The business contact information comes from the Facebook menu cover.

- Bookings last 90 minutes and can be requested up to 90 days ahead. Pending, confirmed and seated bookings block overlap for the table.
- Direct orders support dine-in and pickup. Delivery opens an external storefront if the admin configures one. That provider handles fulfillment and payment.
- CAPO records simulated Cash, Card and E-Wallet payments. It does not collect payment instrument details. It does not perform real charging, live tax calculations, or official invoicing.
- The operations view shows the latest 100 orders and reservations. The staff account manager supports creating, activating and deactivating accounts. It does not offer self-service recovery.
- The hosted demo requires an Atlas database and a Node.js host. See the [test report](TEST-REPORT.md) for environment-specific verification.

## Links

- [GitHub repository](https://github.com/1erdna/CAPO)
- [Integration branch](https://github.com/1erdna/CAPO/tree/andrei/capo-integration)
- [Trello board](https://trello.com/b/XpvspKLL)
- Local demonstration uses `http://localhost:3000` and `/staff.html`. Setup and walkthrough are in the [README](../README.md).
