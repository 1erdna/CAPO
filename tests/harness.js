import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { MongoClient } from 'mongodb';
import { buildApp } from '../backend/app.js';
import { hashPassword } from '../backend/auth.js';

export async function testServer() {
  const uri = process.env.CAPO_TEST_MONGODB_URI;
  if (!uri) throw new Error('Set CAPO_TEST_MONGODB_URI to a seeded, disposable CAPO replica set.');
  const client = new MongoClient(uri);
  await client.connect();
  const db = client.db('capo_db');
  const suffix = randomUUID().slice(0, 8);
  const password = 'Classroom-test-' + suffix;
  const accounts = Object.fromEntries(['ADMIN', 'STAFF', 'CASHIER']
    .map(role => [role, { fullName: role + ' Test', email: role.toLowerCase() + '-' + suffix + '@example.test', password, role }]));
  await db.collection('users').insertMany(Object.values(accounts).map(({ password, ...user }) => ({
    ...user, passwordHash: hashPassword(password), isActive: true, createdAt: new Date(),
  })));
  const app = buildApp(client, db, { publicOrigin: 'http://capo.example.test' });
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = 'http://127.0.0.1:' + server.address().port;
  const cookies = {};
  async function request(path, { method = 'GET', body, headers = {}, role } = {}) {
    if (role) headers = { ...headers, cookie: cookies[role] ?? '' };
    if (body !== undefined) headers = { ...headers, 'content-type': 'application/json' };
    const response = await fetch(origin + '/api' + path, { method, body: JSON.stringify(body), headers });
    const content = response.headers.get('content-type') ?? '';
    return { status: response.status, headers: response.headers,
      data: content.includes('application/json') ? await response.json() : Buffer.from(await response.arrayBuffer()) };
  }
  async function login(role) {
    const result = await request('/auth/login', { method: 'POST', body: accounts[role] });
    if (result.status !== 200) throw new Error('Test account login failed: ' + JSON.stringify(result.data));
    cookies[role] = result.headers.get('set-cookie').split(';')[0];
    return result;
  }
  return { client, db, origin, accounts, request, login, suffix,
    async close() {
      app.locals.closeLiveUpdates();
      await new Promise(resolve => server.close(resolve));
      await client.close();
    },
  };
}

export const freshKey = () => ({ 'Idempotency-Key': randomUUID() });
export const tracking = row => ({ 'X-Tracking-Key': row.trackingKey });
