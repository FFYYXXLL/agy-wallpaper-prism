#!/usr/bin/env node
// End-to-end verification suite for DeepSeek Harness (DSH) plugin adaptation
// of `agy-wallpaper-prism` on Linux.

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const __dirname = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(__dirname, '..');

let passed = 0;
let failed = 0;

async function test(label, fn) {
  const t0 = Date.now();
  try {
    const info = await fn();
    passed += 1;
    console.log(`  [PASS] ${label} (${Date.now() - t0}ms)${info ? ` — ${info}` : ''}`);
  } catch (err) {
    failed += 1;
    console.error(`  [FAIL] ${label}: ${err?.stack || err}`);
  }
}

async function main() {
  console.log('=== agy-wallpaper-prism DSH Plugin Verification ===\n');

  await test('Manifest, cordis.patch.yml & exports contract', () => {
    const pkg = JSON.parse(readFileSync(join(REPO_ROOT, 'package.json'), 'utf8'));
    assert.equal(pkg.name, 'agy-wallpaper-prism');
    assert.equal(pkg.main, 'dsh/index.mjs');
    assert.equal(pkg.exports['.'], './dsh/index.mjs');
    assert.equal(pkg.exports['./client'], './dsh/client.js');
    assert.equal(pkg.dsh?.bundle?.patch, './cordis.patch.yml');
    assert.equal(pkg.dsh?.client?.platform, 'web');
    const patch = readFileSync(join(REPO_ROOT, 'cordis.patch.yml'), 'utf8');
    assert.match(patch, /^\s*-\s*id:\s*agy-wallpaper-prism\s*$/m);
    assert.match(patch, /name:\s*'agy-wallpaper-prism'/);
    return `main=${pkg.main}, client=${pkg.exports['./client']}`;
  });

  await test('Syntax check (`node --check`) across DSH & host files', () => {
    const files = [
      'dsh/index.mjs',
      'dsh/client.js',
      'sidecars/prism_studio/main.mjs',
      'src/engine/scanner.mjs',
      'src/engine/store.mjs',
      'src/host/wallpaper-inject.js',
      'src/host/panel-inject.js',
      'src/host/inspector-inject.js',
    ];
    for (const rel of files) {
      execFileSync(process.execPath, ['--check', join(REPO_ROOT, rel)], { stdio: 'pipe' });
    }
    return `${files.length} files syntax-clean`;
  });

  await test('dsh/client.js registers cleanly with window.__ModuleLoader__', () => {
    const code = readFileSync(join(REPO_ROOT, 'dsh/client.js'), 'utf8');
    let registered = null;
    const sandbox = {
      window: {
        __ModuleLoader__: {
          load(entry) {
            registered = entry;
          },
        },
      },
      document: {},
      navigator: { language: 'zh-CN' },
      console,
      setTimeout,
      clearTimeout,
    };
    vm.runInNewContext(code, sandbox, { filename: 'dsh/client.js' });
    assert.ok(registered && registered.id === 'agy-wallpaper-prism');
    const exportsObj = registered.factory(() => ({}));
    assert.equal(exportsObj.name, 'agy-wallpaper-prism-client');
    assert.deepEqual(Array.from(exportsObj.inject), []);
    assert.equal(typeof exportsObj.apply, 'function');
    return `id=${registered.id}, inject=[]`;
  });

  // Spin up a real mock DSH webServer hosting `dsh/index.mjs`
  const tempDataDir = mkdtempSync(join(tmpdir(), 'dsh-prism-test-'));
  const prevEnvDataDir = process.env.DSH_PRISM_DATA_DIR;
  process.env.DSH_PRISM_DATA_DIR = tempDataDir;

  const dshPlugin = await import('../dsh/index.mjs');
  const routes = [];
  const cleanups = [];
  const ctx = {
    logger: { info() {}, warn() {}, error() {} },
    webServer: {
      register(route) {
        routes.push(route);
        return () => {
          const idx = routes.indexOf(route);
          if (idx >= 0) routes.splice(idx, 1);
        };
      },
    },
    effect(fn) {
      const dispose = fn();
      if (typeof dispose === 'function') cleanups.push(dispose);
    },
  };

  dshPlugin.apply(ctx);

  const mockDshServer = createServer((req, res) => {
    const pathname = new URL(req.url || '/', 'http://127.0.0.1').pathname;
    const matched = routes.find((r) => pathname === r.path || pathname.startsWith(`${r.path}/`));
    if (!matched) {
      res.writeHead(404);
      res.end('Not Found');
      return;
    }
    Promise.resolve(matched.handler(req, res)).catch((err) => {
      if (!res.headersSent) {
        res.writeHead(500);
        res.end(String(err));
      }
    });
  });

  await new Promise((r) => mockDshServer.listen(0, '127.0.0.1', r));
  const dshPort = mockDshServer.address().port;
  const baseUrl = `http://127.0.0.1:${dshPort}`;

  let boot = null;
  try {
    await test('GET /wallpaper-prism/dsh-boot.json initializes Prism backend', async () => {
      const res = await fetch(`${baseUrl}/wallpaper-prism/dsh-boot.json`);
      assert.equal(res.status, 200);
      boot = await res.json();
      assert.equal(boot.ok, true);
      assert.equal(boot.hostRuntime, 'dsh');
      assert.equal(boot.basePath, '/wallpaper-prism');
      assert.ok(boot.capToken && boot.capToken.length >= 32);
      assert.ok(boot.mediaOrigin.startsWith('http://127.0.0.1:'));
      assert.ok(boot.popoutOrigin.startsWith('http://127.0.0.1:'));
      return `media=${boot.mediaOrigin}, popout=${boot.popoutOrigin}`;
    });

    await test('GET /wallpaper-prism/studio/ injects basePath & /wallpaper-prism/preload.js', async () => {
      const res = await fetch(`${baseUrl}/wallpaper-prism/studio/`);
      assert.equal(res.status, 200);
      const html = await res.text();
      assert.ok(html.includes('"basePath":"/wallpaper-prism"'), 'missing basePath in __SIDECAR_BOOT__');
      assert.ok(html.includes('src="/wallpaper-prism/preload.js'), 'missing prefixed preload.js');
      const preloadRes = await fetch(`${baseUrl}/wallpaper-prism/preload.js`);
      assert.equal(preloadRes.status, 200);
      const preloadJs = await preloadRes.text();
      assert.ok(preloadJs.includes('resolveBaseUrl'), 'missing resolveBaseUrl in preload.js');
      return `${html.length} bytes HTML`;
    });

    await test('GET /wallpaper-prism/api/library discovers local Steam/WE without symlink duplicates & media-proxy works', async () => {
      const res = await fetch(`${baseUrl}/wallpaper-prism/api/library?refresh=1`);
      assert.equal(res.status, 200);
      const data = await res.json();
      assert.ok(Array.isArray(data.items) && data.items.length >= 1);
      const ids = data.items.map((it) => it.id);
      const uniqueIds = new Set(ids);
      assert.equal(uniqueIds.size, ids.length, 'duplicate wallpaper IDs detected');
      const wsItems = data.items.filter((it) => it.source === 'workshop');
      const withThumb = wsItems.find((it) => it.thumbUrl && it.thumbUrl.startsWith(boot.mediaOrigin));
      if (withThumb) {
        const sub = withThumb.thumbUrl.slice(boot.mediaOrigin.length);
        const proxyRes = await fetch(`${baseUrl}/wallpaper-prism/media-proxy${sub}`);
        assert.equal(proxyRes.status, 200);
        const bytes = await proxyRes.arrayBuffer();
        assert.ok(bytes.byteLength > 0);
      }
      return `total=${data.items.length}, workshop=${wsItems.length}, steamFound=${Boolean(data.stats?.steamFound)}, weInstalled=${Boolean(data.stats?.weInstalled)}`;
    });

    await test('GET /wallpaper-prism/host/<cap>/{stage,panel,inspector}.js & POST rpc work', async () => {
      const stageRes = await fetch(`${baseUrl}${boot.hostBaseUrl}/stage.js`);
      assert.equal(stageRes.status, 200);
      const stageJs = await stageRes.text();
      assert.ok(stageJs.includes('data-prism-host="dsh"') && stageJs.includes('data-ds-dark-theme'));

      const panelRes = await fetch(`${baseUrl}${boot.hostBaseUrl}/panel.js`);
      assert.equal(panelRes.status, 200);
      const panelJs = await panelRes.text();
      assert.ok(panelJs.includes('[data-composer-card]') && panelJs.includes('data-ds-dark-theme'));

      const insRes = await fetch(`${baseUrl}${boot.hostBaseUrl}/inspector.js`);
      assert.equal(insRes.status, 200);
      const insJs = await insRes.text();
      assert.ok(insJs.includes('/wallpaper-prism/host/'), 'inspector rpcUrl should use /wallpaper-prism basePath');
      assert.ok(insJs.includes('header[data-window-drag]') && insJs.includes('[data-composer-card]'));

      const rpcRes = await fetch(`${baseUrl}${boot.hostBaseUrl}/rpc`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: 't1', method: 'state.get', params: {} }),
      });
      assert.equal(rpcRes.status, 200);
      const rpcJson = await rpcRes.json();
      assert.equal(rpcJson.ok, true);
      assert.equal(rpcJson.result?.hostStatus?.dshNative, true);

      // Verify `transparent` layoutMode schema & RPC persistence + default zero-alpha optics
      const setLayoutRes = await fetch(`${baseUrl}${boot.hostBaseUrl}/rpc`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: 't-layout', method: 'config.set', params: { layoutMode: 'transparent', flush: true } }),
      });
      assert.equal(setLayoutRes.status, 200);
      const setLayoutJson = await setLayoutRes.json();
      assert.equal(setLayoutJson.ok, true);
      assert.equal(setLayoutJson.result?.config?.layoutMode, 'transparent');

      const schema = await import('../src/shared/schema.mjs');
      assert.ok(schema.LAYOUT_MODES.includes('transparent'));
      const tCfg = schema.sanitizeConfig({ layoutMode: 'transparent' });
      assert.equal(tCfg.layoutMode, 'transparent');
      assert.equal(schema.resolveComponentDefaultAlpha('sidebar', tCfg, false), 0);
      assert.equal(schema.resolveComponentDefaultAlpha('workspace', tCfg, false), 0);
      assert.equal(schema.resolveComponentDefaultAlpha('composer', tCfg, false), 0);
      assert.ok(schema.resolveComponentDefaultAlpha('popover', tCfg, false) >= 0.9);

      // Verify DSH titlebar clearance across ALL 3 layouts (`islands`, `flush`, `transparent`) & DSH WCO guard
      assert.ok(stageJs.includes('[data-windows-titlebar]'), 'missing [data-windows-titlebar] clearance rule in stage.js');
      assert.ok(stageJs.includes('--dsh-windows-titlebar-height, 40px'), 'missing 40px DSH titlebar height clearance');
      assert.ok(stageJs.includes('[data-prism-layout="islands"][data-windows-titlebar]'), 'missing islands titlebar clearance');
      assert.ok(stageJs.includes('[data-prism-layout="transparent"][data-windows-titlebar]'), 'missing transparent titlebar clearance');
      assert.ok(stageJs.includes('[data-prism-layout="flush"][data-windows-titlebar]'), 'missing flush titlebar clearance');
      assert.ok(stageJs.includes('isDshHostRuntime'), 'missing DSH runtime guard for Antigravity WCO/topbar pills');
      assert.ok(panelJs.includes('prism-transparent-composer-opacity'), 'missing dedicated composer opacity slider in panel.js');

      // Verify composer opacity override works in transparent mode via RPC & host CSS tokens (even when glassSurfaces=false)
      const setCompRes = await fetch(`${baseUrl}${boot.hostBaseUrl}/rpc`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: 't-comp-op',
          method: 'config.set',
          params: {
            layoutMode: 'transparent',
            glassSurfaces: false,
            regions: { composer: { opacity: 0.45 } },
            surfaceTints: { composer: { opacity: 0.45 } },
            flush: true,
          },
        }),
      });
      assert.equal(setCompRes.status, 200);
      const setCompJson = await setCompRes.json();
      assert.equal(setCompJson.ok, true);
      assert.equal(setCompJson.result?.config?.layoutMode, 'transparent');
      assert.equal(setCompJson.result?.config?.regions?.composer?.opacity, 0.45);

      const hostMod = await import('../src/host/index.mjs');
      const cssOut = hostMod.buildStaticPrismCss({
        config: schema.sanitizeConfig({
          layoutMode: 'transparent',
          glassSurfaces: false,
          regions: { composer: { opacity: 0.45 } },
        }),
      });
      assert.match(cssOut, /--prism-surface-composer:\s*rgba\([^)]+,\s*0\.450?\)/, 'composer opacity 0.45 not applied in transparent mode');
      assert.match(cssOut, /--prism-surface-sidebar:\s*rgba\([^)]+,\s*0(?:\.000)?\)/, 'sidebar should stay 0 alpha in transparent mode');
      assert.match(cssOut, /--prism-surface-chat:\s*rgba\([^)]+,\s*0(?:\.000)?\)/, 'workspace should stay 0 alpha in transparent mode');

      const i18nMod = await import('../src/shared/i18n.mjs');
      const zhKeys = Object.keys(i18nMod.DICT.zh).sort();
      const enKeys = Object.keys(i18nMod.DICT.en).sort();
      assert.deepEqual(zhKeys, enKeys, 'i18n zh/en key parity mismatch');
      return `stage=${Math.round(stageJs.length / 1024)}KB, panel=${Math.round(panelJs.length / 1024)}KB, titlebar+composerOp=OK`;
    });

    await test('Host SSE stream connects, stays live, and dispatches inspector-pick / inspector-done', async () => {
      const ac = new AbortController();
      const sseRes = await fetch(`${baseUrl}${boot.hostBaseUrl}/events`, { signal: ac.signal });
      assert.equal(sseRes.status, 200);
      const reader = sseRes.body.getReader();
      const dec = new TextDecoder();
      let buf = '';

      const readUntil = async (needle, timeoutMs = 4000) => {
        const deadline = Date.now() + timeoutMs;
        while (!buf.includes(needle)) {
          if (Date.now() > deadline) throw new Error(`Timed out waiting for SSE "${needle}"`);
          const { value, done } = await Promise.race([
            reader.read(),
            new Promise((_, rej) => setTimeout(() => rej(new Error('SSE read timeout')), 1500)),
          ]);
          if (done) throw new Error('SSE stream ended prematurely');
          buf += dec.decode(value, { stream: true });
        }
      };

      await readUntil('"event":"state"');

      // Verify /api/status now reports attachedCount >= 1
      const stRes = await fetch(`${baseUrl}/wallpaper-prism/api/status`);
      const stJson = await stRes.json();
      assert.equal(stJson.hostStatus?.phase, 'attached');
      assert.ok(stJson.hostStatus?.attachedCount >= 1);

      // Trigger Live Host Region Picker from dsh-app://app origin!
      const pickRes = await fetch(`${baseUrl}/wallpaper-prism/api/inspector/pick`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: 'dsh-app://app',
          'X-Sidecar-Token': boot.token,
        },
        body: JSON.stringify({ lang: 'zh', timeoutMs: 15000 }),
      });
      assert.equal(pickRes.status, 200);
      const pickJson = await pickRes.json();
      assert.equal(pickJson.ok, true);
      assert.equal(pickJson.active, true);
      await readUntil('event: inspector-pick');

      // Report picked region via RPC and verify inspector-done event arrives
      const pickedRpc = await fetch(`${baseUrl}${boot.hostBaseUrl}/rpc`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: 't2',
          method: 'inspector.picked',
          params: { regionId: 'composer', sessionId: pickJson.sessionId },
        }),
      });
      assert.equal(pickedRpc.status, 200);
      const pickedJson = await pickedRpc.json();
      assert.equal(pickedJson.ok, true);
      await readUntil('event: inspector-done');

      ac.abort();
      return `phase=${stJson.hostStatus.phase}, attached=${stJson.hostStatus.attachedCount}`;
    });
  } finally {
    for (const fn of cleanups.reverse()) {
      try {
        fn();
      } catch {
        /* ignore */
      }
    }
    await new Promise((r) => mockDshServer.close(r));
    if (prevEnvDataDir === undefined) delete process.env.DSH_PRISM_DATA_DIR;
    else process.env.DSH_PRISM_DATA_DIR = prevEnvDataDir;
    rmSync(tempDataDir, { recursive: true, force: true });
  }

  console.log(`\nSummary: ${passed} passed, ${failed} failed.`);
  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
