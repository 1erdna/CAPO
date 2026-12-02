import { randomBytes, randomUUID } from 'node:crypto';
import { ObjectId } from 'mongodb';
import { requireThat } from './validation.js';

export const orderSteps = {
  PENDING: ['CONFIRMED', 'CANCELLED'],
  CONFIRMED: ['PREPARING', 'CANCELLED'],
  PREPARING: ['READY'],
  READY: ['SERVED', 'COMPLETED'],
  SERVED: ['COMPLETED'],
};
export const reservationSteps = {
  PENDING: ['CONFIRMED', 'CANCELLED'],
  CONFIRMED: ['SEATED', 'CANCELLED', 'NO_SHOW'],
  SEATED: ['COMPLETED'],
};
export const requestSteps = { PENDING: ['ACKNOWLEDGED', 'RESOLVED'], ACKNOWLEDGED: ['RESOLVED'] };
export const displayCode = prefix => prefix + '-' + randomBytes(6).toString('hex').toUpperCase();
export const trackingKey = () => randomBytes(24).toString('hex');
const activeReservations = ['PENDING', 'CONFIRMED', 'SEATED'];
export const reservationEnd = start => new Date(start.getTime() + 90 * 60000);

export async function makeOrder(db, client, input, submissionKey) {
  const orders = db.collection('orders');
  return client.withSession(session => session.withTransaction(async () => {
    const options = { session };
    const previous = await orders.findOne({ submissionKey }, options);
    if (previous) return previous;
    if (input.orderType === 'DINE_IN') {
      const table = input.tableId && await db.collection('restaurantTables')
        .findOne({ _id: input.tableId, isActive: true }, options);
      requireThat(table, 400, 'Choose an active table for dine-in.');
    }
    const catalog = await db.collection('menuItems').find({
      _id: { $in: input.items.map(item => item.menuItemId) }, isAvailable: true,
    }, { ...options, projection: { photo: 0 } }).toArray();
    const categories = await db.collection('menuCategories').find({
      _id: { $in: catalog.map(item => item.categoryId) }, isActive: true,
    }, options).toArray();
    const items = input.items.map(line => {
      const item = catalog.find(entry => entry._id.equals(line.menuItemId));
      requireThat(item && categories.some(category => category._id.equals(item.categoryId)),
        409, 'A menu item is unavailable. Refresh the menu and try again.');
      return priceLine(item, line);
    });
    const subtotal = items.reduce((sum, item) => sum + item.lineTotalCentavos, 0);
    requireThat(subtotal <= 2147483647, 400, 'Order total exceeds the supported amount.');
    const now = new Date();
    const { insertedId: customerId } = await db.collection('customers')
      .insertOne({ ...input.customer, createdAt: now }, options);
    const order = {
      _id: new ObjectId(), orderNumber: displayCode('ORD'), submissionKey, trackingKey: trackingKey(),
      customerId, tableId: input.orderType === 'DINE_IN' ? input.tableId : null,
      orderType: input.orderType, status: 'PENDING', items, requests: [],
      totals: { subtotalCentavos: subtotal, discountCentavos: 0, taxCentavos: 0,
        deliveryFeeCentavos: 0, totalCentavos: subtotal },
      createdAt: now, updatedAt: now,
    };
    await orders.insertOne(order, options);
    return order;
  })).catch(async error => {
    if (error.code !== 11000 || !error.keyPattern?.submissionKey) throw error;
    const previous = await orders.findOne({ submissionKey });
    if (!previous) throw error;
    return previous;
  });
}

function priceLine(item, line) {
  const selectedModifiers = [];
  for (const group of item.modifierGroups) {
    const selected = line.modifiers.filter(choice => choice.groupCode === group.code);
    const codes = new Set(selected.map(choice => choice.optionCode));
    requireThat(codes.size === selected.length && codes.size >= group.minSelect && codes.size <= group.maxSelect,
      400, 'Check the selection limits for ' + group.name + '.');
    for (const code of codes) {
      const option = group.options.find(entry => entry.code === code && entry.isAvailable);
      requireThat(option, 409, 'A menu option is unavailable.');
      selectedModifiers.push({ groupCode: group.code, optionCode: code,
        name: option.name, priceDeltaCentavos: option.priceDeltaCentavos });
    }
  }
  requireThat(selectedModifiers.length === line.modifiers.length, 400, 'Unknown menu option group.');
  const extras = selectedModifiers.reduce((sum, entry) => sum + entry.priceDeltaCentavos, 0);
  return {
    menuItemId: item._id, sku: item.sku, name: item.name, quantity: line.quantity,
    unitPriceCentavos: item.priceCentavos, selectedModifiers, specialInstructions: line.specialInstructions,
    lineTotalCentavos: (item.priceCentavos + extras) * line.quantity,
  };
}

