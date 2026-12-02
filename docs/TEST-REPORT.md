# CAPO test plan and results

**Executed 2 December 2026 (Philippine time).** Node.js 24.22.3, MongoDB 7.0.14 single-member replica set, mongosh 2.5.8, and Chromium 158. The suite exercised the Express HTTP API and browser UI against a disposable MongoDB database seeded with fictional data.

**Result:** 20 database smoke assertions passed and the sample queries ran successfully. All 8 API tests and 4 desktop/mobile browser tests passed. The normal server entry point and administrator setup check also passed.

| ID | Expected | Observed | Result |
| --- | --- | --- | --- |
| DB-01 | Initialize collections, validators and unique indexes, and reject invalid documents | Initialized all nine collections. The smoke test found validators and key indexes, and MongoDB rejected the invalid menu write | PASS |
| DB-02 | Seed orders, bills and query results reconcile | The sample order contained two lines totaling ₱230.00. Paid amount was ₱230.00 and balance was ₱0.00. The reporting queries completed | PASS |
| API-01 | Health check reaches MongoDB. Menu returns active categories, items, modifiers and active tables | Health was OK. Buffalo Wings cost ₱140.00, Extra Dip was ₱20.00, and table T01 held two guests | PASS |
| API-02 | Require staff sign-in, store password and session hashes, enforce role permissions and revoke a session on sign-out | Anonymous and invalid logins were refused, and the live staff stream rejected unauthenticated requests. Staff and Cashier could not access the admin catalog. The revoked session returned 401 | PASS |
| API-03 | Calculate a custom order on the server and persist one record when submitted twice with the same key | Two wings with Extra Dip cost ₱320.00. The two concurrent requests returned the same order and tracking key. The MongoDB order and associated customer were found | PASS |
| API-04 | Reject invalid customization and missing dine-in table. Allow pickup and pending cancellation | Duplicate modifiers and missing table returned 400. A pickup order succeeded and the guest cancelled it. Pickup assistance requests were rejected | PASS |
| API-05 | Enforce reservation capacity, prevent concurrent overlaps and release a cancelled booking | Two overlapping requests produced one 201 and one 409. The capacity and cashier-role checks rejected invalid actions. Staff cancellation allowed a replacement booking | PASS |
| API-06 | Expose the order queue to staff, enforce transitions and update guest tracking | Staff found the order and reservation; duplicate assistance and illegal transition were rejected. Guest status reflected each valid update and the service call was resolved | PASS |
| API-07 | Record one demo payment per full balance and reconcile the invoice | Two concurrent valid attempts produced one 201 and one 409 with one stored payment. The ₱320.00 order showed a ₱0.00 balance and a demo receipt | PASS |
| API-08 | Admins can create, edit and disable catalog entries, issue table QR images, manage staff accounts and set an HTTPS delivery link | An item changed from ₱50.00 to ₱65.00, then disappeared from the guest menu when disabled. The QR endpoint returned a PNG. Staff deactivation, HTTPS link validation and settings persistence were verified | PASS |
| UI-01 | Complete dine-in, cart edits, staff handling and automatic status updates on desktop | At 1440×900, the browser placed a customized order for ₱480.00 after editing the quantity. Staff acknowledged the service call, advanced the status and recorded payment. The customer page updated without reload and showed a ₱0.00 balance | PASS |
| UI-02 | Support reservation submission, tracking and a usable menu on mobile | At 390×844, the browser booked a table, reloaded a working tracking link, filtered the drinks menu, verified the displayed price and added/removed a cart item. No horizontal overflow | PASS |
| UI-03 | Reflect admin price and availability changes in an open guest menu | A mobile admin created a ₱74.50 item, changed the price to ₱81.00 and disabled it. The guest menu applied all three live updates without reloading | PASS |
| UI-04 | Decode a table QR, submit a dine-in order, receive it in the open kitchen and bar queue, and handle a guest alert | The QR linked to T02. A mobile guest placed an order with the table preselected. The dashboard received the new order and service call through live events. Staff resolved the call and marked the order Completed | PASS |
| RUN-01 | Start using the documented Node entry point and bootstrap an admin safely | First bootstrap created an account; the repeat preserved it. The Node server returned a healthy MongoDB response and served both entry pages | PASS |
| DEP-01 | Verify the public website and Atlas end to end over HTTPS | Pending an Atlas cluster with a database user and a Node.js hosting destination | NOT RUN |

The local suite used a native MongoDB replica set. GitHub Actions also exercises the Docker Compose setup.
