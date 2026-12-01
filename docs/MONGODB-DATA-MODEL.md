# CAPO MongoDB data model

The database is named **`capo_db`**. The integration retains the project's eight operational collections and adds one settings collection for the delivery storefront. The migration in `database/mongodb/init.js` can be rerun. Its new fields are optional on older records so the original data remains usable.

| Collection | Key fields | Class-diagram mapping |
| --- | --- | --- |
| `users` | `_id`, `email`, `passwordHash`, `role`, `isActive`, `sessionHash`, `sessionExpiresAt` | UserAccount, Staff and Admin. The existing Cashier role can record payments |
| `customers` | `_id`, `fullName`, `phone`, `createdAt` | Customer contact details per order or reservation |
| `restaurantTables` | `_id`, `code`, `capacity`, `isActive`, `bookingVersion` | DiningTable. TableQRCode is generated from the active table code and deployment URL |
| `reservations` | `reservationCode`, `customerId`, `tableId`, `startAt`, `endAt`, `guestCount`, `status` | Reservable tables from the Trello reservation card |
| `menuCategories` | `code`, `name`, `kind`, `sortOrder`, `isActive` | Menu groups with food, drink and add-on sections |
| `menuItems` | `sku`, `categoryId`, `name`, `priceCentavos`, `modifierGroups[]`, `isAvailable` | MenuItem and nested customization options |
| `orders` | `orderNumber`, `orderType`, `customerId`, `tableId`, `status`, `items[]`, `totals`, `requests[]` | Order and embedded OrderItem snapshots. OrderQueue is a query over orders. ServiceRequest and BillRequest are embedded with a type and status |
| `payments` | `orderId`, `recordedByUserId`, `amountCentavos`, `method`, `status`, `mode`, `transactionReference` | Receipt information. Invoice is derived from the order number, line items, amounts and paid receipts |
| `restaurantSettings` | `_id` of `externalDelivery`, `url` | ExternalDeliveryLink. One optional storefront is supported |

~~~mermaid
erDiagram
  CUSTOMERS ||--o{ RESERVATIONS : makes
  RESTAURANT_TABLES ||--o{ RESERVATIONS : hosts
  CUSTOMERS o|--o{ ORDERS : places
  RESTAURANT_TABLES o|--o{ ORDERS : assigned
  MENU_CATEGORIES ||--o{ MENU_ITEMS : contains
  MENU_ITEMS ||--o{ ORDERS : item_snapshots
  ORDERS ||--o{ PAYMENTS : settled_by
  USERS o|--o{ PAYMENTS : records
~~~

## Data integrity

- References use MongoDB ObjectIds. Database validators enforce document shapes. Express checks reference existence, permissions, totals, workflow transitions and cross-record rules.
- Order lines snapshot item names, base prices, modifier prices, instructions and quantities. Editing the catalog preserves prior order and invoice amounts. Deactivation removes items from browsing while retaining history.
- `lineTotalCentavos = quantity × (unitPriceCentavos + sum of modifier prices)`. Totals are server-calculated in integer centavos.
- `totalCentavos = subtotalCentavos - discountCentavos + taxCentavos + deliveryFeeCentavos`. Discount, tax and delivery fields are retained for compatibility and are zero for the current demo.
- Reservations use the half-open interval `[startAt, endAt)`. The transaction updates a version on the table before checking overlap, so concurrent requests for the same table serialize. Only Pending, Confirmed and Seated bookings block availability.
- Checkout and reservation requests use a transaction and a unique submission key to prevent duplicate records when the same request is retried.
- Payment recording locks the order document inside a transaction, verifies the remaining balance and writes one demonstration payment. Receipt and invoice details are derived from the stored order and payment. The legacy payment shape remains readable.
- Guest tracking keys are random and distinct from display codes. Staff session tokens are stored only as hashes with expiry. Passwords use salted scrypt hashes.
