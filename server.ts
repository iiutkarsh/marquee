import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import cookieParser from 'cookie-parser';
import express, { type NextFunction, type Request, type Response } from 'express';
import { createServer as createViteServer } from 'vite';
import {
  SESSION_COOKIE_NAME,
  STATE_COOKIE_NAME,
  consumeOAuthState,
  createOAuthState,
  deleteOAuthSession,
  getOAuthSession,
  getRedirectUri,
  isAllowedRequestOrigin,
  renderOAuthCallbackHtml,
  saveOAuthSession,
} from './server/oauthHelpers.ts';

type UserRole = 'user' | 'admin';

interface AuthenticatedUser {
  id: number;
  name: string;
  email: string;
  role: UserRole;
}

interface AuthedRequest extends Request {
  user?: AuthenticatedUser;
}

interface UserRow {
  id: number;
  name: string;
  email: string;
  password_hash: string;
  role: UserRole;
  provider?: string;
  created_at: string;
}

interface EventRow {
  id: number;
  event_code: string;
  name: string;
  category: string;
  venue: string;
  location: string;
  date_time: string;
  ends_at: string;
  price_cents: number;
  total_seats: number;
  seats_available: number;
  description: string;
  image_url: string;
  created_at: string;
}

interface BookingJoinRow {
  id: number;
  booking_code: string;
  user_id: number;
  event_id: number;
  tickets: number;
  total_price_cents: number;
  status: 'confirmed' | 'cancelled';
  booked_at: string;
  cancelled_at: string | null;
  event_code: string;
  event_name: string;
  event_category: string;
  event_venue: string;
  event_location: string;
  event_date_time: string;
  event_ends_at: string;
  event_image_url: string;
}

const PORT = Number(process.env.PORT) || 3000;
const AUTH_SECRET = process.env.AUTH_SECRET || crypto.randomBytes(32).toString('hex');
const TOKEN_TTL_MS = 1000 * 60 * 60 * 24 * 7;

const dataDir = path.resolve(process.cwd(), 'data');
fs.mkdirSync(dataDir, { recursive: true });
const dbPath = path.join(dataDir, 'marquee.db');
const db = new DatabaseSync(dbPath);