export async function reserve(db, client, input, submissionKey) {
  const reservations = db.collection('reservations');
  return client.withSession(session => session.withTransaction(async () => {
    const options = { session };
    const previous = await reservations.findOne({ submissionKey }, options);
    if (previous) return previous;
    const now = new Date();
    requireThat(input.startAt > now && input.startAt.getTime() <= now.getTime() + 90 * 86400000,
      400, 'Choose a future reservation within 90 days.');
    const endAt = reservationEnd(input.startAt);
    // Serialize bookings per table. A conflicting transaction retries against a fresh snapshot.
    const table = await db.collection('restaurantTables').findOneAndUpdate(
      { _id: input.tableId, isActive: true, capacity: { $gte: input.guestCount } },
      { $inc: { bookingVersion: 1 } }, options);
    requireThat(table, 400, 'This table is unavailable or too small for your group.');
    const overlap = await reservations.findOne({
      tableId: table._id, status: { $in: activeReservations },
      startAt: { $lt: endAt }, endAt: { $gt: input.startAt },
    }, options);
    requireThat(!overlap, 409, 'This table is already reserved during that time.');
    const { insertedId: customerId } = await db.collection('customers').insertOne({
      ...input.customer, createdAt: now,
    }, options);
    const reservation = {
      _id: new ObjectId(), reservationCode: displayCode('RSV'), submissionKey, trackingKey: trackingKey(), customerId,
      tableId: table._id, startAt: input.startAt, endAt, guestCount: input.guestCount,
      notes: input.notes, status: 'PENDING', createdAt: now, updatedAt: now,
    };
    await reservations.insertOne(reservation, options);
    return reservation;
  })).catch(async error => {
    if (error.code !== 11000 || !error.keyPattern?.submissionKey) throw error;
    const previous = await reservations.findOne({ submissionKey });
    if (!previous) throw error;
    return previous;
  });
}

export async function bill(db, order, options = {}) {
  const records = await db.collection('payments').find({ orderId: order._id, status: 'PAID' }, options)
    .sort({ createdAt: 1 }).toArray();
  const paidCentavos = records.reduce((amount, entry) => amount + entry.amountCentavos, 0);
  return {
    invoiceNumber: 'INV-' + order.orderNumber,
    totalCentavos: order.totals.totalCentavos, paidCentavos,
    balanceCentavos: Math.max(0, order.totals.totalCentavos - paidCentavos),
    receipts: records.map(({ method, amountCentavos, mode, transactionReference, paidAt }) =>
      ({ method, amountCentavos, mode, transactionReference, paidAt })),
  };
}

export function recordPayment(db, client, orderId, method, staffId) {
  return client.withSession(session => session.withTransaction(async () => {
    const options = { session };
    const order = await db.collection('orders').findOneAndUpdate(
      { _id: orderId, status: { $in: ['READY', 'SERVED', 'COMPLETED'] } },
      { $inc: { billingVersion: 1 }, $set: { updatedAt: new Date() } }, options);
    requireThat(order, 409, 'Orders must be ready or served before recording a payment.');
    const current = await bill(db, order, options);
    requireThat(current.balanceCentavos > 0, 409, 'This order is already paid.');
    const now = new Date();
    await db.collection('payments').insertOne({
      orderId, amountCentavos: current.balanceCentavos, method,
      status: 'PAID', mode: 'DEMO', recordedByUserId: staffId, transactionReference: 'DEMO-' + randomUUID(),
      paidAt: now, createdAt: now,
    }, options);
    return bill(db, order, options);
  }));
}
