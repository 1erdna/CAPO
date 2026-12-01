# CAPO Restaurant Ordering and Management System

CAPO Restobar's classroom software engineering project. Guests can browse the menu, order for dine-in or pickup, reserve a table, and track their visit. Staff can manage the queue, reservations and service requests. Administrators manage the catalog, table QR codes, staff accounts, and the optional delivery partner link.

| Entry point | Use |
| --- | --- |
| `http://localhost:3000` | Customer website |
| `http://localhost:3000/staff.html` | Staff, cashier and administrator sign-in |
| `http://localhost:3000/api/health` | Application and database health check |

## Local setup

Requirements are Node.js 22 or newer, npm, and Docker with Compose. CAPO uses a MongoDB replica set for booking, checkout and payment transactions.

```sh
git clone https://github.com/1erdna/CAPO.git
cd CAPO
git switch andrei/capo-integration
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

1. Select **Order now**, enter a demo name, choose dine-in and pick a table.
2. Search for Buffalo Wings, add Extra Dip and quantity two. The total should be ₱320.00. Submit and keep the order status open.
3. Open `/staff.html` in a second tab. Sign in and advance the order through Confirmed, Preparing and Ready. The customer page updates automatically.
4. Use **Call staff** or **Request bill** from the customer tab. Acknowledge or resolve the request from the staff queue.
5. Open the bill, record a demo payment and confirm the balance becomes ₱0.00. View the invoice and receipt from the customer page.
6. Reserve a table from the customer page, then confirm it from the staff dashboard. Try the same table at an overlapping time to see how CAPO handles the conflict.
7. In the admin dashboard, edit a menu item or generate a QR image for an active table. A scanned QR preselects the table for dine-in.

## Tests

Run against a **disposable, seeded** MongoDB replica set. The tests create fictional customers, orders, bookings and staff accounts. Never point the test suite at a live restaurant database.

```sh
npx playwright install --with-deps chromium
CAPO_TEST_MONGODB_URI='mongodb://capo_root:YOUR_TEST_PASSWORD@127.0.0.1:27017/capo_db?authSource=admin&directConnection=true' npm test
```

In PowerShell, set `$env:CAPO_TEST_MONGODB_URI` separately, then run `npm test`. Set `PLAYWRIGHT_CHROMIUM_EXECUTABLE` if using an existing compatible Chromium binary. CI runs the original MongoDB smoke tests and sample queries, followed by the API and Chromium browser tests.

## Hosting

1. Provision a MongoDB Atlas cluster and authorize the host's specific egress addresses or private network. Use an Atlas database user scoped to `capo_db`. Add the Atlas URI to the application's secret environment variables.
2. Run `database/mongodb/init.js` with a database account permitted to create collections, validators and indexes. Run `seed.js` only on a dedicated demonstration database. Run `npm run admin:create` with a private administrator account.
3. Deploy this repository to a Node.js 22+ web host. Install with `npm ci --omit=dev` and start with `npm start`. Set `NODE_ENV=production`, `HOST=0.0.0.0`, `PUBLIC_ORIGIN=https://your-capo-host`, and the host's assigned `PORT`. If the hosting provider terminates TLS through a reverse proxy, set `TRUST_PROXY_HOPS` to the verified proxy count. The app uses Secure cookies with an HTTPS public origin.
4. Confirm `/api/health` and run the demonstration walkthrough with fictional data over HTTPS. Check customer tracking, staff authorization, payment labeling, and the host URL encoded in each table QR.

Do not commit `.env`, database URIs containing credentials, or administrator passwords. Payment records and printed documents are for demonstration.

## Project documentation

- [Submission overview and architecture](docs/SUBMISSION.md)
- [MongoDB data model](docs/MONGODB-DATA-MODEL.md)
- [Backend API](docs/API.md)
- [Test plan and results](docs/TEST-REPORT.md)
- [Trello project board](https://trello.com/b/XpvspKLL)
