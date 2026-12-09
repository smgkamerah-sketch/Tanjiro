import 'dotenv/config';
import http from 'node:http';
import express from 'express';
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

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '2mb' }));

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
