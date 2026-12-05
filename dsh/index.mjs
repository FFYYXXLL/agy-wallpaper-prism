/**
 * DeepSeek Harness (DSH) Host Plugin for Wallpaper Prism (`agy-wallpaper-prism`).
 *
 * Runs the Wallpaper Prism engine + Studio HTTP server inside the DSH Host process
 * with zero CDP, zero agent tools/tokens, and mounts every route under `/wallpaper-prism/*`
 * on DSH's authenticated `webServer`.
 */

import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createPrismStudioServer } from '../sidecars/prism_studio/main.mjs';
import { PLUGIN_ID, PLUGIN_VERSION } from '../src/shared/schema.mjs';

export const name = 'agy-wallpaper-prism';
export const inject = ['webServer'];

export const ROUTE_PREFIX = '/wallpaper-prism';

const __dirname = dirname(fileURLToPath(import.meta.url));
const PLUGIN_ROOT = resolve(__dirname, '..');

export function resolveDshPrismDataDir() {
  const explicit = String(process.env.DSH_PRISM_DATA_DIR || process.env.AGY_PRISM_DATA_DIR || '').trim();
  if (explicit) return resolve(explicit);
  return join(homedir(), '.dsh', 'wallpaper-prism');
}

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(body);
}

/**
 * Create a lightweight proxy view of an incoming DSH `webServer` request so
 * `prismServer.handleRequest` sees clean stripped paths, loopback Host, and
 * internal auth token while sharing the exact underlying readable stream & socket.
 */
function wrapMountedRequest(req, strippedUrl, prismServer) {
  const headers = { ...req.headers };
  headers.host = `127.0.0.1:${prismServer.port || 1}`;
  headers['x-prism-base-path'] = ROUTE_PREFIX;
  if (!headers['x-sidecar-token']) {
    headers['x-sidecar-token'] = prismServer.token;
  }
  return new Proxy(req, {
    get(target, prop, receiver) {
      if (prop === 'url') return strippedUrl;
      if (prop === 'headers') return headers;
      const value = Reflect.get(target, prop, target);
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
}

export function apply(ctx) {
  let serverPromise = null;
  let serverInstance = null;
  let disposed = false;

  const ensureServer = () => {
    if (disposed) {
      return Promise.reject(new Error('Wallpaper Prism DSH plugin is disposed'));
    }
    if (serverInstance) return Promise.resolve(serverInstance);
    if (!serverPromise) {
      serverPromise = createPrismStudioServer({
        port: 0,
        dataDir: resolveDshPrismDataDir(),
        pluginRoot: PLUGIN_ROOT,
        startCdp: false,
        adoptExisting: false,
        orphanMonitor: false,
        autoCheckUpdates: false,
        inspectShortcuts: false,
        enableDirectHostSse: true,
        hostRuntime: 'dsh',
        unrefServer: true,
        log: (msg) => {
          try {
            ctx.logger?.info?.(`[wallpaper-prism] ${msg}`);
          } catch {
            /* ignore logger errors */
          }
        },
      })
        .then((inst) => {
          if (disposed) {
            void inst.close({ preserveHostDom: false }).catch(() => {});
            return null;
          }
          serverInstance = inst;
          return inst;
        })
        .catch((err) => {
          serverPromise = null;
          throw err;
        });
    }
    return serverPromise;
  };

  // Warm-start in background so first renderer paint has instant state & media server ready
  void ensureServer().catch((err) => {
    try {
      ctx.logger?.warn?.(`[wallpaper-prism] failed to start engine: ${err?.message || err}`);
    } catch {
      /* ignore */
    }
  });

  const handleDshRoute = async (req, res) => {
    if (disposed) {
      sendJson(res, 503, { ok: false, error: 'Wallpaper Prism plugin unloaded' });
      return;
    }

    let inst;
    try {
      inst = await ensureServer();
    } catch (err) {
      sendJson(res, 503, { ok: false, error: `Wallpaper Prism failed to initialize: ${err?.message || err}` });
      return;
    }
    if (!inst) {
      sendJson(res, 503, { ok: false, error: 'Wallpaper Prism shutting down' });
      return;
    }

    const parsed = new URL(req.url || ROUTE_PREFIX, 'http://127.0.0.1');
    let subPath = parsed.pathname.startsWith(ROUTE_PREFIX)
      ? parsed.pathname.slice(ROUTE_PREFIX.length)
      : parsed.pathname;
    if (!subPath) subPath = '/';

    // Fast same-origin bootstrap descriptor for `dsh/client.js`
    if (req.method === 'GET' && subPath === '/dsh-boot.json') {
      sendJson(res, 200, {
        ok: true,
        plugin: PLUGIN_ID,
        version: PLUGIN_VERSION,
        hostRuntime: 'dsh',
        basePath: ROUTE_PREFIX,
        capToken: inst.hostCapToken,
        token: inst.token,
        hostBaseUrl: `${ROUTE_PREFIX}/host/${inst.hostCapToken}`,
        studioUrl: `${ROUTE_PREFIX}/studio/`,
        popoutOrigin: inst.origin,
        mediaOrigin: inst.engine?.getMediaOrigin?.() || '',
      });
      return;
    }

    // Serve Studio UI at `/wallpaper-prism/studio` or `/wallpaper-prism/studio/`
    if (subPath === '/studio' || subPath === '/studio/') {
      subPath = '/';
    } else if (subPath.startsWith('/studio/')) {
      subPath = subPath.slice('/studio'.length) || '/';
    }

    const strippedUrl = `${subPath}${parsed.search}`;
    const proxiedReq = wrapMountedRequest(req, strippedUrl, inst);

    try {
      await inst.handleRequest(proxiedReq, res);
    } catch (err) {
      if (!res.headersSent) {
        sendJson(res, 500, { ok: false, error: err?.message || String(err) });
      }
    }
  };

  ctx.effect(
    () =>
      ctx.webServer.register({
        kind: 'prefix',
        path: ROUTE_PREFIX,
        handler: handleDshRoute,
      }),
    'agy-wallpaper-prism: DSH webServer route',
  );

  ctx.effect(() => {
    return () => {
      disposed = true;
      const target = serverInstance;
      serverInstance = null;
      if (target) {
        void target.close({ preserveHostDom: false }).catch(() => {});
      } else if (serverPromise) {
        void serverPromise
          .then((inst) => inst?.close?.({ preserveHostDom: false }))
          .catch(() => {});
      }
    };
  }, 'agy-wallpaper-prism: engine lifecycle');
}
