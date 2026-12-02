import { MongoClient } from 'mongodb';
import { hashPassword } from './auth.js';
import { schemas } from './validation.js';

if (!process.env.MONGODB_URI) throw new Error('Set MONGODB_URI first.');
const input = schemas.user.safeParse({
  fullName: process.env.CAPO_ADMIN_NAME ?? 'CAPO Administrator',
  email: process.env.CAPO_ADMIN_EMAIL, password: process.env.CAPO_ADMIN_PASSWORD, role: 'ADMIN',
});
if (!input.success) throw new Error('Set a valid CAPO_ADMIN_EMAIL and CAPO_ADMIN_PASSWORD (12 characters minimum).');
const { password, ...user } = input.data;
const client = new MongoClient(process.env.MONGODB_URI);
try {
  const result = await client.db('capo_db').collection('users').updateOne({ email: user.email },
    { $setOnInsert: { ...user, passwordHash: hashPassword(password), isActive: true, createdAt: new Date() } },
    { upsert: true });
  console.log(result.upsertedCount ? 'Administrator created.' : 'Account already exists. Its credentials were preserved.');
} catch (error) {
  console.error('Administrator setup failed:', error.name, error.code ?? '');
  process.exitCode = 1;
} finally {
  await client.close();
}
