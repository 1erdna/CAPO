import express from 'express';
import helmet from 'helmet';
import QRCode from 'qrcode';
import { rateLimit } from 'express-rate-limit';
import { ZodError, z } from 'zod';
import { fileURLToPath } from 'node:url';
import { hashPassword, staffAuth } from './auth.js';
import { createLiveUpdates } from './live.js';
import { HttpError, objectId, requireThat, schemas } from './validation.js';
import { bill, makeOrder, orderSteps, recordPayment, reserve, reservationSteps,
  requestSteps, trackingKey } from './workflows.js';

const frontend = fileURLToPath(new URL('../frontend/', import.meta.url));
const active = { isActive: true };
const id = req => objectId.parse(req.params.id);
const key = req => z.uuid().parse(req.get('Idempotency-Key'));
const code = value => z.string().regex(/^[A-Z0-9-]{4,32}$/).parse(value.trim().toUpperCase());
const noSecrets = ({ trackingKey: _trackingKey, submissionKey: _submissionKey, ...document }) => document;
const userProjection = { fullName: 1, email: 1, role: 1, isActive: 1 };
const safeTable = ({ _id, code, capacity, isActive }) => ({ _id, code, capacity, isActive });
const roleAccounts = ['ADMIN', 'STAFF', 'CASHIER'];
const menuItemProjection = { 'photo.bytes': 0 };
const itemJson = express.json({ limit: '400kb' });
const standardJson = express.json({ limit: '48kb' });

function catalogItem({ photo, ...item }, root = '/api/menu/items') {
  if (photo?.revision) item.photoUrl = `${root}/${item._id}/photo/${photo.revision}`;
  return item;
}