function initSchema() {
  db.exec(`
    PRAGMA foreign_keys = ON;
    PRAGMA journal_mode = WAL;
  `);

  const existingCols = db.prepare('PRAGMA table_info(events)').all() as Array<{ name: string }>;
  const hasOldSchema = existingCols.length > 0 && !existingCols.some((c) => c.name === 'event_code');
  if (hasOldSchema) {
    db.exec(`
      DROP TABLE IF EXISTS bookings;
      DROP TABLE IF EXISTS events;
    `);
  }

  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL DEFAULT '',
      role TEXT NOT NULL CHECK(role IN ('user', 'admin')) DEFAULT 'user',
      provider TEXT NOT NULL DEFAULT 'local',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      event_code TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      category TEXT NOT NULL,
      venue TEXT NOT NULL,
      location TEXT NOT NULL,
      date_time TEXT NOT NULL,
      ends_at TEXT NOT NULL,
      price_cents INTEGER NOT NULL CHECK(price_cents >= 0),
      total_seats INTEGER NOT NULL CHECK(total_seats >= 1),
      seats_available INTEGER NOT NULL CHECK(seats_available >= 0),
      description TEXT NOT NULL,
      image_url TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS bookings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      booking_code TEXT NOT NULL UNIQUE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
      tickets INTEGER NOT NULL CHECK(tickets >= 1),
      total_price_cents INTEGER NOT NULL CHECK(total_price_cents >= 0),
      status TEXT NOT NULL CHECK(status IN ('confirmed', 'cancelled')) DEFAULT 'confirmed',
      booked_at TEXT NOT NULL,
      cancelled_at TEXT
    );
  `);

  const userCols = db.prepare('PRAGMA table_info(users)').all() as Array<{ name: string }>;
  if (userCols.length > 0 && !userCols.some((c) => c.name === 'provider')) {
    db.exec("ALTER TABLE users ADD COLUMN provider TEXT NOT NULL DEFAULT 'local'");
  }
}

initSchema();

function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  const derivedBuffer = crypto.scryptSync(password, salt, 64);
  const expectedBuffer = Buffer.from(expectedHex, 'hex');
  if (derivedBuffer.length !== expectedBuffer.length) return false;
  return crypto.timingSafeEqual(derivedBuffer, expectedBuffer);
}

function safeCompareStrings(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function signToken(user: AuthenticatedUser): string {
  const payload = {
    sub: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    exp: Date.now() + TOKEN_TTL_MS,
  };
  const encodedPayload = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', AUTH_SECRET).update(encodedPayload).digest('base64url');
  return `${encodedPayload}.${sig}`;
}

function verifyToken(token: string): AuthenticatedUser | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encodedPayload, sig] = parts;
  if (!encodedPayload || !sig) return null;
  const expectedSig = crypto
    .createHmac('sha256', AUTH_SECRET)
    .update(encodedPayload)
    .digest('base64url');
  if (!safeCompareStrings(sig, expectedSig)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(encodedPayload, 'base64url').toString('utf8')) as {
      sub?: unknown;
      name?: unknown;
      email?: unknown;
      role?: unknown;
      exp?: unknown;
    };
    if (
      typeof parsed.sub !== 'number' ||
      typeof parsed.name !== 'string' ||
      typeof parsed.email !== 'string' ||
      (parsed.role !== 'user' && parsed.role !== 'admin') ||
      typeof parsed.exp !== 'number'
    ) {
      return null;
    }
    if (parsed.exp < Date.now()) return null;
    return {
      id: parsed.sub,
      name: parsed.name,
      email: parsed.email,
      role: parsed.role,
    };
  } catch {
    return null;
  }
}

function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function isSafeImageUrl(url: string): boolean {
  const trimmed = url.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('poster:')) return /^poster:[a-z0-9_-]+$/i.test(trimmed);
  if (trimmed.startsWith('/src/assets/')) return !trimmed.includes('..');
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function formatEvent(row: EventRow) {
  return {
    id: row.id,
    eventCode: row.event_code,
    name: row.name,
    category: row.category,
    venue: row.venue,
    location: row.location,
    dateTime: row.date_time,
    endsAt: row.ends_at,
    priceCents: row.price_cents,
    totalSeats: row.total_seats,
    seatsAvailable: row.seats_available,
    description: row.description,
    imageUrl: row.image_url,
    createdAt: row.created_at,
  };
}

function formatBooking(row: BookingJoinRow) {
  const now = Date.now();
  const startsMs = new Date(row.event_date_time).getTime();
  return {
    id: row.id,
    bookingCode: row.booking_code,
    userId: row.user_id,
    eventId: row.event_id,
    tickets: row.tickets,
    totalPriceCents: row.total_price_cents,
    status: row.status,
    bookedAt: row.booked_at,
    cancelledAt: row.cancelled_at,
    eventCode: row.event_code,
    eventName: row.event_name,
    eventCategory: row.event_category,
    eventVenue: row.event_venue,
    eventLocation: row.event_location,
    eventDateTime: row.event_date_time,
    eventEndsAt: row.event_ends_at,
    eventImageUrl: row.event_image_url,
    cancellable: row.status === 'confirmed' && startsMs > now,
  };
}

function seedEventsIfEmpty() {
  const countRow = db.prepare('SELECT COUNT(*) as cnt FROM events').get() as { cnt: number };
  if (countRow.cnt > 0) return;

  const now = Date.now();
  const dayMs = 1000 * 60 * 60 * 24;
  const hourMs = 1000 * 60 * 60;

  const seeded = [
    {
      eventCode: 'CON-101',
      name: 'Nocturne Quartet: Autumn Acoustics',
      category: 'Concert',
      venue: 'Meridian Concert Hall',
      location: 'San Francisco, CA',
      dateTime: new Date(now + 4 * dayMs + 2 * hourMs).toISOString(),
      endsAt: new Date(now + 4 * dayMs + 4.5 * hourMs).toISOString(),
      priceCents: 6800,
      totalSeats: 120,
      seatsAvailable: 34,
      description:
        'An intimate acoustic evening featuring contemporary chamber jazz arrangements for upright bass, tenor saxophone, and grand piano.',
      imageUrl: '/src/assets/images/event_chamber_music_1797103669659.jpg',
    },
    {
      eventCode: 'CNF-204',
      name: 'Architectural Frontiers Symposium',
      category: 'Conference',
      venue: 'Civic Slate Auditorium',
      location: 'Seattle, WA',
      dateTime: new Date(now + 9 * dayMs).toISOString(),
      endsAt: new Date(now + 9 * dayMs + 7 * hourMs).toISOString(),
      priceCents: 14500,
      totalSeats: 220,
      seatsAvailable: 86,
      description:
        'Full-day gathering of structural engineers, timber architects, and spatial designers exploring low-carbon civic spaces.',
      imageUrl: '/src/assets/images/event_design_summit_1797103669730.jpg',
    },
    {
      eventCode: 'EXH-302',
      name: 'Light & Concrete: Evening Vernissage',
      category: 'Exhibition',
      venue: 'Kunsthalle Annex',
      location: 'Portland, OR',
      dateTime: new Date(now + 2 * dayMs + 3 * hourMs).toISOString(),
      endsAt: new Date(now + 2 * dayMs + 6 * hourMs).toISOString(),
      priceCents: 3500,
      totalSeats: 90,
      seatsAvailable: 12,
      description:
        'After-hours gallery preview of site-specific neon and brass sculptures installed inside the brutalist south atrium.',
      imageUrl: '/src/assets/images/event_gallery_night_1797103670434.jpg',
    },
    {
      eventCode: 'THE-408',
      name: 'The Midnight Sun — 35mm Director Cut',
      category: 'Theatre',
      venue: 'Astor Screening Room',
      location: 'San Francisco, CA',
      dateTime: new Date(now + 6 * dayMs + 4 * hourMs).toISOString(),
      endsAt: new Date(now + 6 * dayMs + 6.5 * hourMs).toISOString(),
      priceCents: 2400,
      totalSeats: 48,
      seatsAvailable: 0,
      description:
        'Special archival 35mm theatrical premiere followed by an in-person Q&A with director Leo Dubois.',
      imageUrl: '/src/assets/images/event_film_premiere_1797103670404.jpg',
    },
    {
      eventCode: 'CUL-512',
      name: 'Nordic Harvest: Communal Tasting Table',
      category: 'Exhibition',
      venue: 'Studio 4B Kitchen',
      location: 'Oakland, CA',
      dateTime: new Date(now + 13 * dayMs + 1 * hourMs).toISOString(),
      endsAt: new Date(now + 13 * dayMs + 4 * hourMs).toISOString(),
      priceCents: 11000,
      totalSeats: 16,
      seatsAvailable: 6,
      description:
        'Five-course seasonal fermentation and wood-fired tasting showcase served at a single hand-planed oak communal table.',
      imageUrl: '/src/assets/images/event_culinary_table_1797103670303.jpg',
    },
    {
      eventCode: 'CON-601',
      name: 'Timber & Brass: Season Opening Gala',
      category: 'Concert',
      venue: 'Grand Timber Hall',
      location: 'Chicago, IL',
      dateTime: new Date(now + 18 * dayMs + 2 * hourMs).toISOString(),
      endsAt: new Date(now + 18 * dayMs + 5 * hourMs).toISOString(),
      priceCents: 9500,
      totalSeats: 180,
      seatsAvailable: 64,
      description:
        'Opening orchestral showcase celebrating our newly commissioned fluted oak concert hall with premiere works for brass and strings.',
      imageUrl: '/src/assets/images/hero_auditorium_hall_1797103669617.jpg',
    },
    {
      eventCode: 'SPT-099',
      name: 'Civic Track & Field Invitational',
      category: 'Sports',
      venue: 'Harbor Athletic Bowl',
      location: 'Seattle, WA',
      dateTime: new Date(now - 2 * dayMs).toISOString(),
      endsAt: new Date(now - 2 * dayMs + 3 * hourMs).toISOString(),
      priceCents: 2800,
      totalSeats: 80,
      seatsAvailable: 19,
      description:
        'Evening twilight track meet featuring middle-distance relays and regional club championships.',
      imageUrl: 'poster:stagecraft',
    },
  ];

  const insertStmt = db.prepare(`
    INSERT INTO events (
      event_code, name, category, venue, location, date_time, ends_at,
      price_cents, total_seats, seats_available, description, image_url, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const createdAt = new Date().toISOString();
  for (const ev of seeded) {
    insertStmt.run(
      ev.eventCode,
      ev.name,
      ev.category,
      ev.venue,
      ev.location,
      ev.dateTime,
      ev.endsAt,
      ev.priceCents,
      ev.totalSeats,
      ev.seatsAvailable,
      ev.description,
      ev.imageUrl,
      createdAt
    );
  }
}

