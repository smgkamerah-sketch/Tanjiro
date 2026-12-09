import 'dotenv/config';
import http from 'node:http';
import express, { Request, Response, NextFunction } from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer as createViteServer } from 'vite';
import { db } from './src/db/index.ts';
import { tenantMemberships, tenants } from './src/db/schema.ts';
import { AuthRequest, requireAuth } from './src/middleware/auth.ts';
import { ownerRouter } from './src/server/routes/owner.ts';
import { backofficeRouter } from './src/server/routes/backoffice.ts';
import { portalsRouter } from './src/server/routes/portals.ts';
import { getPortalFromRole, getRoleDisplayName } from './src/server/rbac.ts';
import { eq } from 'drizzle-orm';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Lightweight sliding-window rate limiter for /api routes
function createRateLimiter(options: { windowMs: number; maxRequests: number; writeMaxRequests: number }) {
  const buckets = new Map<string, { readCount: number; writeCount: number; resetAt: number }>();

  // Periodic cleanup to prevent unbounded memory growth
  const timer = setInterval(() => {
    const now = Date.now();
    for (const [key, entry] of buckets.entries()) {
      if (entry.resetAt <= now) {
        buckets.delete(key);
      }
    }
  }, options.windowMs);
  timer.unref();

  return (req: Request, res: Response, next: NextFunction) => {
    const now = Date.now();
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    let entry = buckets.get(ip);
    if (!entry || entry.resetAt <= now) {
      entry = { readCount: 0, writeCount: 0, resetAt: now + options.windowMs };
      buckets.set(ip, entry);
    }

    const isWrite = !['GET', 'HEAD', 'OPTIONS'].includes(req.method.toUpperCase());
    if (isWrite) {
      entry.writeCount += 1;
      if (entry.writeCount > options.writeMaxRequests) {
        const retrySec = Math.max(1, Math.ceil((entry.resetAt - now) / 1000));
        res.setHeader('Retry-After', String(retrySec));
        return res.status(429).json({
          error: 'Terlalu banyak permintaan perubahan data. Silakan tunggu beberapa detik sebelum mencoba lagi.',
        });
      }
    } else {
      entry.readCount += 1;
      if (entry.readCount > options.maxRequests) {
        const retrySec = Math.max(1, Math.ceil((entry.resetAt - now) / 1000));
        res.setHeader('Retry-After', String(retrySec));
        return res.status(429).json({
          error: 'Batas permintaan API tercapai. Silakan coba lagi sebentar lagi.',
        });
      }
    }

    next();
  };
}

// Security headers compatible with AI Studio iframe preview & Firebase popup auth
function securityHeadersMiddleware(req: Request, res: Response, next: NextFunction) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('X-DNS-Prefetch-Control', 'off');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
  if (req.secure || req.headers['x-forwarded-proto'] === 'https') {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
  next();
}

// Strict same-origin / allowlisted CORS policy for /api (never wildcard '*' on authenticated APIs)
function apiCorsMiddleware(req: Request, res: Response, next: NextFunction) {
  const origin = req.headers.origin;
  if (!origin) {
    return next();
  }

  const forwardedHost = (req.headers['x-forwarded-host'] as string | undefined)?.split(',')[0]?.trim();
  const host = forwardedHost || req.headers.host || '';
  const extraOrigins = (process.env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);
  if (process.env.APP_URL) {
    try {
      extraOrigins.push(new URL(process.env.APP_URL).origin);
    } catch {
      // Ignore placeholder APP_URL values
    }
  }

  let isAllowed = false;
  try {
    const parsedOrigin = new URL(origin);
    if (host && parsedOrigin.host === host) {
      isAllowed = true;
    } else if (extraOrigins.includes(parsedOrigin.origin)) {
      isAllowed = true;
    }
  } catch {
    isAllowed = false;
  }

  res.setHeader('Vary', 'Origin');
  if (isAllowed) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type, X-Membership-Id');
    res.setHeader('Access-Control-Max-Age', '600');
  }

  if (req.method === 'OPTIONS') {
    return res.status(isAllowed ? 204 : 403).end();
  }

  next();
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use(securityHeadersMiddleware);
  // Allow up to 4MB JSON payloads to accommodate base64 transfer proof uploads (max 2MB binary)
  app.use(express.json({ limit: '4mb' }));

  // Apply CORS and rate limiting across /api routes
  app.use('/api', apiCorsMiddleware);
  app.use(
    '/api',
    createRateLimiter({
      windowMs: 60_000,
      maxRequests: 240,
      writeMaxRequests: 45,
    })
  );

  // Lightweight health check (no DB probe at startup)
  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', service: 'SekolahHub' });
  });

  // Authenticated user profile & multi-role memberships
  app.get('/api/me', requireAuth, async (req: AuthRequest, res) => {
    try {
      const rows = await db
        .select({
          membership: tenantMemberships,
          tenant: tenants,
        })
        .from(tenantMemberships)
        .leftJoin(tenants, eq(tenantMemberships.tenantId, tenants.id))
        .where(eq(tenantMemberships.userId, req.dbUser!.id));

      const memberships = rows
        .filter((r) => r.membership.isActive)
        .map((r) => ({
          id: r.membership.id,
          tenantId: r.membership.tenantId,
          tenantName: r.tenant?.name ?? null,
          tenantSlug: r.tenant?.slug ?? null,
          tenantJenjang: r.tenant?.jenjang ?? null,
          tenantStatus: r.tenant?.status ?? null,
          role: r.membership.role,
          roleDisplayName: getRoleDisplayName(r.membership.role),
          portal: getPortalFromRole(r.membership.role),
          label: r.membership.label,
          employeeId: r.membership.employeeId,
          studentId: r.membership.studentId,
          guardianId: r.membership.guardianId,
        }));

      res.json({
        user: req.dbUser,
        memberships,
      });
    } catch (err) {
      console.error('Fetch /api/me failed:', err);
      res.status(500).json({ error: 'Gagal memuat sesi pengguna.' });
    }
  });

  // Mount portal API routers (all protected by requireAuth + requireMembership)
  app.use('/api/owner', ownerRouter);
  app.use('/api/school', backofficeRouter);
  app.use('/api', portalsRouter);

  // Unknown API route handler
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'Endpoint API tidak ditemukan.' });
  });

  const httpServer = http.createServer(app);
  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    const disableHmr = process.env.DISABLE_HMR === 'true';
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: disableHmr ? false : { server: httpServer },
        ws: { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('/{*splat}', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const port = Number(process.env.PORT) || 3000;
  httpServer.listen(port, '0.0.0.0', () => {
    console.log(`SekolahHub server running on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start SekolahHub server:', err);
  process.exit(1);
});
