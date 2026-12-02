import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { ObjectId } from 'mongodb';
import { freshKey, testServer, tracking } from './harness.js';

let server;
let wings;
let table;
let order;
let reservation;
let newCategory;
let newItem;
let newTable;
const customer = { fullName: 'CAPO Test Customer', phone: '09000000000' };
const req = (...args) => server.request(...args);
const save = (path, role, method, body, headers) => req(path, { role, method, body, headers });
const orderPayload = () => ({
  customer, orderType: 'DINE_IN', tableId: table._id,
  items: [{ menuItemId: wings._id, quantity: 2, specialInstructions: 'Sauce on the side',
    modifiers: [{ groupCode: 'SAUCE', optionCode: 'DIP' }] }],
});

before(async () => { server = await testServer(); });
after(async () => { await server?.close(); });

test('API-01 health, public menu, item modifiers and active tables', async () => {
  assert.equal((await req('/health')).data.status, 'ok');
  const menu = await req('/menu');
  assert.equal(menu.status, 200);
  assert.ok(menu.data.categories.some(row => row.code === 'SIGNATURE'));
  wings = menu.data.items.find(row => row.sku === 'WINGS-BUFFALO');
  assert.equal(wings.priceCentavos, 14000);
  assert.equal(wings.modifierGroups[0].options[0].priceDeltaCentavos, 2000);
  table = (await req('/tables')).data.find(row => row.code === 'T01');
  assert.equal(table.capacity, 2);
  assert.equal('bookingVersion' in table, false);
});

test('API-02 staff sign-in, password storage, logout and role boundaries', async () => {
  assert.equal((await req('/operations')).status, 401);
  assert.equal((await req('/live/operations')).status, 401);
  assert.equal((await save('/auth/login', null, 'POST',
    { email: server.accounts.ADMIN.email, password: 'wrong' })).status, 401);
  const admin = await server.login('ADMIN');
  assert.match(admin.headers.get('set-cookie'), /HttpOnly.*SameSite=Strict/);
  assert.deepEqual(Object.keys(admin.data).sort(), ['email', 'fullName', 'role']);
  const stored = await server.db.collection('users').findOne({ email: server.accounts.ADMIN.email });
  assert.match(stored.passwordHash, /^scrypt\$/);
  assert.match(stored.sessionHash, /^[a-f0-9]{64}$/);
  await server.login('STAFF');
  await server.login('CASHIER');
  assert.equal((await req('/admin/catalog', { role: 'STAFF' })).status, 403);
  assert.equal((await req('/admin/catalog', { role: 'CASHIER' })).status, 403);
  assert.equal((await req('/auth/logout', { role: 'CASHIER', method: 'POST' })).status, 204);
  assert.equal((await req('/auth/me', { role: 'CASHIER' })).status, 401);
  await server.login('CASHIER');
});

test('API-03 customized order uses server prices, stores snapshots and deduplicates retries', async () => {
  const headers = freshKey();
  const payload = orderPayload();
  payload.items[0].unitPriceCentavos = 1;
  payload.totals = { totalCentavos: 1 };
  const [first, second] = await Promise.all([
    save('/orders', null, 'POST', payload, headers), save('/orders', null, 'POST', payload, headers),
  ]);
  assert.equal(first.status, 201, JSON.stringify(first.data));
  assert.equal(second.status, 201, JSON.stringify(second.data));
  order = first.data;
  assert.equal(second.data.orderNumber, order.orderNumber);
  assert.equal(second.data.trackingKey, order.trackingKey);
  assert.equal(order.bill.totalCentavos, 32000);
  const records = await server.db.collection('orders').find({ orderNumber: order.orderNumber }).toArray();
  assert.equal(records.length, 1);
  assert.equal(records[0].items[0].selectedModifiers[0].name, 'Extra Dip');
  assert.equal(records[0].items[0].specialInstructions, 'Sauce on the side');
  assert.ok(await server.db.collection('customers').findOne({ _id: records[0].customerId }));
  assert.equal((await req('/orders/' + order.orderNumber)).status, 404);
  assert.equal((await req('/orders/' + order.orderNumber, { headers: tracking(order) })).data.status, 'PENDING');
});

test('API-04 Invalid choices, missing dine-in table, pickup and customer cancellation', async () => {
  const invalid = orderPayload();
  invalid.items[0].modifiers.push(invalid.items[0].modifiers[0]);
  assert.equal((await save('/orders', null, 'POST', invalid, freshKey())).status, 400);
  delete invalid.tableId;
  assert.equal((await save('/orders', null, 'POST', invalid, freshKey())).status, 400);
  const pickup = orderPayload();
  delete pickup.tableId;
  pickup.orderType = 'TAKEOUT';
  const created = await save('/orders', null, 'POST', pickup, freshKey());
  assert.equal(created.status, 201);
  assert.equal((await save('/orders/' + created.data.orderNumber + '/requests', null, 'POST',
    { type: 'ASSISTANCE' }, tracking(created.data))).status, 400);
  const cancellation = await save('/orders/' + created.data.orderNumber + '/cancel', null, 'POST', {}, tracking(created.data));
  assert.equal(cancellation.data.status, 'CANCELLED');
});

