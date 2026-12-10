# CapoCIS · Contactless QR Menu and Guest Interaction

CapoCIS is the classroom software engineering project for Cápo Restobar. Diners scan a table QR code to browse the menu, customize an order, and call staff or request the bill. Kitchen and bar staff work from a shared live queue, and managers maintain menu prices, availability, table QR codes, and the delivery partner link.

| Entry point | Use |
| --- | --- |
| [Live classroom demo](https://capo-restobar.onrender.com/) | Guest menu, ordering, reservations, and tracking |
| [Hosted staff sign-in](https://capo-restobar.onrender.com/staff.html) | Staff, cashier and administrator access |
| [Backend health check](https://capo-restobar.onrender.com/api/health) | Confirms the Express server can reach MongoDB Atlas |
| [GitHub Pages preview](https://1erdna.github.io/CAPO/) | Public project overview and restaurant menu highlights |

The hosted demo uses fictional orders and simulated payments. Render may take about a minute to wake after inactivity. Locally, use `http://localhost:3000` for the guest site and `/staff.html` for staff sign-in.

## Local setup

Requirements are Node.js 22 or newer, npm, and Docker with Compose. CAPO uses a MongoDB replica set for booking, checkout and payment transactions.

```sh
git clone https://github.com/1erdna/CAPO.git
cd CAPO
cp .env.example .env
```

On Windows PowerShell, use `Copy-Item .env.example .env` for the last line. Edit `.env` and set your own local database password, using its URL-encoded form in `MONGODB_URI` if it contains URI-reserved characters. Set your own `CAPO_ADMIN_EMAIL` and `CAPO_ADMIN_PASSWORD` of at least 12 characters. Use the same database password as an existing Docker volume if reusing it.

```sh
npm ci
docker compose up -d --wait
npm run admin:create
npm start
```

The local container creates validators, indexes, and fictional sample records on first startup. The local database port is bound to loopback. To apply schema changes and add any new seed entries to a volume from `andrei/database`, run the following after the container is healthy.

```sh
docker compose exec -T mongo bash -lc 'mongosh --quiet -u "$MONGO_INITDB_ROOT_USERNAME" -p "$MONGO_INITDB_ROOT_PASSWORD" --authenticationDatabase admin --file /workspace/database/init.js --file /workspace/database/seed.js'
```

The application serves the frontend and API from the same origin. Edit `frontend/` and refresh the browser. Restart Node after making backend changes. For a local database process outside Docker, start a MongoDB 7+ replica set, wait for a writable primary, then run the two setup scripts in order with `mongosh`.

## Demonstration walkthrough

1. Sign in as an admin at `/staff.html`. Open **Tables**, choose an active table, and open **Table QR**. Keep **Live queue** open in a staff tab.
2. Scan the QR code or open its decoded URL in a guest browser. The menu identifies the table. Add two portions of Buffalo Wings with Extra Dip, then enter a demo name at checkout and place the ₱320.00 order.
3. Confirm the new order appears in the Kitchen & Bar Display. Advance it through Confirmed, Preparing, and Ready.
4. On the guest order-status page, choose **Call staff** or **Request bill**. Acknowledge and resolve the alert in **Service requests**, then advance the order through Served and Completed.
5. Keep the menu open in the guest browser. From an admin tab, edit a price or disable a menu item. Confirm the guest menu updates on its own.
6. For the additional classroom billing workflow, record a demo payment on an eligible order and confirm the balance becomes ₱0.00. You can also book a table and check how the system rejects conflicting reservations.

For a QR scan on a separate phone on the same Wi-Fi, set `HOST=0.0.0.0` and set `PUBLIC_ORIGIN` to the computer's LAN address and port, for example `http://192.168.1.20:3000`. Restart CAPO and generate a new table QR. A QR code with `localhost` refers to the device scanning it.

To show a dish photo on the guest menu, go to **Menu items** in the staff dashboard, add or edit an item, choose a JPEG, PNG, or WebP under **Photo**, and save. CAPO resizes and stores the photo in MongoDB. Removing the photo displays the text description again.

## Tests

Run against a **disposable, seeded** MongoDB replica set. The tests create fictional customers, orders, bookings and staff accounts. Never point the test suite at a live restaurant database.

```sh
npx playwright install --with-deps chromium
CAPO_TEST_MONGODB_URI='mongodb://capo_root:YOUR_TEST_PASSWORD@127.0.0.1:27017/capo_db?authSource=admin&directConnection=true' npm test
```

In PowerShell, set `$env:CAPO_TEST_MONGODB_URI` separately, then run `npm test`. Set `PLAYWRIGHT_CHROMIUM_EXECUTABLE` if using an existing compatible Chromium binary. CI runs the MongoDB smoke tests, API tests, and Chromium browser tests, including a decoded table QR, a live staff alert, and a live price and availability change.

## Hosting

The [classroom demo](https://capo-restobar.onrender.com/) runs on Render in Singapore with a dedicated MongoDB Atlas demo cluster. The Node.js service serves the frontend, API, and server-sent events from a single origin. Check [hosted health](https://capo-restobar.onrender.com/api/health) and see the [test report](docs/TEST-REPORT.md) for what was verified over HTTPS.

1. Provision a MongoDB Atlas cluster and authorize the host's specific egress addresses or private network. Use an Atlas database user scoped to `capo_db`. Add the Atlas URI to the application's secret environment variables.
2. Run `database/mongodb/init.js` with a database account permitted to create collections, validators and indexes. Run `seed.js` only on a dedicated demonstration database. Run `npm run admin:create` with a private administrator account.
3. Deploy this repository to a Node.js 22+ web host. Install with `npm ci --omit=dev` and start with `npm start`. Set `NODE_ENV=production`, `HOST=0.0.0.0`, `PUBLIC_ORIGIN=https://your-capo-host`, and the host's assigned `PORT`. If the hosting provider terminates TLS through a reverse proxy, set `TRUST_PROXY_HOPS` to the verified proxy count. The app uses Secure cookies with an HTTPS public origin.
4. Confirm `/api/health` and run the demonstration walkthrough with fictional data over HTTPS. Check customer tracking, staff authorization, payment labeling, and the host URL encoded in each table QR.

Do not commit `.env`, database URIs containing credentials, or administrator passwords. Payment records and printed documents are for demonstration.

## Project documentation

- [Submission overview and architecture](docs/SUBMISSION.md)
- [MongoDB data model](docs/MONGODB-DATA-MODEL.md)
- [Backend API](docs/API.md)
- [Express routes](backend/app.js) and [order, reservation and payment logic](backend/workflows.js)
- [Test plan and results](docs/TEST-REPORT.md)
- [Trello project board](https://trello.com/b/XpvspKLL)
