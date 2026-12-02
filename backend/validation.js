import { z } from 'zod';
import { ObjectId } from 'mongodb';
import { createHash } from 'node:crypto';

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function requireThat(condition, status, message) {
  if (!condition) throw new HttpError(status, message);
}

const text = (max = 120) => z.string().trim().min(1).max(max);
const optional = (max) => z.string().trim().max(max).default('');
const integer = (min, max) => z.number().int().min(min).max(max);
const code = z.string().trim().toUpperCase().regex(/^[A-Z0-9][A-Z0-9-]{0,39}$/);
export const objectId = z.string().regex(/^[a-f0-9]{24}$/i).transform(value => new ObjectId(value));
export const email = z.string().trim().toLowerCase().max(254).pipe(z.email());
const customer = z.object({ fullName: text(), phone: optional(40) });
const money = integer(0, 1000000);
const date = z.iso.datetime({ offset: true }).transform(value => new Date(value));
const maxMenuPhotoBytes = 256 * 1024;
const menuPhoto = z.base64().max(4 * Math.ceil(maxMenuPhotoBytes / 3)).transform((value, ctx) => {
  const bytes = Buffer.from(value, 'base64');
  if (bytes.length > maxMenuPhotoBytes || bytes.length < 5 ||
      bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff || bytes.readUInt16BE(bytes.length - 2) !== 0xffd9) {
    ctx.addIssue({ code: 'custom', message: 'Upload a JPEG photo no larger than 256 KB after resizing.' });
    return z.NEVER;
  }
  return { bytes, revision: createHash('sha256').update(bytes).digest('hex') };
});

const option = z.object({ code, name: text(), priceDeltaCentavos: money, isAvailable: z.boolean().default(true) });
const groups = z.array(z.object({
  code, name: text(), minSelect: integer(0, 8), maxSelect: integer(1, 8),
  options: z.array(option).min(1).max(8),
})).max(6).superRefine((value, ctx) => {
  const unique = entries => new Set(entries.map(entry => entry.code)).size === entries.length;
  if (!unique(value) || value.some(group => !unique(group.options)
      || group.minSelect > group.maxSelect
      || group.maxSelect > group.options.length
      || group.minSelect > group.options.filter(entry => entry.isAvailable).length)) {
    ctx.addIssue({ code: 'custom', message: 'Modifier codes and selection limits must be valid.' });
  }
});

export const schemas = {
  login: z.object({ email, password: z.string().min(1).max(200) }),
  user: z.object({ email, fullName: text(), password: z.string().min(12).max(200),
    role: z.enum(['ADMIN', 'STAFF', 'CASHIER']) }),
  order: z.object({
    customer, orderType: z.enum(['DINE_IN', 'TAKEOUT']), tableId: objectId.optional(),
    items: z.array(z.object({
      menuItemId: objectId, quantity: integer(1, 20), specialInstructions: optional(250),
      modifiers: z.array(z.object({ groupCode: code, optionCode: code })).max(48).default([]),
    })).min(1).max(25),
  }),
  reservation: z.object({
    customer: customer.extend({ phone: z.string().trim().regex(/^[+0-9() .-]{7,40}$/) }),
    tableId: objectId, startAt: date, guestCount: integer(1, 30), notes: optional(250),
  }),
  service: z.object({ type: z.enum(['ASSISTANCE', 'BILL']) }),
  requestStatus: z.object({ status: z.enum(['ACKNOWLEDGED', 'RESOLVED']) }),
  orderStatus: z.object({ status: z.enum(['CONFIRMED', 'PREPARING', 'READY', 'SERVED', 'COMPLETED', 'CANCELLED']) }),
  reservationStatus: z.object({ status: z.enum(['CONFIRMED', 'SEATED', 'COMPLETED', 'CANCELLED', 'NO_SHOW']) }),
  payment: z.object({ method: z.enum(['CASH', 'CARD', 'E_WALLET']) }),
  delivery: z.object({ deliveryUrl: z.string().trim().max(500).refine(value => {
    if (!value) return true;
    const address = URL.parse(value);
    return address?.protocol === 'https:' && !address.username && !address.password;
  }, 'Enter an HTTPS storefront URL.') }),
  category: z.object({ code, name: text(), kind: z.enum(['Foods', 'Drinks', 'Add-ons']).default('Foods'), sortOrder: integer(0, 1000), isActive: z.boolean() }),
  menuItem: z.object({
    sku: code, categoryId: objectId, name: text(), description: optional(350),
    priceCentavos: integer(1, 1000000), isAvailable: z.boolean(), modifierGroups: groups, photo: menuPhoto.nullish(),
  }),
  table: z.object({ code, capacity: integer(1, 30), isActive: z.boolean() }),
};
