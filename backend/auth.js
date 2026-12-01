import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { rateLimit } from 'express-rate-limit';
import { requireThat, schemas } from './validation.js';

const sessionCookie = 'capo_staff';
const life = 8 * 60 * 60 * 1000;
const hash = value => createHash('sha256').update(value).digest('hex');
const dummy = hashPassword('placeholder-for-timing-only');

export function hashPassword(password) {
  const salt = randomBytes(16).toString('hex');
  return ['scrypt', salt, scryptSync(password, salt, 64).toString('hex')].join('$');
}

function validPassword(password, encoded) {
  const [algorithm, salt, key] = encoded.split('$');
  if (algorithm !== 'scrypt' || !/^[0-9a-f]{32}$/.test(salt) || !/^[0-9a-f]{128}$/.test(key)) return false;
  return timingSafeEqual(Buffer.from(key, 'hex'), scryptSync(password, salt, 64));
}

const cookieValue = req => req.headers.cookie?.split(';').map(entry => entry.trim())
  .find(entry => entry.startsWith(sessionCookie + '='))?.split('=')[1];
const profile = ({ fullName, email, role }) => ({ fullName, email, role });

export function staffAuth(router, users, secureCookies) {
  const cookie = { httpOnly: true, sameSite: 'strict', secure: secureCookies, path: '/api' };
  const limit = rateLimit({ windowMs: 15 * 60 * 1000, limit: 10, standardHeaders: 'draft-8',
    legacyHeaders: false, message: { error: 'Too many sign-in attempts. Try again later.' },
    skipSuccessfulRequests: true });

  const allow = (...roles) => async (req, res, next) => {
    const token = cookieValue(req);
    requireThat(token && /^[a-f0-9]{64}$/.test(token), 401, 'Sign in to continue.');
    const user = await users.findOne({
      isActive: true, sessionHash: hash(token), sessionExpiresAt: { $gt: new Date() },
    }, { projection: { fullName: 1, email: 1, role: 1 } });
    requireThat(user, 401, 'Your staff session has expired. Sign in again.');
    requireThat(!roles.length || roles.includes(user.role), 403, 'Your role cannot perform this action.');
    req.staff = user;
    next();
  };

  router.post('/auth/login', limit, async (req, res) => {
    const { email, password } = schemas.login.parse(req.body);
    const user = await users.findOne({ email, isActive: true });
    const valid = validPassword(password, user?.passwordHash ?? dummy);
    requireThat(user && valid, 401, 'Email or password is incorrect.');
    const token = randomBytes(32).toString('hex');
    await users.updateOne({ _id: user._id }, { $set: {
      sessionHash: hash(token), sessionExpiresAt: new Date(Date.now() + life),
    } });
    res.cookie(sessionCookie, token, { ...cookie, maxAge: life }).json(profile(user));
  });

  router.get('/auth/me', allow(), (req, res) => res.json(profile(req.staff)));
  router.post('/auth/logout', allow(), async (req, res) => {
    await users.updateOne({ _id: req.staff._id, sessionHash: hash(cookieValue(req)) },
      { $unset: { sessionHash: '', sessionExpiresAt: '' } });
    res.clearCookie(sessionCookie, cookie).sendStatus(204);
  });
  return allow;
}
