import express from 'express';
import rateLimit from 'express-rate-limit';
import { createHash } from 'crypto';
import { existsSync, readFileSync, readdirSync } from 'fs';
import { join, dirname, extname, basename, sep } from 'path';
import { fileURLToPath } from 'url';
import profilesRouter from './routes/profiles.js';
import iconsRouter from './routes/icons.js';
import settingsRouter from './routes/settings.js';
import { createHomeAssistantAuthMiddleware } from './haAuth.js';
import { DATA_DIR } from './db.js';
import { listBackups, startBackupScheduler } from './backup.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const PORT = parseInt(process.env.PORT || '3002', 10);

/**
 * CSP hashes for inline scripts in index.html (the boot script that paints the
 * saved theme before the bundle loads). Reading the built file keeps the hash
 * in sync without hardcoding it.
 */
const getInlineScriptHashes = (indexHtmlPath) => {
  if (!existsSync(indexHtmlPath)) return [];
  const html = readFileSync(indexHtmlPath, 'utf8');
  const hashes = [];
  for (const match of html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)) {
    if (!match[1].trim()) continue;
    // The HTML parser normalises newlines before hashing, so match that.
    const code = match[1].replace(/\r\n?/g, '\n');
    hashes.push(`'sha256-${createHash('sha256').update(code).digest('base64')}'`);
  }
  return hashes;
};

const resolveTrustProxySetting = (env = process.env) => {
  const raw = (env.TUNET_TRUST_PROXY || '').trim().toLowerCase();

  // Default assumes one reverse proxy hop in front of the container so that
  // express-rate-limit keys on the real client IP (X-Forwarded-For).
  if (!raw) return 1;
  if (raw === '0' || raw === 'false' || raw === 'off') return false;
  if (raw === 'true' || raw === 'on') return true;

  const hops = Number(raw);
  return Number.isInteger(hops) && hops >= 0 ? hops : raw;
};

const resolveAppVersion = () => {
  const packageJsonPath = join(__dirname, '..', 'package.json');

  try {
    const pkg = JSON.parse(readFileSync(packageJsonPath, 'utf8'));
    return pkg?.version || 'unknown';
  } catch {
    return 'unknown';
  }
};

/**
 * Short fingerprint of the frontend bundle that this server actually serves.
 * Two deploys with the same package version can still run different builds;
 * the hash lets the settings screen show which one is live.
 */
const resolveFrontendBuild = (distPath) => {
  try {
    const html = readFileSync(join(distPath, 'index.html'), 'utf8');
    const match = html.match(/assets\/index-([A-Za-z0-9_-]+)\.js/);
    return match?.[1] || null;
  } catch {
    return null;
  }
};

