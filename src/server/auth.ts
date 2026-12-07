import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import type { AuthUser, UserRole } from '../types/pfr.ts';
import { db } from './db.ts';

const RUNTIME_SECRET = process.env.AUTH_TOKEN_SECRET?.trim() || crypto.randomBytes(32).toString('hex');

export interface TokenPayload {
  user_id: string;
  role: UserRole;
  exp: number;
}

export interface AuthenticatedRequest extends Request {
  authUser?: AuthUser;
}

export function signToken(user: AuthUser): string {
  const payload: TokenPayload = {
    user_id: user.user_id,
    role: user.role,
    exp: Date.now() + 12 * 60 * 60 * 1000,
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', RUNTIME_SECRET).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifyToken(token: string): TokenPayload | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  const expectedSig = crypto.createHmac('sha256', RUNTIME_SECRET).update(encoded).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as TokenPayload;
    if (!parsed.user_id || !parsed.role || parsed.exp < Date.now()) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function loadUserById(userId: string): AuthUser | null {
  const row = db
    .prepare(
      'SELECT user_id, name, phone, email, role, station_id, preferred_language, account_status, mfa_enabled, is_demo FROM users WHERE user_id = ?'
    )
    .get(userId) as Record<string, unknown> | undefined;
  if (!row) return null;
  return {
    user_id: String(row.user_id),
    name: String(row.name),
    phone: String(row.phone),
    email: String(row.email),
    role: row.role as UserRole,
    station_id: row.station_id ? String(row.station_id) : null,
    preferred_language: (row.preferred_language as 'en' | 'ur') || 'en',
    account_status: (row.account_status as 'ACTIVE' | 'SUSPENDED') || 'ACTIVE',
    mfa_enabled: Boolean(row.mfa_enabled),
    is_demo: Boolean(row.is_demo),
  };
}

export function optionalAuth(req: AuthenticatedRequest, _res: Response, next: NextFunction): void {
  const header = req.headers.authorization;
  if (header && header.startsWith('Bearer ')) {
    const payload = verifyToken(header.slice(7).trim());
    if (payload) {
      const user = loadUserById(payload.user_id);
      if (user && user.account_status === 'ACTIVE') {
        req.authUser = user;
      }
    }
  }
  next();
}

export function requireAuth(roles?: UserRole[]) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    const header = req.headers.authorization;
    if (!header || !header.startsWith('Bearer ')) {
      return res.status(401).json({ error: 'Authentication required.' });
    }
    const payload = verifyToken(header.slice(7).trim());
    if (!payload) {
      return res.status(401).json({ error: 'Invalid or expired session token.' });
    }
    const user = loadUserById(payload.user_id);
    if (!user || user.account_status !== 'ACTIVE') {
      return res.status(401).json({ error: 'Account unavailable or suspended.' });
    }
    if (roles && !roles.includes(user.role)) {
      return res.status(403).json({ error: 'Insufficient role permissions for this operation.' });
    }
    req.authUser = user;
    return next();
  };
}

const rateBuckets = new Map<string, number[]>();

export function createRateLimiter(bucketName: string, maxRequests: number, windowMs: number) {
  return (req: Request, res: Response, next: NextFunction) => {
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const key = `${bucketName}:${ip}`;
    const now = Date.now();
    const history = (rateBuckets.get(key) || []).filter((ts) => now - ts < windowMs);
    if (history.length >= maxRequests) {
      return res.status(429).json({
        error: 'Rate limit exceeded. If this is an active life-threatening emergency, call 1122 or 16 immediately.',
      });
    }
    history.push(now);
    rateBuckets.set(key, history);
    return next();
  };
}

export function writeAuditLog(actorId: string, actorRole: string, action: string, relevantRecord: string, details: string): void {
  const id = `AUD-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
  db.prepare(
    'INSERT INTO audit_logs (log_id, actor_id, actor_role, action, timestamp, relevant_record, details) VALUES (?, ?, ?, ?, ?, ?, ?)'
  ).run(id, actorId, actorRole, action, new Date().toISOString(), relevantRecord, details);
}