test('API-05 concurrent reservations reject overlaps and cancellation releases the table', async () => {
  const from = new Date(Date.now() + 3 * 86400000 + Math.floor(Math.random() * 100000000));
  const input = { tableId: table._id, guestCount: 2, customer, startAt: from.toISOString(), notes: 'Window seat' };
  const [first, second] = await Promise.all([
    save('/reservations', null, 'POST', input, freshKey()),
    save('/reservations', null, 'POST', { ...input, startAt: new Date(from.getTime() + 60000).toISOString() }, freshKey()),
  ]);
  assert.deepEqual([first.status, second.status].sort(), [201, 409]);
  const accepted = first.status === 201 ? first.data : second.data;
  assert.equal((new Date(accepted.endAt) - new Date(accepted.startAt)) / 60000, 90);
  assert.equal((await save('/reservations', null, 'POST', { ...input, guestCount: 3 }, freshKey())).status, 400);
  assert.equal((await req('/reservations/' + accepted.reservationCode)).status, 404);
  const record = await server.db.collection('reservations').findOne({ reservationCode: accepted.reservationCode });
  const route = '/operations/reservations/' + record._id + '/status';
  assert.equal((await save(route, 'CASHIER', 'PATCH', { status: 'CONFIRMED' })).status, 403);
  assert.equal((await save(route, 'STAFF', 'PATCH', { status: 'CONFIRMED' })).data.status, 'CONFIRMED');
  assert.equal((await save(route, 'STAFF', 'PATCH', { status: 'CANCELLED' })).data.status, 'CANCELLED');
  const headers = freshKey();
  const replacement = await save('/reservations', null, 'POST', input, headers);
  assert.equal(replacement.status, 201);
  assert.equal((await save('/reservations', null, 'POST', input, headers)).data.reservationCode,
    replacement.data.reservationCode);
  reservation = replacement.data;
  assert.equal((await req('/reservations/' + reservation.reservationCode, { headers: tracking(reservation) })).data.status, 'PENDING');
});

test('API-06 queue, status transitions, assistance, bill requests and customer tracking', async () => {
  const orderPath = '/orders/' + order.orderNumber;
  const create = type => save(orderPath + '/requests', null, 'POST', { type }, tracking(order));
  const call = await create('ASSISTANCE');
  assert.equal(call.status, 201);
  assert.equal((await create('ASSISTANCE')).status, 409);
  assert.equal((await create('BILL')).status, 201);
  const queue = await req('/operations', { role: 'STAFF' });
  const row = queue.data.orders.find(entry => entry.orderNumber === order.orderNumber);
  assert.equal(row.customer.fullName, customer.fullName);
  assert.equal('trackingKey' in row, false);
  assert.equal(row.requests.length, 2);
  assert.equal(queue.data.reservations.some(entry => entry.reservationCode === reservation.reservationCode), true);
  const route = '/operations/orders/' + row._id;
  assert.equal((await save(route + '/status', 'STAFF', 'PATCH', { status: 'READY' })).status, 409);
  for (const state of ['CONFIRMED', 'PREPARING', 'READY']) {
    assert.equal((await save(route + '/status', 'STAFF', 'PATCH', { status: state })).data.status, state);
    assert.equal((await req(orderPath, { headers: tracking(order) })).data.status, state);
  }
  assert.equal((await save(orderPath + '/cancel', null, 'POST', {}, tracking(order))).status, 409);
  const requestPath = route + '/requests/' + call.data.id;
  for (const state of ['ACKNOWLEDGED', 'RESOLVED']) {
    assert.equal((await save(requestPath, 'STAFF', 'PATCH', { status: state })).status, 204);
  }
  assert.equal((await req(orderPath, { headers: tracking(order) })).data.requests[0].status, 'RESOLVED');
});