export const createApp = ({
  appVersion = resolveAppVersion(),
  distPath = join(__dirname, '..', 'dist'),
  isProduction = process.env.NODE_ENV === 'production',
} = {}) => {
  const app = express();
  const homeAssistantAuth = createHomeAssistantAuthMiddleware();
  const frontendBuild = resolveFrontendBuild(distPath);
  const inlineScriptHashes = getInlineScriptHashes(join(distPath, 'index.html'));
  const scriptSrc = ["'self'", ...inlineScriptHashes].join(' ');
  app.set('trust proxy', resolveTrustProxySetting());
  app.disable('x-powered-by');
  app.use((_req, res, next) => {
    res.removeHeader('X-Powered-By');

    // --- Content-Security-Policy ---
    // Restricts which origins can load scripts, styles, images, etc.
    // "self" = same origin only; external CDNs are explicitly allowed.
    const csp = [
      "default-src 'self'",
      // Scripts: own bundle plus the hash of the inline boot script.
      `script-src ${scriptSrc}`,
      // Styles: own + Google Fonts + inline (Tailwind / dynamic styles)
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
      // Fonts: own + Google Fonts CDN
      "font-src 'self' https://fonts.gstatic.com",
      // Images: own, HA instance (any origin – URL is user-configured), weather icons, media logos, map tiles, data/blob URIs
      "img-src 'self' data: blob: http: https: https://cdn.jsdelivr.net https://cdn.simpleicons.org https://*.basemaps.cartocdn.com https://*.tile.openstreetmap.org",
      // WebSocket connections to the user's HA instance (any origin, since URL is user-configured)
      "connect-src 'self' ws: wss: http: https:",
      // Leaflet map iframe
      "frame-src https://www.openstreetmap.org",
      // Block all object/embed/plugin
      "object-src 'none'",
      // Restrict base-uri to prevent base tag injection
      "base-uri 'self'",
      // Only allow forms to submit to same origin
      "form-action 'self'",
    ].join('; ');

    res.setHeader('Content-Security-Policy', csp);
    next();
  });

  // Parse JSON bodies
  app.use(express.json({ limit: '2mb' }));

  const apiRateLimiter = rateLimit({
    windowMs: Math.max(Number(process.env.API_RATE_LIMIT_WINDOW_MS) || 60_000, 1_000),
    max: Math.max(Number(process.env.API_RATE_LIMIT_MAX) || 300, 10),
    standardHeaders: true,
    legacyHeaders: false,
  });

  const assetFallbackRateLimiter = rateLimit({
    windowMs: Math.max(Number(process.env.ASSET_FALLBACK_RATE_LIMIT_WINDOW_MS) || 60_000, 1_000),
    max: Math.max(Number(process.env.ASSET_FALLBACK_RATE_LIMIT_MAX) || 120, 10),
    standardHeaders: true,
    legacyHeaders: false,
  });

  const clientErrorRateLimiter = rateLimit({
    windowMs: 60_000,
    max: 30,
    standardHeaders: true,
    legacyHeaders: false,
  });

  app.use('/api', apiRateLimiter);

  // Ingress support — strip X-Ingress-Path prefix from request URL
  app.use((req, _res, next) => {
    const ingressPath = req.headers['x-ingress-path'];
    if (ingressPath && req.url.startsWith(ingressPath)) {
      req.url = req.url.slice(ingressPath.length) || '/';
    }
    next();
  });

  // API routes
  app.use('/api/profiles', homeAssistantAuth, profilesRouter);
  app.use('/api/icons', iconsRouter);
  app.use('/api/settings', homeAssistantAuth, settingsRouter);

  // Backup metadata only; the database file itself is never exposed here.
  app.get('/api/backups', homeAssistantAuth, (_req, res) => {
    res.json(
      listBackups(DATA_DIR).map(({ name, size, created_at }) => ({
        name,
        size,
        created_at,
      }))
    );
  });

  // Health check
  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', version: appVersion, build: frontendBuild });
  });

  // Browser error reports (best effort, no auth; rate limited above).
  app.post('/api/client-errors', clientErrorRateLimiter, (req, res) => {
    const clean = (value, max) =>
      typeof value === 'string' ? value.replace(/[\r\n]+/g, ' ').slice(0, max) : '';
    const message = clean(req.body?.message, 500);
    if (!message) return res.status(204).end();
    const report = {
      message,
      stack: clean(req.body?.stack, 2000),
      url: clean(req.body?.url, 500),
      context: clean(req.body?.context, 500),
      at: new Date().toISOString(),
    };
    console.warn('[client-error]', JSON.stringify(report));
    return res.status(204).end();
  });

  // Serve static frontend files in production
  if (isProduction) {
    if (existsSync(distPath)) {
      const assetsPath = join(distPath, 'assets');
      const indexHtmlPath = join(distPath, 'index.html');
      const indexHtml = existsSync(indexHtmlPath) ? readFileSync(indexHtmlPath, 'utf8') : null;
      const assetFiles = existsSync(assetsPath) ? readdirSync(assetsPath) : [];
      const hashedAssetFallbackMap = new Map();

      assetFiles.forEach((fileName) => {
        const fileExt = extname(fileName).toLowerCase();
        if (fileExt !== '.js' && fileExt !== '.css') return;

        const baseName = basename(fileName, fileExt);
        const hashSeparatorIndex = baseName.lastIndexOf('-');
        if (hashSeparatorIndex <= 0) return;

        const stem = baseName.slice(0, hashSeparatorIndex);
        const key = `${stem}${fileExt}`;
        hashedAssetFallbackMap.set(key, fileName);
      });

      const setNoCacheHeaders = (res) => {
        res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
        res.setHeader('Pragma', 'no-cache');
        res.setHeader('Expires', '0');
      };

      const sendSpaIndex = (res) => {
        setNoCacheHeaders(res);
        if (indexHtml !== null) {
          return res.type('html').send(indexHtml);
        }
        return res.status(503).send('Frontend unavailable');
      };

      // Serve build-time precompressed .br/.gz variants when the client accepts them.
      const servePrecompressed = (req, res, next) => {
        if (req.method !== 'GET' && req.method !== 'HEAD') return next();
        if (req.path === '/sw.js') return next();

        let filePath;
        try {
          const requestPath = req.path.endsWith('/') ? `${req.path}index.html` : req.path;
          filePath = join(distPath, decodeURIComponent(requestPath));
        } catch {
          return next();
        }
        if (!filePath.startsWith(distPath + sep)) return next();

        const accepts = req.headers['accept-encoding'] || '';
        const encoding = /\bbr\b/.test(accepts) ? 'br' : /\bgzip\b/.test(accepts) ? 'gz' : null;
        if (!encoding) return next();

        const variantPath = `${filePath}.${encoding}`;
        if (!existsSync(variantPath)) return next();

        res.setHeader('Content-Encoding', encoding === 'gz' ? 'gzip' : 'br');
        res.setHeader('Vary', 'Accept-Encoding');
        if (req.path.startsWith('/assets/')) {
          res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
        } else {
          setNoCacheHeaders(res);
        }
        res.type(extname(filePath));
        return res.sendFile(variantPath);
      };

      app.use(servePrecompressed);

      app.use(
        '/assets',
        express.static(assetsPath, {
          fallthrough: true,
          immutable: true,
          maxAge: '1y',
        })
      );

      app.get('/assets/{*path}', assetFallbackRateLimiter, (req, res, next) => {
        const requested = basename(req.path || '');
        if (!requested) return next();

        const fileExt = extname(requested).toLowerCase();
        if (fileExt !== '.js' && fileExt !== '.css') return next();

        const requestedBase = basename(requested, fileExt);
        const hashSeparatorIndex = requestedBase.lastIndexOf('-');
        if (hashSeparatorIndex <= 0) return next();

        const stem = requestedBase.slice(0, hashSeparatorIndex);
        const fallbackKey = `${stem}${fileExt}`;
        const fallbackFileName = hashedAssetFallbackMap.get(fallbackKey);
        if (!fallbackFileName || fallbackFileName === requested) return next();

        res.setHeader('X-Tunet-Asset-Fallback', fallbackFileName);
        res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
        return res.sendFile(join(assetsPath, fallbackFileName));
      });

      app.use(
        express.static(distPath, {
          index: false,
          setHeaders: (res, filePath) => {
            if (filePath.endsWith('.html')) {
              setNoCacheHeaders(res);
            }
            if (filePath.endsWith('sw.js')) {
              setNoCacheHeaders(res);
              res.setHeader('Service-Worker-Allowed', '/');
            }
          },
        })
      );

      app.get('/index.html', (_req, res) => {
        sendSpaIndex(res);
      });

      // SPA fallback — serve index.html for all non-API routes
      app.use((req, res, next) => {
        if (req.path.startsWith('/api/')) {
          return next();
        }
        if (req.path.includes('.')) {
          return next();
        }
        sendSpaIndex(res);
      });
    } else {
      console.warn('[server] dist/ folder not found. Only API routes will be available.');
    }
  }

  return app;
};

const isMainModule = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
const app = createApp();

if (isMainModule) {
  startBackupScheduler({ dataDir: DATA_DIR });
  app.listen(PORT, '0.0.0.0', () => {
    console.log(
      `[server] Tunet backend running on port ${PORT} (${process.env.NODE_ENV === 'production' ? 'production' : 'development'})`
    );
  });
}

export default app;
