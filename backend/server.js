import { MongoClient } from 'mongodb';
import { buildApp } from './app.js';

const uri = process.env.MONGODB_URI;
if (!uri) throw new Error('Set MONGODB_URI in your environment or .env file.');
const port = Number(process.env.PORT ?? 3000);
const host = process.env.HOST ?? '127.0.0.1';
const origin = new URL(process.env.PUBLIC_ORIGIN ?? ('http://localhost:' + port));
const delivery = process.env.EXTERNAL_DELIVERY_URL ? new URL(process.env.EXTERNAL_DELIVERY_URL) : null;
if (!['http:', 'https:'].includes(origin.protocol) || (delivery &&
    (delivery.protocol !== 'https:' || delivery.username || delivery.password))) {
  throw new Error('Use an HTTP(S) public origin and an HTTPS external delivery URL.');
}
if (process.env.NODE_ENV === 'production' && origin.protocol !== 'https:') {
  throw new Error('Production requires an HTTPS PUBLIC_ORIGIN.');
}

const client = new MongoClient(uri);
try {
  await client.connect();
  const db = client.db('capo_db');
  const topology = await db.admin().command({ hello: 1 });
  if (!topology.setName && topology.msg !== 'isdbgrid') {
    throw new Error('CAPO needs a MongoDB replica set or Atlas cluster for transactions.');
  }
  const app = buildApp(client, db, {
    publicOrigin: origin.origin, deliveryUrl: delivery?.href,
    secureCookies: origin.protocol === 'https:', trustProxy: process.env.TRUST_PROXY_HOPS
      ? Number(process.env.TRUST_PROXY_HOPS) : 0,
  });
  const server = app.listen(port, host, () => console.log('CAPO is listening on ' + host + ':' + port));
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.once(signal, () => {
      app.locals.closeLiveUpdates();
      server.close(async () => {
        await client.close();
        process.exit(0);
      });
    });
  }
} catch (error) {
  await client.close();
  console.error('CAPO startup failed:', error.name === 'Error' ? error.message : error.name);
  process.exitCode = 1;
}
