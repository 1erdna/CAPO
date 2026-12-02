# CAPO project submission

## Overview and objectives

CapoCIS is a single-location contactless QR menu and guest interaction system for Cápo Restobar. A diner scans the QR code at their table, browses the menu, customizes an order, and can request staff assistance or a bill after submitting it. Staff work from a shared kitchen and bar queue. Restaurant managers maintain menu prices, availability, table QR codes, and the external delivery storefront.

## Architecture

```mermaid
flowchart LR
  C["Customer browser"] --> A["Express API"]
  S["Staff dashboard"] --> A
  A --> M["MongoDB replica set"]
  M --> A
```

The same Node.js service serves the responsive frontend and JSON API. Server-sent events notify the public menu and the authenticated staff queue of changes after a successful write. Each screen then reloads data through its own API endpoint. The guest order-status page checks for order or reservation updates every three seconds. The live screens also have periodic refreshes for fallback. The database contains validated collections, operational indexes, and historical order-line snapshots. The API calculates prices in integer centavos and uses transactions for checkout, reservations and payment records.

## Proposal features and acceptance checks

| Proposal feature | What to demonstrate | Verification |
| --- | --- | --- |
| Table QR menu and dine-in ordering | Decode an active table QR, open the mobile menu, customize an item, and place an order with the table preselected | UI-04 |
| Floor staff requests | Send a service call or bill request from an active dine-in order. The open dashboard shows a table-specific alert that staff can acknowledge and resolve | UI-01, UI-04, API-06 |
| Kitchen and bar display | Receive a new order in the shared live queue and move it through to Completed | UI-04 |
| Admin menu and operational management | Update a price or availability and see the change on an open guest menu. Generate a table QR or configure the external delivery link | UI-03, UI-04, API-08 |

Pickup, reservations, and simulated payments are additional classroom workflows carried forward from Trello. The intended deployment serves one restaurant. Native apps, multi-branch operations, advanced analytics, and inventory management are outside the proposal’s scope.

## Requirements traceability

| Trello reference | Implementation |
| --- | --- |
| [Revised use-case diagram](https://trello.com/c/LcVt4vuJ) | QR ordering, pickup, order cancellation, queue, status, service calls, bill and invoice, staff/admin logins, menu controls and external delivery configuration |
| [Class diagram](https://trello.com/c/YGU9ZzRq) | User accounts, customer records, menus and items, tables, order queue, service/bill requests, invoices/receipts and external delivery are represented in the [MongoDB data model](MONGODB-DATA-MODEL.md) |
| [Landing](https://trello.com/c/iwtnpIKQ), [order setup](https://trello.com/c/rQwWT25e), [table selection](https://trello.com/c/U4dErRSj) and [menu](https://trello.com/c/zxa5npXp) | Centered landing wordmark and order button, brown-and-gold palette, step-by-step order setup, table grid, and a searchable menu organized by category |
| [Reservation](https://trello.com/c/FZt0tBvG), [customization](https://trello.com/c/kMq7HIZm) and [checkout](https://trello.com/c/vJoISXG1) | Responsive forms, persisted bookings, validated modifiers, cart review and checkout |
| [Cápo Restobar on Facebook](https://www.facebook.com/profile.php?id=61592608112328) | Customer landing page uses the restaurant’s published name, profile mark, menu highlights, Nazareth address, and phone number. The [posted menu](https://www.facebook.com/photo/?fbid=122099872407420270) is linked on the homepage. |

The team proposal sets the four core features above. The course guidelines treat the technology stack as tentative. This integration uses browser JavaScript and CSS, Express, MongoDB, and native server-sent events. The Trello screenshots guided the landing and ordering layouts. Cápo’s Facebook page supplied the logo, menu highlights and visitor information. Customers order as guests.

## Project scope and deployment

- The homepage links to the restaurant’s published Facebook menu. The ordering catalog and reservations are labeled as classroom demo features. The business contact information comes from the Facebook menu cover.
- Bookings last 90 minutes and can be requested up to 90 days ahead. Pending, confirmed and seated bookings block overlap for the table.
- Direct orders support dine-in and pickup. Delivery opens an external storefront if the admin configures one. That provider handles fulfillment and payment.
- CAPO records simulated Cash, Card and E-Wallet payments. It does not collect payment instrument details. It does not perform real charging, live tax calculations, or official invoicing.
- The operations view shows the latest 100 orders and reservations. The staff account manager supports creating, activating and deactivating accounts. It does not offer self-service recovery.
- The interactive demo runs over HTTPS on Render with MongoDB Atlas. GitHub Pages hosts the project preview. Table QR codes should be reprinted when the table code or server address changes. The [test report](TEST-REPORT.md) records the local and hosted results.

## Links

- [GitHub repository](https://github.com/1erdna/CAPO)
- [Integration pull request](https://github.com/1erdna/CAPO/pull/2)
- [Live classroom demo](https://capo-restobar.onrender.com/)
- [Hosted staff sign-in](https://capo-restobar.onrender.com/staff.html)
- [GitHub Pages project preview](https://1erdna.github.io/CAPO/)
- [Trello board](https://trello.com/b/XpvspKLL)
- Local demonstration uses `http://localhost:3000` and `/staff.html`. Setup and walkthrough are in the [README](../README.md).