export function buildApp(client, db, config = {}) {
  const app = express();
  if (config.trustProxy) app.set('trust proxy', config.trustProxy);
  app.use(helmet({ contentSecurityPolicy: { directives: { upgradeInsecureRequests: null } },
    strictTransportSecurity: config.secureCookies ? undefined : false }));
  const live = createLiveUpdates();
  app.locals.closeLiveUpdates = live.close;
  const api = express.Router();
  app.use('/api', api);
  api.use((req, res, next) => {
    res.set('Cache-Control', 'no-store');
    if (['POST', 'PUT', 'PATCH'].includes(req.method) && req.path !== '/auth/logout') {
      requireThat(req.is('application/json'), 415, 'Send requests as application/json.');
    }
    next();
  });
  api.use((req, res, next) => {
    if (['POST', 'PUT'].includes(req.method) && /^\/admin\/items(?:\/[^/]+)?\/?$/i.test(req.path)) return next();
    return standardJson(req, res, next);
  });

  const orders = db.collection('orders');
  const reservations = db.collection('reservations');
  const menuItems = db.collection('menuItems');
  const categories = db.collection('menuCategories');
  const tables = db.collection('restaurantTables');
  const users = db.collection('users');
  const settings = db.collection('restaurantSettings');
  const getDeliveryUrl = async () => {
    const saved = await settings.findOne({ _id: 'externalDelivery' });
    return saved ? saved.url : config.deliveryUrl ?? null;
  };
  const staff = staffAuth(api, users, config.secureCookies);
  const guestWriteLimit = rateLimit({
    windowMs: 60 * 1000, limit: 30, standardHeaders: 'draft-8', legacyHeaders: false,
    message: { error: 'Too many requests. Try again in a minute.' },
  });

  async function lookup(collection, field, req) {
    const secret = req.get('X-Tracking-Key');
    requireThat(secret && /^[a-f0-9]{48}$/.test(secret), 404, 'Tracking reference not found.');
    const result = await collection.findOne({ [field]: code(req.params.code), trackingKey: secret });
    requireThat(result, 404, 'Tracking reference not found.');
    return result;
  }

  async function publicOrder(order) {
    const invoice = await bill(db, order);
    return { orderNumber: order.orderNumber, orderType: order.orderType,
      status: order.status, items: order.items, requests: order.requests ?? [], bill: invoice };
  }

  function sendMenuPhoto(filters, publicMenu = false) {
    return async (req, res) => {
      const item = await menuItems.findOne({ _id: id(req), 'photo.revision': req.params.revision, ...filters },
        { projection: { 'photo.bytes': 1, categoryId: 1 } });
      requireThat(item?.photo?.bytes, 404, 'Menu photo not found.');
      if (publicMenu) {
        requireThat(await categories.findOne({ _id: item.categoryId, ...active }), 404, 'Menu photo not found.');
      }
      res.type('jpeg').send(Buffer.from(item.photo.bytes.value()));
    };
  }

  api.get('/health', async (req, res) => {
    await db.command({ ping: 1 });
    res.json({ status: 'ok' });
  });
  api.get('/live/menu', live.subscribe('menu'));
  api.get('/live/operations', staff(...roleAccounts), live.subscribe('operations'));
  api.get('/menu', async (req, res) => {
    const groups = await categories.find(active).sort({ sortOrder: 1, name: 1 }).toArray();
    const items = await menuItems.find({ categoryId: { $in: groups.map(group => group._id) },
      isAvailable: true }, { projection: menuItemProjection }).sort({ name: 1 }).toArray();
    res.json({ categories: groups, items: items.map(item => catalogItem(item)), deliveryUrl: await getDeliveryUrl() });
  });
  api.get('/menu/items/:id/photo/:revision', sendMenuPhoto({ isAvailable: true }, true));
  api.get('/tables', async (req, res) => res.json((await tables.find(active).sort({ code: 1 }).toArray()).map(safeTable)));
  api.post('/orders', guestWriteLimit, async (req, res) => {
    const order = await makeOrder(db, client, schemas.order.parse(req.body), key(req));
    live.publish('operations');
    res.status(201).json({ ...await publicOrder(order), trackingKey: order.trackingKey });
  });
  api.get('/orders/:code', async (req, res) => res.json(await publicOrder(await lookup(orders, 'orderNumber', req))));
  api.post('/orders/:code/cancel', guestWriteLimit, async (req, res) => {
    const order = await lookup(orders, 'orderNumber', req);
    const updated = await orders.findOneAndUpdate({ _id: order._id, status: 'PENDING' },
      { $set: { status: 'CANCELLED', updatedAt: new Date() } }, { returnDocument: 'after' });
    requireThat(updated, 409, 'Only pending orders can be cancelled by a guest.');
    live.publish('operations');
    res.json(await publicOrder(updated));
  });
  api.post('/orders/:code/requests', guestWriteLimit, async (req, res) => {
    const { type } = schemas.service.parse(req.body);
    const order = await lookup(orders, 'orderNumber', req);
    requireThat(order.orderType === 'DINE_IN', 400, 'Service requests are available for dine-in orders.');
    const request = { id: trackingKey(), type, status: 'PENDING', createdAt: new Date() };
    const updated = await orders.findOneAndUpdate({ _id: order._id,
      status: { $nin: ['CANCELLED', 'COMPLETED'] },
      'requests.99': { $exists: false },
      requests: { $not: { $elemMatch: { type, status: { $ne: 'RESOLVED' } } } },
    }, { $push: { requests: request } }, { returnDocument: 'after' });
    requireThat(updated, 409, 'This request is already open or the order is closed.');
    live.publish('operations');
    res.status(201).json(request);
  });
  api.post('/reservations', guestWriteLimit, async (req, res) => {
    const booking = await reserve(db, client, schemas.reservation.parse(req.body), key(req));
    live.publish('operations');
    res.status(201).json({ ...reservationSummary(booking), trackingKey: booking.trackingKey });
  });
  api.get('/reservations/:code', async (req, res) =>
    res.json(reservationSummary(await lookup(reservations, 'reservationCode', req))));

  api.get('/operations', staff(...roleAccounts), async (req, res) => {
    const [recentOrders, recentReservations] = await Promise.all([
      orders.find().sort({ createdAt: -1 }).limit(100).toArray(),
      reservations.find().sort({ startAt: -1 }).limit(100).toArray(),
    ]);
    const customerIds = [...recentOrders, ...recentReservations].flatMap(row => row.customerId ? [row.customerId] : []);
    const people = await db.collection('customers').find({ _id: { $in: customerIds } }).toArray();
    const tableList = (await tables.find().sort({ code: 1 }).toArray()).map(safeTable);
    const context = entry => ({
      customer: people.find(person => person._id.equals(entry.customerId)),
      table: tableList.find(table => table._id.equals(entry.tableId)),
    });
    const withBills = await Promise.all(recentOrders.map(async order => ({
      ...noSecrets(order), ...context(order), bill: await bill(db, order),
      next: allowedOrderSteps(order),
    })));
    res.json({ orders: withBills, reservations: recentReservations.map(entry => ({
      ...noSecrets(entry), ...context(entry), next: reservationSteps[entry.status] ?? [],
    })) });
  });
  api.patch('/operations/orders/:id/status', staff('ADMIN', 'STAFF'), async (req, res) => {
    const orderId = id(req);
    const { status } = schemas.orderStatus.parse(req.body);
    const order = await orders.findOne({ _id: orderId });
    requireThat(order, 404, 'Order not found.');
    requireThat(allowedOrderSteps(order).includes(status), 409, 'That order status change is unavailable.');
    const updated = await orders.findOneAndUpdate({ _id: orderId, status: order.status },
      { $set: { status, updatedAt: new Date() } }, { returnDocument: 'after' });
    requireThat(updated, 409, 'The order changed. Refresh and try again.');
    live.publish('operations');
    res.json(noSecrets(updated));
  });
  api.patch('/operations/orders/:id/requests/:requestId', staff('ADMIN', 'STAFF'), async (req, res) => {
    const orderId = id(req);
    const requestId = z.string().regex(/^[a-f0-9]{48}$/).parse(req.params.requestId);
    const { status } = schemas.requestStatus.parse(req.body);
    const allowedPrevious = Object.keys(requestSteps).filter(from => requestSteps[from].includes(status));
    const result = await orders.updateOne({ _id: orderId,
      requests: { $elemMatch: { id: requestId, status: { $in: allowedPrevious } } } },
    { $set: { 'requests.$.status': status, 'requests.$.updatedAt': new Date() } });
    requireThat(result.matchedCount, 409, 'That service request changed or could not be found.');
    live.publish('operations');
    res.sendStatus(204);
  });
  api.patch('/operations/reservations/:id/status', staff('ADMIN', 'STAFF'), async (req, res) => {
    const { status } = schemas.reservationStatus.parse(req.body);
    const allowedPrevious = Object.keys(reservationSteps).filter(from => reservationSteps[from].includes(status));
    const updated = await reservations.findOneAndUpdate({ _id: id(req), status: { $in: allowedPrevious } },
      { $set: { status, updatedAt: new Date() } }, { returnDocument: 'after' });
    requireThat(updated, 409, 'That reservation status change is unavailable.');
    live.publish('operations');
    res.json(noSecrets(updated));
  });
  api.post('/operations/orders/:id/payments', staff('ADMIN', 'CASHIER'), async (req, res) => {
    const { method } = schemas.payment.parse(req.body);
    const payment = await recordPayment(db, client, id(req), method, req.staff._id);
    live.publish('operations');
    res.status(201).json(payment);
  });

  const admin = staff('ADMIN');
  const adminItem = item => catalogItem(item, '/api/admin/items');
  api.get('/admin/items/:id/photo/:revision', admin, sendMenuPhoto({}));
  api.get('/admin/catalog', admin, async (req, res) => {
    const [allCategories, allItems, allTables, allUsers] = await Promise.all([
      categories.find().sort({ sortOrder: 1 }).toArray(),
      menuItems.find({}, { projection: menuItemProjection }).sort({ name: 1 }).toArray(),
      tables.find().sort({ code: 1 }).toArray(), users.find({}, { projection: userProjection }).sort({ email: 1 }).toArray(),
    ]);
    res.json({ categories: allCategories, items: allItems.map(adminItem), tables: allTables.map(safeTable), users: allUsers, deliveryUrl: await getDeliveryUrl() });
  });
  api.put('/admin/delivery', admin, async (req, res) => {
    const { deliveryUrl } = schemas.delivery.parse(req.body);
    await settings.updateOne({ _id: 'externalDelivery' }, { $set: { url: deliveryUrl || null } }, { upsert: true });
    live.publish('menu');
    res.json({ deliveryUrl: deliveryUrl || null });
  });
  for (const [path, collection, schema] of [
    ['categories', categories, schemas.category], ['items', menuItems, schemas.menuItem], ['tables', tables, schemas.table],
  ]) {
    const writeHandlers = path === 'items' ? [admin, itemJson] : [admin];
    const publishCatalogChange = () => live.publish(path === 'tables' ? 'operations' : 'menu');
    async function catalogRecord(req) {
      const doc = schema.parse(req.body);
      if (path === 'items') {
        requireThat(await categories.findOne({ _id: doc.categoryId }), 400, 'Choose an existing category.');
        doc.updatedAt = new Date();
      }
      return doc;
    }
    api.post('/admin/' + path, ...writeHandlers, async (req, res) => {
      const doc = await catalogRecord(req);
      if (path === 'items') doc.createdAt = doc.updatedAt;
      await collection.insertOne(doc);
      publishCatalogChange();
      res.status(201).json(path === 'items' ? adminItem(doc) : doc);
    });
    api.put('/admin/' + path + '/:id', ...writeHandlers, async (req, res) => {
      const doc = await collection.findOneAndUpdate({ _id: id(req) },
        { $set: await catalogRecord(req) }, { returnDocument: 'after',
          projection: path === 'items' ? menuItemProjection : undefined });
      requireThat(doc, 404, 'Record not found.');
      publishCatalogChange();
      res.json(path === 'items' ? adminItem(doc) : doc);
    });
    api.delete('/admin/' + path + '/:id', admin, async (req, res) => {
      const flag = path === 'items' ? 'isAvailable' : 'isActive';
      const result = await collection.updateOne({ _id: id(req) }, { $set: { [flag]: false } });
      requireThat(result.matchedCount, 404, 'Record not found.');
      publishCatalogChange();
      res.sendStatus(204);
    });
  }
  api.post('/admin/users', admin, async (req, res) => {
    const { password, ...data } = schemas.user.parse(req.body);
    const user = { ...data, passwordHash: hashPassword(password), isActive: true, createdAt: new Date() };
    const { insertedId } = await users.insertOne(user);
    res.status(201).json(await users.findOne({ _id: insertedId }, { projection: userProjection }));
  });
  api.patch('/admin/users/:id', admin, async (req, res) => {
    const target = id(req);
    requireThat(!target.equals(req.staff._id), 400, 'Ask another admin to change your account.');
    const data = z.object({ isActive: z.boolean() }).parse(req.body);
    const user = await users.findOneAndUpdate({ _id: target },
      { $set: data, $unset: { sessionHash: '', sessionExpiresAt: '' } },
      { returnDocument: 'after', projection: userProjection });
    requireThat(user, 404, 'Account not found.');
    res.json(user);
  });
  api.get('/admin/tables/:id/qr', admin, async (req, res) => {
    const table = await tables.findOne({ _id: id(req), isActive: true });
    requireThat(table, 404, 'Active table not found.');
    requireThat(config.publicOrigin, 503, 'Configure PUBLIC_ORIGIN before generating table QR codes.');
    const url = new URL('/?table=' + encodeURIComponent(table.code) + '#menu', config.publicOrigin);
    res.type('png').send(await QRCode.toBuffer(url.href, { width: 320, margin: 2 }));
  });

  api.use((req, res) => res.status(404).json({ error: 'Endpoint not found.' }));
  app.use(express.static(frontend));
  app.use((error, req, res, next) => {
    if (res.headersSent) return next(error);
    if (error instanceof ZodError) return res.status(400).json({
      error: error.issues.map(issue => [issue.path.join('.'), issue.message].filter(Boolean).join(' — ')).join(' '),
    });
    if (error instanceof HttpError) return res.status(error.status).json({ error: error.message });
    if (error.code === 11000) return res.status(409).json({ error: 'A record with that code or email already exists.' });
    if (error.status === 400 || error.status === 413) return res.status(error.status).json({ error: 'Invalid or oversized request.' });
    console.error('CAPO request failure:', error.name, error.code ?? '');
    return res.status(500).json({ error: 'The request could not be completed.' });
  });
  return app;
}

function reservationSummary(entry) {
  const { reservationCode, startAt, endAt, guestCount, status } = entry;
  return { reservationCode, startAt, endAt, guestCount, status };
}

function allowedOrderSteps(order) {
  const steps = orderSteps[order.status] ?? [];
  return steps.filter(step => !(order.orderType === 'TAKEOUT' && step === 'SERVED')
    && !(order.orderType === 'DINE_IN' && order.status === 'READY' && step === 'COMPLETED'));
}