test('API-07 concurrent demonstration payments are recorded exactly once and reconcile to the bill', async () => {
  const row = await server.db.collection('orders').findOne({ orderNumber: order.orderNumber });
  const route = '/operations/orders/' + row._id + '/payments';
  assert.equal((await save(route, 'STAFF', 'POST', { method: 'CASH' })).status, 403);
  const pair = await Promise.all([save(route, 'CASHIER', 'POST', { method: 'GCASH' }),
    save(route, 'CASHIER', 'POST', { method: 'CASH' })]);
  assert.deepEqual(pair.map(result => result.status), [400, 201]);
  const paid = pair[1].data;
  assert.equal(paid.balanceCentavos, 0);
  assert.equal(paid.paidCentavos, 32000);
  assert.equal(paid.receipts[0].mode, 'DEMO');
  assert.equal((await save(route, 'ADMIN', 'POST', { method: 'CARD' })).status, 409);

  const another = await save('/orders', null, 'POST', orderPayload(), freshKey());
  const anotherRow = await server.db.collection('orders').findOne({ orderNumber: another.data.orderNumber });
  const anotherRoute = '/operations/orders/' + anotherRow._id;
  for (const next of ['CONFIRMED', 'PREPARING', 'READY']) {
    assert.equal((await save(anotherRoute + '/status', 'STAFF', 'PATCH', { status: next })).status, 200);
  }
  const duplicates = await Promise.all([save(anotherRoute + '/payments', 'ADMIN', 'POST', { method: 'CARD' }),
    save(anotherRoute + '/payments', 'CASHIER', 'POST', { method: 'CASH' })]);
  assert.deepEqual(duplicates.map(result => result.status).sort(), [201, 409]);
  assert.equal(await server.db.collection('payments').countDocuments({ orderId: anotherRow._id }), 1);
  const tracked = await req('/orders/' + order.orderNumber, { headers: tracking(order) });
  assert.equal(tracked.data.bill.invoiceNumber, 'INV-' + order.orderNumber);
  assert.equal(tracked.data.bill.balanceCentavos, 0);
  assert.equal((await save('/operations/orders/' + row._id + '/status', 'STAFF', 'PATCH', { status: 'SERVED' })).status, 200);
  assert.equal((await save('/operations/orders/' + row._id + '/status', 'STAFF', 'PATCH', { status: 'COMPLETED' })).status, 200);
});

test('API-08 admin catalog create, edit, disable, table QR, staff-account and delivery controls', async () => {
  const suffix = randomUUID().slice(0, 8).toUpperCase();
  const category = { code: 'TEST-' + suffix, name: 'Test Snacks', kind: 'Foods', sortOrder: 11, isActive: true };
  const created = await save('/admin/categories', 'ADMIN', 'POST', category);
  assert.equal(created.status, 201, JSON.stringify(created.data));
  newCategory = created.data;
  const item = { sku: 'ITEM-' + suffix, name: 'Test Snack', priceCentavos: 5000, description: '',
    categoryId: newCategory._id, isAvailable: true, modifierGroups: [] };
  const added = await save('/admin/items', 'ADMIN', 'POST', item);
  assert.equal(added.status, 201);
  newItem = added.data;
  assert.equal((await save('/admin/items/' + newItem._id, 'ADMIN', 'PUT', { ...item, priceCentavos: 6500 })).data.priceCentavos, 6500);
  assert.equal((await req('/menu')).data.items.find(row => row._id === newItem._id).priceCentavos, 6500);
  assert.equal((await req('/admin/items/' + newItem._id, { role: 'ADMIN', method: 'DELETE' })).status, 204);
  assert.equal((await req('/menu')).data.items.some(row => row._id === newItem._id), false);
  assert.equal((await req('/admin/categories/' + newCategory._id, { role: 'ADMIN', method: 'DELETE' })).status, 204);

  const tableRecord = await save('/admin/tables', 'ADMIN', 'POST', { code: 'TEST-' + suffix, capacity: 5, isActive: true });
  assert.equal(tableRecord.status, 201);
  newTable = tableRecord.data;
  const qr = await req('/admin/tables/' + newTable._id + '/qr', { role: 'ADMIN' });
  assert.equal(qr.headers.get('content-type'), 'image/png');
  assert.equal(qr.data.subarray(1, 4).toString(), 'PNG');
  assert.equal((await req('/admin/tables/' + newTable._id, { role: 'ADMIN', method: 'DELETE' })).status, 204);

  const account = await save('/admin/users', 'ADMIN', 'POST', { fullName: 'Test staff',
    email: 'catalog-' + suffix.toLowerCase() + '@example.test', password: 'Demo-account-only-123', role: 'STAFF' });
  assert.equal(account.status, 201);
  assert.equal('passwordHash' in account.data, false);
  assert.equal((await save('/admin/users/' + account.data._id, 'ADMIN', 'PATCH', { isActive: false })).data.isActive, false);
  assert.equal((await save('/admin/delivery', 'ADMIN', 'PUT', { deliveryUrl: 'http://example.test' })).status, 400);
  const settings = server.db.collection('restaurantSettings');
  const before = await settings.findOne({ _id: 'externalDelivery' });
  try {
    assert.equal((await save('/admin/delivery', 'ADMIN', 'PUT', { deliveryUrl: 'https://example.test/shop' })).status, 200);
    assert.equal((await req('/menu')).data.deliveryUrl, 'https://example.test/shop');
  } finally {
    if (before) await settings.replaceOne({ _id: before._id }, before);
    else await settings.deleteOne({ _id: 'externalDelivery' });
  }
  assert.equal(await server.db.collection('menuItems').countDocuments({ _id: new ObjectId(newItem._id), isAvailable: false }), 1);
});
