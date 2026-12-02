# CAPO backend API

All routes are relative to `/api`. Requests with bodies use JSON. Amounts are integer Philippine centavos. Dates use ISO 8601 with an offset or UTC. Error responses contain an `error` message and use the appropriate HTTP status.

| Method and path | Access | Behavior |
| --- | --- | --- |
| `GET /health` | Public | Pings MongoDB |
| `GET /menu` | Public | Active categories, available items, modifier options, optional photo and delivery URLs |
| `GET /menu/items/:id/photo/:revision` | Public | JPEG for an available item in an active category |
| `GET /tables` | Public | Active table codes and capacities |
| `GET /live/menu` | Public | Event stream for menu changes. Fetch `/menu` on an event |
| `GET /live/operations` | Admin, Staff, Cashier | Event stream for queue updates. Fetch `/operations` on an event |
| `POST /orders` | Guest | Requires UUID `Idempotency-Key`. Accepts `customer`, `orderType`, `tableId` for dine-in and `items`. Returns private tracking key and authoritative total |
| `GET /orders/:code` | Guest tracking key | Order status, itemized lines, requests, invoice and receipts |
| `POST /orders/:code/cancel` | Guest tracking key | Cancels a pending order. Send an empty JSON object |
| `POST /orders/:code/requests` | Guest tracking key | Sends `{type: "ASSISTANCE"}` or `{type: "BILL"}` for an open dine-in order |
| `POST /reservations` | Guest | Requires UUID `Idempotency-Key`. Accepts `customer` with name and phone, `tableId`, `startAt`, `guestCount` and optional `notes` |
| `GET /reservations/:code` | Guest tracking key | Reservation time, party size and status |
| `POST /auth/login` | Public, rate limited | Accepts `email` and `password`, sets a signed-in session cookie |
| `GET /auth/me`, `POST /auth/logout` | Any staff role | Returns the current profile or revokes the current session |
| `GET /operations` | Admin, Staff, Cashier | Recent orders, requests, bill summaries, and reservations |
| `PATCH /operations/orders/:id/status` | Admin, Staff | Changes status using `{status}` and validates the transition |
| `PATCH /operations/orders/:id/requests/:requestId` | Admin, Staff | Acknowledges or resolves a service or bill request |
| `PATCH /operations/reservations/:id/status` | Admin, Staff | Changes reservation status using `{status}` |
| `POST /operations/orders/:id/payments` | Admin, Cashier | Records the outstanding balance as a demo `CASH`, `CARD` or `E_WALLET` payment |
| `GET /admin/catalog` | Admin | Catalog, tables, safe staff profiles and delivery settings |
| `GET /admin/items/:id/photo/:revision` | Admin | Preview a saved photo, including photos for inactive items |
| `POST /admin/{categories,items,tables}` | Admin | Creates a validated record |
| `PUT /admin/{categories,items,tables}/:id` | Admin | Edits a record |
| `DELETE /admin/{categories,items,tables}/:id` | Admin | Disables a record while retaining history |
| `GET /admin/tables/:id/qr` | Admin | Generates PNG for an active table using `PUBLIC_ORIGIN` |
| `POST /admin/users` | Admin | Creates account with `fullName`, `email`, `password` and `role` |
| `PATCH /admin/users/:id` | Admin | Activates/deactivates another user with `{isActive}` and invalidates their session |
| `PUT /admin/delivery` | Admin | Sets an HTTPS `deliveryUrl`; an empty string hides the link |

For menu item writes, `photo` accepts a base64-encoded JPEG of up to 256 KB. Omit it on edit to keep the current photo or send `null` to remove it. The staff editor resizes and converts JPEG, PNG, and WebP files before submitting. Catalog responses carry `photoUrl` when a photo is attached.

A guest tracking request supplies `X-Tracking-Key` as a header. The API returns the key only on a successful initial submission or retry using the same idempotency key. Staff authenticate using an HttpOnly, SameSite cookie. The database stores a hash of the token and its expiry.

## Example dine-in order body

```json
{
  "customer": {"fullName": "Demo Customer", "phone": "09000000000"},
  "orderType": "DINE_IN",
  "tableId": "507f1f77bcf86cd799439011",
  "items": [
    {
      "menuItemId": "507f1f77bcf86cd799439012",
      "quantity": 2,
      "modifiers": [{"groupCode": "SAUCE", "optionCode": "DIP"}],
      "specialInstructions": "Sauce on the side"
    }
  ]
}
```

Get current IDs from the tables and menu API. Pickup uses `TAKEOUT` and omits `tableId`. Retry an uncertain submission using the same UUID. CAPO returns the original record if the request already succeeded. Use a fresh UUID for a new order or booking.

Order positions progress from Pending through Confirmed, Preparing and Ready. Dine-in then requires Served before Completed. Pickup can move directly from Ready to Completed. Staff may cancel a Pending or Confirmed order. Customers can cancel Pending orders with their tracking key. Payments are accepted from Ready onward and an already paid order returns HTTP 409.