seedEventsIfEmpty();

function isGoogleOAuthConfigured(): boolean {
  return Boolean(
    (process.env['GOOGLE_CLIENT_ID'] || '').trim() &&
      (process.env['GOOGLE_CLIENT_SECRET'] || '').trim()
  );
}

function getAdminStatus() {
  const envPasscode = (process.env.ADMIN_PASSCODE || '').trim();
  const row = db
    .prepare("SELECT COUNT(*) as cnt FROM users WHERE role = 'admin'")
    .get() as { cnt: number };
  return {
    adminConfiguredByEnv: envPasscode.length > 0,
    hasClaimedAdmin: row.cnt > 0,
    googleOAuthConfigured: isGoogleOAuthConfigured(),
  };
}

function requireAuth(req: AuthedRequest, res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization || '';
  if (!authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  const token = authHeader.slice(7).trim();
  const decoded = verifyToken(token);
  if (!decoded) {
    res.status(401).json({ error: 'Your session is invalid or has expired. Please sign in again.' });
    return;
  }
  if (decoded.id === 0 && decoded.role === 'admin') {
    if (!(process.env.ADMIN_PASSCODE || '').trim()) {
      res.status(401).json({ error: 'Admin session is no longer active.' });
      return;
    }
    req.user = decoded;
    next();
    return;
  }
  const userRow = db
    .prepare('SELECT id, name, email, role FROM users WHERE id = ?')
    .get(decoded.id) as { id: number; name: string; email: string; role: UserRole } | undefined;
  if (!userRow) {
    res.status(401).json({ error: 'Account not found. Please sign in again.' });
    return;
  }
  req.user = userRow;
  next();
}

function requireAdmin(req: AuthedRequest, res: Response, next: NextFunction) {
  if (!req.user || req.user.role !== 'admin') {
    res.status(403).json({ error: 'Administrator access is required for this action.' });
    return;
  }
  next();
}

function validateEventInput(body: Record<string, unknown>) {
  const rawCode = typeof body.eventCode === 'string' ? body.eventCode.trim().toUpperCase() : '';
  const name = typeof body.name === 'string' ? body.name.trim() : '';
  const category = typeof body.category === 'string' ? body.category.trim() : '';
  const venue = typeof body.venue === 'string' ? body.venue.trim() : '';
  const location = typeof body.location === 'string' ? body.location.trim() : '';
  const dateTime = typeof body.dateTime === 'string' ? body.dateTime.trim() : '';
  const endsAt = typeof body.endsAt === 'string' ? body.endsAt.trim() : '';
  const description = typeof body.description === 'string' ? body.description.trim() : '';
  const imageUrl = typeof body.imageUrl === 'string' ? body.imageUrl.trim() : '';
  const priceCents = Number(body.priceCents);
  const totalSeats = Number(body.totalSeats);

  if (!rawCode || !/^[A-Z0-9-]{2,24}$/.test(rawCode)) {
    return {
      error: 'Event code must be 2–24 characters using letters, numbers, or hyphens (e.g. CON-101).',
    };
  }
  if (!name || name.length < 3 || name.length > 140) {
    return { error: 'Event name must be between 3 and 140 characters.' };
  }
  if (!category || category.length > 40) {
    return { error: 'Please select a valid event category.' };
  }
  if (!venue || venue.length > 100) {
    return { error: 'Venue name is required.' };
  }
  if (!location || location.length > 100) {
    return { error: 'Location is required.' };
  }
  const startMs = Date.parse(dateTime);
  const endMs = Date.parse(endsAt || new Date(startMs + 1000 * 60 * 60 * 2).toISOString());
  if (Number.isNaN(startMs) || Number.isNaN(endMs)) {
    return { error: 'Valid start and end date-times are required.' };
  }
  if (endMs <= startMs) {
    return { error: 'End time must be after the start time.' };
  }
  if (!Number.isInteger(priceCents) || priceCents < 0 || priceCents > 10000000) {
    return { error: 'Ticket price must be a non-negative integer in cents.' };
  }
  if (!Number.isInteger(totalSeats) || totalSeats < 1 || totalSeats > 100000) {
    return { error: 'Total seats must be an integer between 1 and 100,000.' };
  }
  if (!description || description.length < 10 || description.length > 1000) {
    return { error: 'Description must be between 10 and 1,000 characters.' };
  }
  if (!isSafeImageUrl(imageUrl)) {
    return { error: 'Please provide a valid http(s) URL or choose a venue photography preset.' };
  }

  return {
    data: {
      eventCode: rawCode,
      name,
      category,
      venue,
      location,
      dateTime: new Date(startMs).toISOString(),
      endsAt: new Date(endMs).toISOString(),
      priceCents,
      totalSeats,
      description,
      imageUrl,
    },
  };
}

function searchAndFilterEvents(query: Record<string, unknown>, defaultTiming: 'upcoming' | 'all' = 'all') {
  const q = typeof query.q === 'string' ? query.q.trim().toLowerCase() : '';
  const nameFilter = typeof query.name === 'string' ? query.name.trim().toLowerCase() : '';
  const venueFilter = typeof query.venue === 'string' ? query.venue.trim().toLowerCase() : '';
  const category = typeof query.category === 'string' ? query.category.trim() : '';
  const timing = typeof query.timing === 'string' ? query.timing.trim() : defaultTiming;
  const availableOnly = query.availableOnly === 'true';
  const sort = typeof query.sort === 'string' ? query.sort : 'soonest';

  const startDateRaw = typeof query.startDate === 'string' ? query.startDate.trim() : '';
  const endDateRaw = typeof query.endDate === 'string' ? query.endDate.trim() : '';
  const minPriceRaw = typeof query.minPrice === 'string' ? query.minPrice.trim() : '';
  const maxPriceRaw = typeof query.maxPrice === 'string' ? query.maxPrice.trim() : '';

  const startDateMs = startDateRaw ? Date.parse(startDateRaw) : NaN;
  const endDateMs = endDateRaw ? Date.parse(`${endDateRaw}T23:59:59.999Z`) : NaN;
  const minPriceCents = minPriceRaw !== '' && !Number.isNaN(Number(minPriceRaw)) ? Math.round(Number(minPriceRaw) * 100) : null;
  const maxPriceCents = maxPriceRaw !== '' && !Number.isNaN(Number(maxPriceRaw)) ? Math.round(Number(maxPriceRaw) * 100) : null;

  const rows = db.prepare('SELECT * FROM events').all() as unknown as EventRow[];
  const nowIso = new Date().toISOString();

  const filtered = rows.filter((ev) => {
    if (category && category !== 'All' && ev.category.toLowerCase() !== category.toLowerCase()) {
      return false;
    }
    if (timing === 'upcoming' && ev.date_time <= nowIso) return false;
    if (timing === 'past' && ev.date_time > nowIso) return false;
    if (availableOnly && (ev.seats_available <= 0 || ev.date_time <= nowIso)) return false;

    if (nameFilter && !ev.name.toLowerCase().includes(nameFilter)) return false;
    if (venueFilter && !`${ev.venue} ${ev.location}`.toLowerCase().includes(venueFilter)) return false;

    if (!Number.isNaN(startDateMs) && Date.parse(ev.date_time) < startDateMs) return false;
    if (!Number.isNaN(endDateMs) && Date.parse(ev.date_time) > endDateMs) return false;

    if (minPriceCents !== null && ev.price_cents < minPriceCents) return false;
    if (maxPriceCents !== null && ev.price_cents > maxPriceCents) return false;

    if (q) {
      const haystack = `${ev.event_code} ${ev.name} ${ev.category} ${ev.venue} ${ev.location} ${ev.description}`.toLowerCase();
      if (!haystack.includes(q)) return false;
    }
    return true;
  });

  filtered.sort((a, b) => {
    if (sort === 'price_asc') return a.price_cents - b.price_cents;
    if (sort === 'price_desc') return b.price_cents - a.price_cents;
    if (sort === 'seats_desc') return b.seats_available - a.seats_available;
    return a.date_time.localeCompare(b.date_time);
  });

  return filtered.map(formatEvent);
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '1mb' }));
  app.use(cookieParser());

  const BASE_COOKIE_OPTIONS = {
    httpOnly: true,
    secure: true,
    sameSite: 'none' as const,
    path: '/',
  };

  const STATE_COOKIE_BASE = {
    httpOnly: true,
    secure: true,
    sameSite: 'none' as const,
    path: '/auth/callback',
  };

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.get('/api/auth/admin-status', (_req, res) => {
    res.json(getAdminStatus());
  });

  app.get('/api/auth/google/url', (req, res) => {
    const clientId = (process.env['GOOGLE_CLIENT_ID'] || '').trim();
    const clientSecret = (process.env['GOOGLE_CLIENT_SECRET'] || '').trim();
    if (!clientId || !clientSecret) {
      res.status(400).json({
        error:
          'Google OAuth is not configured yet. Add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in Settings > Secrets.',
      });
      return;
    }

    const role: UserRole = req.query.role === 'admin' ? 'admin' : 'user';
    const { state, nonce, codeChallenge } = createOAuthState(role);
    res.cookie(STATE_COOKIE_NAME, nonce, {
      ...STATE_COOKIE_BASE,
      maxAge: 10 * 60 * 1000,
    });

    const params = new URLSearchParams({
      client_id: clientId,
      redirect_uri: getRedirectUri('/auth/callback'),
      response_type: 'code',
      scope: 'openid email profile',
      access_type: 'offline',
      prompt: 'select_account',
      code_challenge: codeChallenge,
      code_challenge_method: 'S256',
      state,
    });

    res.json({ url: `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}` });
  });

  app.get(['/auth/callback', '/auth/callback/'], async (req, res) => {
    const error = typeof req.query['error'] === 'string' ? req.query['error'] : undefined;
    const code = typeof req.query['code'] === 'string' ? req.query['code'] : undefined;
    const state = typeof req.query['state'] === 'string' ? req.query['state'] : undefined;
    const stateNonce = req.cookies?.[STATE_COOKIE_NAME] as string | undefined;

    res.clearCookie(STATE_COOKIE_NAME, STATE_COOKIE_BASE);

    const verifiedState = !error && code ? consumeOAuthState(state, stateNonce) : null;
    if (!verifiedState || !code) {
      res
        .status(400)
        .type('html')
        .send(renderOAuthCallbackHtml(false, error || 'Invalid or expired Google sign-in state.'));
      return;
    }

    try {
      const clientId = (process.env['GOOGLE_CLIENT_ID'] || '').trim();
      const clientSecret = (process.env['GOOGLE_CLIENT_SECRET'] || '').trim();
      const tokenResp = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: new URLSearchParams({
          grant_type: 'authorization_code',
          client_id: clientId,
          client_secret: clientSecret,
          code,
          code_verifier: verifiedState.codeVerifier,
          redirect_uri: getRedirectUri('/auth/callback'),
        }),
      });

      const tokenData = (await tokenResp.json()) as {
        access_token?: string;
        error?: string;
        error_description?: string;
      };
      if (!tokenResp.ok || !tokenData.access_token) {
        throw new Error(tokenData.error_description || tokenData.error || 'Token exchange failed');
      }

      const profileResp = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
        headers: { Authorization: `Bearer ${tokenData.access_token}` },
      });
      if (!profileResp.ok) {
        throw new Error('Failed to verify Google user profile.');
      }
      const profile = (await profileResp.json()) as {
        email?: string;
        email_verified?: boolean;
        name?: string;
      };
      const email = (profile.email || '').trim().toLowerCase();
      if (!email || !profile.email_verified) {
        throw new Error('A verified Google email address is required.');
      }
      const displayName = (profile.name || email.split('@')[0] || 'Google User').slice(0, 80);

      let authenticatedUser: AuthenticatedUser;

      if (verifiedState.role === 'admin') {
        const envPasscode = (process.env['ADMIN_PASSCODE'] || '').trim();
        if (envPasscode.length > 0) {
          throw new Error('Admin access is locked to the configured server passcode.');
        }

        db.exec('BEGIN IMMEDIATE');
        try {
          const existingAdmin = db
            .prepare("SELECT id, name, email, role FROM users WHERE role = 'admin' LIMIT 1")
            .get() as AuthenticatedUser | undefined;

          if (existingAdmin) {
            if (existingAdmin.email !== email) {
              db.exec('ROLLBACK');
              res
                .status(403)
                .type('html')
                .send(
                  renderOAuthCallbackHtml(
                    false,
                    'This Google account is not authorized for administrator access.'
                  )
                );
              return;
            }
            db.exec('COMMIT');
            authenticatedUser = existingAdmin;
          } else {
            const existingUserWithEmail = db
              .prepare('SELECT id, role FROM users WHERE email = ?')
              .get(email) as { id: number; role: UserRole } | undefined;
            if (existingUserWithEmail) {
              db.prepare("UPDATE users SET role = 'admin', name = ?, provider = 'google' WHERE id = ?").run(
                displayName,
                existingUserWithEmail.id
              );
              db.exec('COMMIT');
              authenticatedUser = {
                id: existingUserWithEmail.id,
                name: displayName,
                email,
                role: 'admin',
              };
            } else {
              const createdAt = new Date().toISOString();
              const insertRes = db
                .prepare(
                  "INSERT INTO users (name, email, password_hash, role, provider, created_at) VALUES (?, ?, '', 'admin', 'google', ?)"
                )
                .run(displayName, email, createdAt);
              db.exec('COMMIT');
              authenticatedUser = {
                id: Number(insertRes.lastInsertRowid),
                name: displayName,
                email,
                role: 'admin',
              };
            }
          }
        } catch (err) {
          try {
            db.exec('ROLLBACK');
          } catch {
            // ignore
          }
          throw err;
        }
      } else {
        const existing = db
          .prepare('SELECT id, name, email, role FROM users WHERE email = ?')
          .get(email) as AuthenticatedUser | undefined;

        if (existing) {
          authenticatedUser = existing;
        } else {
          const createdAt = new Date().toISOString();
          const insertRes = db
            .prepare(
              "INSERT INTO users (name, email, password_hash, role, provider, created_at) VALUES (?, ?, '', 'user', 'google', ?)"
            )
            .run(displayName, email, createdAt);
          authenticatedUser = {
            id: Number(insertRes.lastInsertRowid),
            name: displayName,
            email,
            role: 'user',
          };
        }
      }

      const appToken = signToken(authenticatedUser);
      const sessionId = crypto.randomBytes(32).toString('hex');
      saveOAuthSession(sessionId, appToken, authenticatedUser);

      res.cookie(SESSION_COOKIE_NAME, sessionId, {
        ...BASE_COOKIE_OPTIONS,
        maxAge: 7 * 24 * 60 * 60 * 1000,
      });
      res.type('html').send(renderOAuthCallbackHtml(true));
    } catch (err) {
      console.error('Google OAuth callback error:', err);
      res
        .status(400)
        .type('html')
        .send(
          renderOAuthCallbackHtml(
            false,
            err instanceof Error ? err.message : 'Google sign-in failed.'
          )
        );
    }
  });

  app.get('/api/auth/session', (req, res) => {
    const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
    const session = getOAuthSession(sid);
    if (!session) {
      res.json({ authenticated: false });
      return;
    }
    res.json({ authenticated: true, token: session.token, user: session.user });
  });

  app.post('/api/auth/logout', (req, res) => {
    const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
    if (sid && !isAllowedRequestOrigin(req.headers.origin)) {
      res.status(403).json({ error: 'Forbidden origin' });
      return;
    }
    deleteOAuthSession(sid);
    res.clearCookie(SESSION_COOKIE_NAME, BASE_COOKIE_OPTIONS);
    res.json({ ok: true });
  });

  app.post('/api/auth/register', (req, res) => {
    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    if (name.length < 2 || name.length > 80) {
      res.status(400).json({ error: 'Name must be between 2 and 80 characters.' });
      return;
    }
    if (!isValidEmail(email)) {
      res.status(400).json({ error: 'Please enter a valid email address.' });
      return;
    }
    if (password.length < 8 || password.length > 128) {
      res.status(400).json({ error: 'Password must be at least 8 characters long.' });
      return;
    }

    const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
    if (existing) {
      res.status(409).json({ error: 'An account with this email already exists.' });
      return;
    }

    const passwordHash = hashPassword(password);
    const createdAt = new Date().toISOString();
    const result = db
      .prepare('INSERT INTO users (name, email, password_hash, role, created_at) VALUES (?, ?, ?, ?, ?)')
      .run(name, email, passwordHash, 'user', createdAt);

    const user: AuthenticatedUser = {
      id: Number(result.lastInsertRowid),
      name,
      email,
      role: 'user',
    };

    const token = signToken(user);
    res.status(201).json({ token, user });
  });

  app.post('/api/auth/login', (req, res) => {
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    if (!isValidEmail(email) || !password) {
      res.status(400).json({ error: 'Email and password are required.' });
      return;
    }

    const userRow = db
      .prepare('SELECT id, name, email, password_hash, role FROM users WHERE email = ?')
      .get(email) as UserRow | undefined;

    if (!userRow || !userRow.password_hash || !verifyPassword(password, userRow.password_hash)) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }

    const user: AuthenticatedUser = {
      id: userRow.id,
      name: userRow.name,
      email: userRow.email,
      role: userRow.role,
    };
    const token = signToken(user);
    res.json({ token, user });
  });

  app.post('/api/auth/claim-admin', (req, res) => {
    const envPasscode = (process.env.ADMIN_PASSCODE || '').trim();
    if (envPasscode.length > 0) {
      res.status(403).json({ error: 'Admin access is managed via server configuration.' });
      return;
    }

    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    if (name.length < 2 || name.length > 80) {
      res.status(400).json({ error: 'Admin name must be between 2 and 80 characters.' });
      return;
    }
    if (!isValidEmail(email)) {
      res.status(400).json({ error: 'Please enter a valid admin email address.' });
      return;
    }
    if (password.length < 8 || password.length > 128) {
      res.status(400).json({ error: 'Admin password must be at least 8 characters long.' });
      return;
    }

    try {
      db.exec('BEGIN IMMEDIATE');
      const existingAdmin = db
        .prepare("SELECT id FROM users WHERE role = 'admin' LIMIT 1")
        .get() as { id: number } | undefined;

      if (existingAdmin) {
        db.exec('ROLLBACK');
        res.status(409).json({ error: 'An administrator account has already been claimed.' });
        return;
      }

      const existingEmail = db
        .prepare('SELECT id FROM users WHERE email = ?')
        .get(email) as { id: number } | undefined;
      if (existingEmail) {
        db.exec('ROLLBACK');
        res.status(409).json({ error: 'This email is already registered as a standard user. Use a dedicated admin email.' });
        return;
      }

      const passwordHash = hashPassword(password);
      const createdAt = new Date().toISOString();
      const result = db
        .prepare('INSERT INTO users (name, email, password_hash, role, created_at) VALUES (?, ?, ?, ?, ?)')
        .run(name, email, passwordHash, 'admin', createdAt);

      db.exec('COMMIT');

      const user: AuthenticatedUser = {
        id: Number(result.lastInsertRowid),
        name,
        email,
        role: 'admin',
      };
      const token = signToken(user);
      res.status(201).json({ token, user });
    } catch (err) {
      try {
        db.exec('ROLLBACK');
      } catch {
        // ignore rollback error
      }
      throw err;
    }
  });

  app.post('/api/auth/admin-login', (req, res) => {
    const envPasscode = (process.env.ADMIN_PASSCODE || '').trim();
    if (envPasscode.length > 0) {
      const passcode = typeof req.body?.passcode === 'string' ? req.body.passcode : '';
      if (!passcode || !safeCompareStrings(passcode, envPasscode)) {
        res.status(401).json({ error: 'Invalid administrator passcode.' });
        return;
      }
      const user: AuthenticatedUser = {
        id: 0,
        name: 'Box Office Admin',
        email: 'admin@marquee.local',
        role: 'admin',
      };
      const token = signToken(user);
      res.json({ token, user });
      return;
    }

    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    if (!isValidEmail(email) || !password) {
      res.status(400).json({ error: 'Admin email and password are required.' });
      return;
    }

    const userRow = db
      .prepare('SELECT id, name, email, password_hash, role FROM users WHERE email = ?')
      .get(email) as UserRow | undefined;

    if (!userRow || userRow.role !== 'admin' || !verifyPassword(password, userRow.password_hash)) {
      res.status(401).json({ error: 'Invalid administrator credentials.' });
      return;
    }

    const user: AuthenticatedUser = {
      id: userRow.id,
      name: userRow.name,
      email: userRow.email,
      role: 'admin',
    };
    const token = signToken(user);
    res.json({ token, user });
  });

  app.get('/api/auth/me', requireAuth, (req: AuthedRequest, res) => {
    res.json({ user: req.user });
  });

  // TDD Kata: GET /api/events & GET /api/events/search
  app.get('/api/events', (req, res) => {
    const events = searchAndFilterEvents(req.query as Record<string, unknown>, 'all');
    res.json({ events });
  });

  app.get('/api/events/search', (req, res) => {
    const events = searchAndFilterEvents(req.query as Record<string, unknown>, 'all');
    res.json({ events });
  });

  app.get('/api/events/:id', (req, res) => {
    const eventId = Number(req.params.id);
    if (!Number.isInteger(eventId) || eventId <= 0) {
      res.status(400).json({ error: 'Invalid event ID.' });
      return;
    }
    const row = db.prepare('SELECT * FROM events WHERE id = ?').get(eventId) as EventRow | undefined;
    if (!row) {
      res.status(404).json({ error: 'Event not found.' });
      return;
    }
    res.json({ event: formatEvent(row) });
  });

  app.post('/api/events', requireAuth, requireAdmin, (req: AuthedRequest, res) => {
    const parsed = validateEventInput((req.body || {}) as Record<string, unknown>);
    if ('error' in parsed) {
      res.status(400).json({ error: parsed.error });
      return;
    }
    const { data } = parsed;

    const existingCode = db
      .prepare('SELECT id FROM events WHERE UPPER(event_code) = ?')
      .get(data.eventCode) as { id: number } | undefined;
    if (existingCode) {
      res.status(409).json({ error: `Event code "${data.eventCode}" is already in use.` });
      return;
    }

    const createdAt = new Date().toISOString();
    const result = db
      .prepare(`
        INSERT INTO events (
          event_code, name, category, venue, location, date_time, ends_at,
          price_cents, total_seats, seats_available, description, image_url, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(
        data.eventCode,
        data.name,
        data.category,
        data.venue,
        data.location,
        data.dateTime,
        data.endsAt,
        data.priceCents,
        data.totalSeats,
        data.totalSeats,
        data.description,
        data.imageUrl,
        createdAt
      );

    const createdRow = db
      .prepare('SELECT * FROM events WHERE id = ?')
      .get(Number(result.lastInsertRowid)) as unknown as EventRow;
    res.status(201).json({ event: formatEvent(createdRow) });
  });

  app.put('/api/events/:id', requireAuth, requireAdmin, (req: AuthedRequest, res) => {
    const eventId = Number(req.params.id);
    if (!Number.isInteger(eventId) || eventId <= 0) {
      res.status(400).json({ error: 'Invalid event ID.' });
      return;
    }

    const parsed = validateEventInput((req.body || {}) as Record<string, unknown>);
    if ('error' in parsed) {
      res.status(400).json({ error: parsed.error });
      return;
    }
    const { data } = parsed;

    try {
      db.exec('BEGIN IMMEDIATE');
      const existing = db.prepare('SELECT * FROM events WHERE id = ?').get(eventId) as EventRow | undefined;
      if (!existing) {
        db.exec('ROLLBACK');
        res.status(404).json({ error: 'Event not found.' });
        return;
      }

      const duplicateCode = db
        .prepare('SELECT id FROM events WHERE UPPER(event_code) = ? AND id != ?')
        .get(data.eventCode, eventId) as { id: number } | undefined;
      if (duplicateCode) {
        db.exec('ROLLBACK');
        res.status(409).json({ error: `Event code "${data.eventCode}" is already assigned to another event.` });
        return;
      }

      const bookedSeats = existing.total_seats - existing.seats_available;
      if (data.totalSeats < bookedSeats) {
        db.exec('ROLLBACK');
        res.status(400).json({
          error: `Total seats cannot be less than the ${bookedSeats} seats already booked.`,
        });
        return;
      }

      const nextAvailable = data.totalSeats - bookedSeats;
      db.prepare(`
        UPDATE events
        SET event_code = ?, name = ?, category = ?, venue = ?, location = ?, date_time = ?, ends_at = ?,
            price_cents = ?, total_seats = ?, seats_available = ?, description = ?, image_url = ?
        WHERE id = ?
      `).run(
        data.eventCode,
        data.name,
        data.category,
        data.venue,
        data.location,
        data.dateTime,
        data.endsAt,
        data.priceCents,
        data.totalSeats,
        nextAvailable,
        data.description,
        data.imageUrl,
        eventId
      );

      db.exec('COMMIT');
      const updated = db.prepare('SELECT * FROM events WHERE id = ?').get(eventId) as unknown as EventRow;
      res.json({ event: formatEvent(updated) });
    } catch (err) {
      try {
        db.exec('ROLLBACK');
      } catch {
        // ignore
      }
      throw err;
    }
  });

  app.delete('/api/events/:id', requireAuth, requireAdmin, (req: AuthedRequest, res) => {
    const eventId = Number(req.params.id);
    if (!Number.isInteger(eventId) || eventId <= 0) {
      res.status(400).json({ error: 'Invalid event ID.' });
      return;
    }

    const result = db.prepare('DELETE FROM events WHERE id = ?').run(eventId);
    if (result.changes === 0) {
      res.status(404).json({ error: 'Event not found.' });
      return;
    }
    res.json({ deletedId: eventId });
  });

  // TDD Kata: POST /api/events/:id/add-seats { "seats": 50 }
  app.post('/api/events/:id/add-seats', requireAuth, requireAdmin, (req: AuthedRequest, res) => {
    const eventId = Number(req.params.id);
    const seatsToAdd = Number(req.body?.seats ?? req.body?.seatsToAdd);

    if (!Number.isInteger(eventId) || eventId <= 0) {
      res.status(400).json({ error: 'Invalid event ID.' });
      return;
    }
    if (!Number.isInteger(seatsToAdd) || seatsToAdd < 1 || seatsToAdd > 10000) {
      res.status(400).json({ error: 'Seats to add must be a positive whole number between 1 and 10,000.' });
      return;
    }

    try {
      db.exec('BEGIN IMMEDIATE');
      const existing = db.prepare('SELECT * FROM events WHERE id = ?').get(eventId) as EventRow | undefined;
      if (!existing) {
        db.exec('ROLLBACK');
        res.status(404).json({ error: 'Event not found.' });
        return;
      }

      db.prepare(`
        UPDATE events
        SET total_seats = total_seats + ?, seats_available = seats_available + ?
        WHERE id = ?
      `).run(seatsToAdd, seatsToAdd, eventId);

      db.exec('COMMIT');
      const updated = db.prepare('SELECT * FROM events WHERE id = ?').get(eventId) as unknown as EventRow;
      res.json({ event: formatEvent(updated) });
    } catch (err) {
      try {
        db.exec('ROLLBACK');
      } catch {
        // ignore
      }
      throw err;
    }
  });

  // TDD Kata: POST /api/events/:id/book { "tickets": 2 }
  app.post('/api/events/:id/book', requireAuth, (req: AuthedRequest, res) => {
    const user = req.user!;
    if (user.id === 0) {
      res.status(400).json({
        error: 'Please register or sign in with an attendee account to place ticket bookings.',
      });
      return;
    }

    const eventId = Number(req.params.id);
    const rawTickets = req.body?.tickets ?? req.body?.quantity;
    const tickets = Number(rawTickets);

    if (!Number.isInteger(eventId) || eventId <= 0) {
      res.status(400).json({ error: 'Valid event ID is required.' });
      return;
    }
    if (!Number.isInteger(tickets) || tickets < 1 || tickets > 20) {
      res.status(400).json({ error: 'Ticket count must be a whole number between 1 and 20.' });
      return;
    }

    try {
      db.exec('BEGIN IMMEDIATE');
      const eventRow = db.prepare('SELECT * FROM events WHERE id = ?').get(eventId) as EventRow | undefined;
      if (!eventRow) {
        db.exec('ROLLBACK');
        res.status(404).json({ error: 'Event not found.' });
        return;
      }

      if (new Date(eventRow.date_time).getTime() <= Date.now()) {
        db.exec('ROLLBACK');
        res.status(400).json({ error: 'Past or already-started events cannot be booked.' });
        return;
      }

      if (eventRow.seats_available < tickets) {
        db.exec('ROLLBACK');
        res.status(409).json({
          error:
            eventRow.seats_available === 0
              ? 'This event is sold out.'
              : `Only ${eventRow.seats_available} seat(s) remaining for this event.`,
        });
        return;
      }

      db.prepare('UPDATE events SET seats_available = seats_available - ? WHERE id = ?').run(
        tickets,
        eventId
      );

      const bookingCode = `MRQ-${crypto.randomInt(1000, 9999)}${crypto.randomBytes(1).toString('hex').toUpperCase()}`;
      const totalPriceCents = eventRow.price_cents * tickets;
      const bookedAt = new Date().toISOString();

      const insertResult = db
        .prepare(`
          INSERT INTO bookings (booking_code, user_id, event_id, tickets, total_price_cents, status, booked_at)
          VALUES (?, ?, ?, ?, ?, 'confirmed', ?)
        `)
        .run(bookingCode, user.id, eventId, tickets, totalPriceCents, bookedAt);

      db.exec('COMMIT');

      const bookingJoinRow = db
        .prepare(`
          SELECT b.*,
                 e.event_code AS event_code,
                 e.name AS event_name,
                 e.category AS event_category,
                 e.venue AS event_venue,
                 e.location AS event_location,
                 e.date_time AS event_date_time,
                 e.ends_at AS event_ends_at,
                 e.image_url AS event_image_url
          FROM bookings b
          JOIN events e ON e.id = b.event_id
          WHERE b.id = ?
        `)
        .get(Number(insertResult.lastInsertRowid)) as unknown as BookingJoinRow;

      const updatedEvent = db.prepare('SELECT * FROM events WHERE id = ?').get(eventId) as unknown as EventRow;

      res.status(201).json({
        booking: formatBooking(bookingJoinRow),
        event: formatEvent(updatedEvent),
      });
    } catch (err) {
      try {
        db.exec('ROLLBACK');
      } catch {
        // ignore
      }
      throw err;
    }
  });

  app.get('/api/bookings/me', requireAuth, (req: AuthedRequest, res) => {
    const userId = req.user!.id;
    const rows = db
      .prepare(`
        SELECT b.*,
               e.event_code AS event_code,
               e.name AS event_name,
               e.category AS event_category,
               e.venue AS event_venue,
               e.location AS event_location,
               e.date_time AS event_date_time,
               e.ends_at AS event_ends_at,
               e.image_url AS event_image_url
        FROM bookings b
        JOIN events e ON e.id = b.event_id
        WHERE b.user_id = ?
        ORDER BY b.booked_at DESC
      `)
      .all(userId) as unknown as BookingJoinRow[];

    res.json({ bookings: rows.map(formatBooking) });
  });

  app.post('/api/bookings/:id/cancel', requireAuth, (req: AuthedRequest, res) => {
    const bookingId = Number(req.params.id);
    const user = req.user!;

    if (!Number.isInteger(bookingId) || bookingId <= 0) {
      res.status(400).json({ error: 'Invalid booking ID.' });
      return;
    }

    try {
      db.exec('BEGIN IMMEDIATE');
      const bookingRow = db
        .prepare(`
          SELECT b.*,
                 e.event_code AS event_code,
                 e.name AS event_name,
                 e.category AS event_category,
                 e.venue AS event_venue,
                 e.location AS event_location,
                 e.date_time AS event_date_time,
                 e.ends_at AS event_ends_at,
                 e.image_url AS event_image_url
          FROM bookings b
          JOIN events e ON e.id = b.event_id
          WHERE b.id = ?
        `)
        .get(bookingId) as BookingJoinRow | undefined;

      if (!bookingRow) {
        db.exec('ROLLBACK');
        res.status(404).json({ error: 'Booking not found.' });
        return;
      }

      if (bookingRow.user_id !== user.id) {
        db.exec('ROLLBACK');
        res.status(403).json({ error: 'Only the user who made this booking can cancel it.' });
        return;
      }

      if (bookingRow.status === 'cancelled') {
        db.exec('ROLLBACK');
        res.status(409).json({ error: 'This booking has already been cancelled.' });
        return;
      }

      if (new Date(bookingRow.event_date_time).getTime() <= Date.now()) {
        db.exec('ROLLBACK');
        res.status(400).json({ error: 'Bookings cannot be cancelled after the event has started.' });
        return;
      }

      const cancelledAt = new Date().toISOString();
      db.prepare("UPDATE bookings SET status = 'cancelled', cancelled_at = ? WHERE id = ?").run(
        cancelledAt,
        bookingId
      );
      db.prepare('UPDATE events SET seats_available = MIN(total_seats, seats_available + ?) WHERE id = ?').run(
        bookingRow.tickets,
        bookingRow.event_id
      );

      db.exec('COMMIT');

      const updatedBooking = db
        .prepare(`
          SELECT b.*,
                 e.event_code AS event_code,
                 e.name AS event_name,
                 e.category AS event_category,
                 e.venue AS event_venue,
                 e.location AS event_location,
                 e.date_time AS event_date_time,
                 e.ends_at AS event_ends_at,
                 e.image_url AS event_image_url
          FROM bookings b
          JOIN events e ON e.id = b.event_id
          WHERE b.id = ?
        `)
        .get(bookingId) as unknown as BookingJoinRow;

      const updatedEvent = db
        .prepare('SELECT * FROM events WHERE id = ?')
        .get(bookingRow.event_id) as unknown as EventRow;

      res.json({
        booking: formatBooking(updatedBooking),
        event: formatEvent(updatedEvent),
      });
    } catch (err) {
      try {
        db.exec('ROLLBACK');
      } catch {
        // ignore
      }
      throw err;
    }
  });

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API route not found.' });
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
    console.error('Unhandled server error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  });

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Marquee server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start Marquee server:', err);
  process.exit(1);
});
