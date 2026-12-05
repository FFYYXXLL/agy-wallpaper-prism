// DeepSeek Harness (DSH) Browser Client Module for Wallpaper Prism (`agy-wallpaper-prism`).
// Mounts the Obsidian Prism liquid-glass skin, Wallpaper Engine background stage,
// Quick Prism Popover + inline pill/orb triggers, Live Host Region Picker, and
// an in-app Prism Studio modal drawer — natively inside DSH Desktop & Web with zero CDP.
window.__ModuleLoader__.load({
  id: 'agy-wallpaper-prism',
  factory: () => {
    const module = { exports: {} };
    const exports = module.exports;

    const ROUTE_PREFIX = '/wallpaper-prism';
    const BOOT_URL = `${ROUTE_PREFIX}/dsh-boot.json`;
    const MODAL_ID = 'agy-prism-studio-modal';
    const MODAL_STYLE_ID = 'agy-prism-studio-modal-css';
    const SCRIPT_ATTR = 'data-dsh-prism-script';

    function buildStudioModalCss() {
      return `
#${MODAL_ID} {
  position: fixed;
  inset: 0;
  z-index: 6100;
  display: none;
  align-items: center;
  justify-content: center;
  padding: 20px;
  box-sizing: border-box;
  background: rgba(6, 8, 12, 0.54);
  backdrop-filter: blur(10px) saturate(120%);
  -webkit-backdrop-filter: blur(10px) saturate(120%);
  -webkit-app-region: no-drag;
}
#${MODAL_ID}[data-open="true"] {
  display: flex;
}
#${MODAL_ID}[data-picking="true"] {
  visibility: hidden !important;
  pointer-events: none !important;
  opacity: 0 !important;
}
#${MODAL_ID} .dsh-prism-studio-shell {
  width: min(1160px, calc(100vw - 40px));
  height: min(820px, calc(100vh - 44px));
  display: flex;
  flex-direction: column;
  border-radius: 16px;
  overflow: hidden;
  border: 1px solid rgba(255, 255, 255, 0.14);
  background: rgba(14, 15, 20, 0.96);
  box-shadow: 0 28px 80px rgba(0, 0, 0, 0.58), 0 0 0 1px rgba(255, 255, 255, 0.05) inset;
  color: #f2f2f5;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
}
#${MODAL_ID} .dsh-prism-studio-bar {
  flex: none;
  height: 42px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 0 14px;
  border-bottom: 1px solid rgba(255, 255, 255, 0.08);
  background: rgba(18, 20, 26, 0.92);
  user-select: none;
}
#${MODAL_ID} .dsh-prism-studio-title {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 13px;
  font-weight: 600;
  letter-spacing: 0.01em;
  color: #f2f2f5;
}
#${MODAL_ID} .dsh-prism-studio-badge {
  font-size: 10px;
  font-weight: 600;
  padding: 2px 7px;
  border-radius: 999px;
  color: #8ab4f8;
  background: rgba(102, 157, 246, 0.14);
  border: 1px solid rgba(102, 157, 246, 0.28);
}
#${MODAL_ID} .dsh-prism-studio-actions {
  display: flex;
  align-items: center;
  gap: 8px;
}
#${MODAL_ID} .dsh-prism-studio-btn {
  height: 28px;
  padding: 0 10px;
  border-radius: 8px;
  border: 1px solid rgba(255, 255, 255, 0.14);
  background: rgba(255, 255, 255, 0.06);
  color: #e4e6ee;
  font-size: 12px;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  transition: background 140ms ease, border-color 140ms ease, color 140ms ease;
}
#${MODAL_ID} .dsh-prism-studio-btn:hover {
  background: rgba(102, 157, 246, 0.16);
  border-color: rgba(102, 157, 246, 0.42);
  color: #ffffff;
}
#${MODAL_ID} .dsh-prism-studio-btn[data-kind="close"] {
  width: 28px;
  padding: 0;
  justify-content: center;
  font-size: 16px;
  line-height: 1;
}
#${MODAL_ID} .dsh-prism-studio-frame {
  flex: 1 1 auto;
  width: 100%;
  height: 100%;
  border: 0;
  background: #0e0e11;
}
`;
    }

    function createController() {
      let stopped = false;
      let boot = null;
      let eventSource = null;
      let retryTimer = null;
      let studioOpen = false;
      let studioIframeLoaded = false;
      let inspectorLoaded = false;
      let inspectorLoadPromise = null;
      const cleanups = [];

      const on = (target, type, fn, opts) => {
        if (!target || typeof target.addEventListener !== 'function') return;
        target.addEventListener(type, fn, opts);
        cleanups.push(() => {
          try {
            target.removeEventListener(type, fn, opts);
          } catch {
            /* ignore */
          }
        });
      };

      const isZh = () => {
        const lang = String(document.documentElement?.lang || navigator.language || 'zh').toLowerCase();
        return lang.startsWith('zh');
      };

      const ensureStudioModal = () => {
        let styleEl = document.getElementById(MODAL_STYLE_ID);
        if (!styleEl) {
          styleEl = document.createElement('style');
          styleEl.id = MODAL_STYLE_ID;
          styleEl.textContent = buildStudioModalCss();
          (document.head || document.documentElement).appendChild(styleEl);
        }
        let modal = document.getElementById(MODAL_ID);
        if (modal) return modal;

        modal = document.createElement('div');
        modal.id = MODAL_ID;
        modal.setAttribute('data-open', 'false');
        modal.setAttribute('role', 'dialog');
        modal.setAttribute('aria-modal', 'true');
        modal.setAttribute('aria-label', 'Wallpaper Prism Studio');

        const zh = isZh();
        const shell = document.createElement('div');
        shell.className = 'dsh-prism-studio-shell';

        const bar = document.createElement('div');
        bar.className = 'dsh-prism-studio-bar';

        const titleWrap = document.createElement('div');
        titleWrap.className = 'dsh-prism-studio-title';
        titleWrap.innerHTML =
          `<span>Wallpaper Prism Studio</span><span class="dsh-prism-studio-badge">DSH Native</span>`;

        const actions = document.createElement('div');
        actions.className = 'dsh-prism-studio-actions';

        const popoutBtn = document.createElement('button');
        popoutBtn.type = 'button';
        popoutBtn.className = 'dsh-prism-studio-btn';
        popoutBtn.textContent = zh ? '浏览器弹出编辑器' : 'Popout Visual Editor';
        popoutBtn.addEventListener('click', () => {
          if (!boot) return;
          void fetch(`${ROUTE_PREFIX}/api/studio/popout`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'X-Sidecar-Token': boot.token || '',
            },
            body: JSON.stringify({ mode: 'visual-editor' }),
          }).catch(() => {});
        });

        const closeBtn = document.createElement('button');
        closeBtn.type = 'button';
        closeBtn.className = 'dsh-prism-studio-btn';
        closeBtn.setAttribute('data-kind', 'close');
        closeBtn.setAttribute('aria-label', zh ? '关闭' : 'Close');
        closeBtn.textContent = '×';
        closeBtn.addEventListener('click', () => setStudioOpen(false));

        actions.append(popoutBtn, closeBtn);
        bar.append(titleWrap, actions);

        const iframe = document.createElement('iframe');
        iframe.className = 'dsh-prism-studio-frame';
        iframe.setAttribute('title', 'Wallpaper Prism Studio');

        shell.append(bar, iframe);
        modal.append(shell);

        modal.addEventListener('click', (ev) => {
          if (ev.target === modal) setStudioOpen(false);
        });

        (document.body || document.documentElement).appendChild(modal);
        return modal;
      };

      const setStudioPicking = (picking) => {
        const modal = document.getElementById(MODAL_ID);
        if (!modal) return;
        if (picking) {
          modal.setAttribute('data-picking', 'true');
        } else {
          modal.removeAttribute('data-picking');
        }
      };

      const setStudioOpen = (open) => {
        if (!boot) return false;
        const modal = ensureStudioModal();
        studioOpen = Boolean(open);
        modal.setAttribute('data-open', studioOpen ? 'true' : 'false');
        if (studioOpen) {
          setStudioPicking(false);
          try {
            window.__agyPrismPanel?.close?.();
          } catch {
            /* ignore */
          }
          const iframe = modal.querySelector('iframe.dsh-prism-studio-frame');
          if (iframe && !studioIframeLoaded) {
            const sep = boot.studioUrl.includes('?') ? '&' : '?';
            iframe.src = `${boot.studioUrl}${sep}token=${encodeURIComponent(boot.token || '')}`;
            studioIframeLoaded = true;
          }
        }
        return true;
      };

      const loadExternalScript = (src, tagKey) =>
        new Promise((resolveScript, rejectScript) => {
          if (stopped) {
            resolveScript(false);
            return;
          }
          const old = document.querySelector(`script[${SCRIPT_ATTR}="${tagKey}"]`);
          if (old && old.parentNode) old.parentNode.removeChild(old);
          const s = document.createElement('script');
          s.src = src;
          s.async = false;
          s.setAttribute(SCRIPT_ATTR, tagKey);
          s.onload = () => resolveScript(true);
          s.onerror = (err) => rejectScript(err);
          (document.head || document.documentElement).appendChild(s);
        });

      const ensureInspectorScript = async (sessionId = '', lang = 'auto') => {
        if (inspectorLoaded && window.__agyPrismInspector && typeof window.__agyPrismInspector.pick === 'function') {
          return true;
        }
        if (inspectorLoadPromise) return inspectorLoadPromise;
        if (!boot) return false;
        const qs = new URLSearchParams();
        if (sessionId) qs.set('sessionId', sessionId);
        if (lang) qs.set('lang', lang);
        const url = `${boot.hostBaseUrl}/inspector.js${qs.toString() ? `?${qs.toString()}` : ''}`;
        inspectorLoadPromise = loadExternalScript(url, 'inspector')
          .then((ok) => {
            inspectorLoaded = Boolean(ok && window.__agyPrismInspector);
            return inspectorLoaded;
          })
          .catch(() => false)
          .finally(() => {
            inspectorLoadPromise = null;
          });
        return inspectorLoadPromise;
      };

      const dispatchRpc = async (reqOrMethod, maybeParams) => {
        if (!boot || stopped) return { ok: false, error: 'Prism host not connected' };
        let parsed;
        if (maybeParams !== undefined && typeof reqOrMethod === 'string' && !reqOrMethod.trim().startsWith('{')) {
          parsed = { id: `rpc-${Date.now().toString(36)}`, method: reqOrMethod, params: maybeParams };
        } else {
          try {
            parsed = typeof reqOrMethod === 'string' ? JSON.parse(reqOrMethod) : reqOrMethod;
          } catch {
            return { ok: false, error: 'Invalid RPC JSON' };
          }
        }
        const id = parsed?.id ?? null;
        const method = String(parsed?.method || '');
        const params = parsed?.params && typeof parsed.params === 'object' ? parsed.params : {};

        // Open the in-app DSH Prism Studio modal directly when requested by Quick Prism Popover
        if (method === 'studio.open') {
          const opened = setStudioOpen(true);
          return { id, ok: true, opened, result: { ok: true, opened, hostRuntime: 'dsh' } };
        }

        // Restore Studio modal once region picking ends or cancels
        if (method === 'inspector.picked' || method === 'inspector.cancelled') {
          setStudioPicking(false);
        }

        try {
          const res = await fetch(`${boot.hostBaseUrl}/rpc`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ id, method, params }),
          });
          const data = await res.json().catch(() => null);
          if (!data || typeof data !== 'object') {
            return { id, ok: false, error: 'Invalid RPC response' };
          }
          // Deliver envelope to listeners if expected, and return result for direct Promise callers
          if (data.ok) {
            return data.result !== undefined ? data.result : { ok: true };
          }
          return { ok: false, error: data.error || 'RPC failed' };
        } catch (err) {
          return { ok: false, error: err?.message || String(err) };
        }
      };

      const connectHostSse = () => {
        if (stopped || !boot || typeof window.EventSource !== 'function') return;
        if (eventSource) {
          try {
            eventSource.close();
          } catch {
            /* ignore */
          }
          eventSource = null;
        }
        const es = new EventSource(`${boot.hostBaseUrl}/events`);
        eventSource = es;

        es.onmessage = (ev) => {
          if (stopped) return;
          let msg;
          try {
            msg = JSON.parse(ev.data);
          } catch {
            return;
          }
          if (!msg || typeof msg !== 'object') return;
          if (msg.skinPayload && window.__agyPrism && typeof window.__agyPrism.receive === 'function') {
            try {
              window.__agyPrism.receive({
                event: 'payload',
                stateRev: msg.stateRev,
                stateEpoch: msg.stateEpoch,
                data: msg.skinPayload,
              });
            } catch {
              /* ignore */
            }
          }
          if (msg.data && window.__agyPrismPanel && typeof window.__agyPrismPanel.receive === 'function') {
            try {
              window.__agyPrismPanel.receive({
                event: 'state',
                stateRev: msg.stateRev,
                stateEpoch: msg.stateEpoch,
                data: msg.data,
              });
            } catch {
              /* ignore */
            }
          }
        };

        es.addEventListener('inspector-pick', (ev) => {
          if (stopped) return;
          let detail = {};
          try {
            detail = JSON.parse(ev.data || '{}') || {};
          } catch {
            detail = {};
          }
          const sessionId = String(detail.sessionId || '');
          const lang = String(detail.lang || 'auto');
          const timeoutMs = Number(detail.timeoutMs) || 45000;
          if (studioOpen) setStudioPicking(true);
          try {
            window.__agyPrismPanel?.close?.();
          } catch {
            /* ignore */
          }
          void ensureInspectorScript(sessionId, lang).then((ready) => {
            if (stopped) return;
            if (!ready || !window.__agyPrismInspector || typeof window.__agyPrismInspector.pick !== 'function') {
              setStudioPicking(false);
              return;
            }
            try {
              window.__agyPrismInspector.pick({ sessionId, lang, timeoutMs });
            } catch {
              setStudioPicking(false);
            }
          });
        });

        es.addEventListener('inspector-cancel', (ev) => {
          if (stopped) return;
          let detail = {};
          try {
            detail = JSON.parse(ev.data || '{}') || {};
          } catch {
            detail = {};
          }
          setStudioPicking(false);
          try {
            window.__agyPrismInspector?.cancel?.({ reason: detail.reason || 'studio-cancel', silent: true });
          } catch {
            /* ignore */
          }
        });

        es.addEventListener('inspector-done', () => {
          if (stopped) return;
          setStudioPicking(false);
        });
      };

      const fetchBootWithRetry = async (attempt = 0) => {
        if (stopped) return null;
        try {
          const res = await fetch(BOOT_URL, { cache: 'no-store' });
          if (res.ok) {
            const data = await res.json();
            if (data && data.ok && data.capToken) return data;
          }
        } catch {
          /* retry below */
        }
        if (attempt >= 12 || stopped) return null;
        const delay = Math.min(2500, 250 + attempt * 200);
        await new Promise((r) => {
          retryTimer = setTimeout(r, delay);
        });
        retryTimer = null;
        return fetchBootWithRetry(attempt + 1);
      };

      const ready = () =>
        new Promise((resolveReady) => {
          if (document.body) {
            resolveReady();
            return;
          }
          document.addEventListener('DOMContentLoaded', () => resolveReady(), { once: true });
        });

      const start = async () => {
        await ready();
        if (stopped) return;

        window.__DSH_WALLPAPER_PRISM__ = true;
        document.documentElement?.setAttribute('data-prism-host', 'dsh');

        boot = await fetchBootWithRetry(0);
        if (stopped || !boot) return;

        window.__agyPrismCapToken = boot.capToken;
        window.__agyPrismCall = dispatchRpc;
        window.__dshPrismOpenStudio = () => setStudioOpen(true);
        window.__dshPrismCloseStudio = () => setStudioOpen(false);
        window.__dshPrismToggleStudio = () => setStudioOpen(!studioOpen);

        // Load Stage (Wallpaper + Obsidian Prism Skin) and Quick Prism Panel directly from DSH same-origin
        try {
          await loadExternalScript(`${boot.hostBaseUrl}/stage.js`, 'stage');
        } catch (err) {
          console.warn('[Wallpaper Prism DSH] Failed to load stage.js', err);
        }
        if (stopped) return;

        try {
          await loadExternalScript(`${boot.hostBaseUrl}/panel.js`, 'panel');
        } catch (err) {
          console.warn('[Wallpaper Prism DSH] Failed to load panel.js', err);
        }
        if (stopped) return;

        connectHostSse();

        // Keyboard shortcuts: Ctrl+Alt+P toggles Full Prism Studio; Esc closes Studio modal
        on(window, 'keydown', (ev) => {
          if (stopped) return;
          if (ev.key === 'Escape' && studioOpen) {
            const modal = document.getElementById(MODAL_ID);
            if (modal && modal.getAttribute('data-picking') !== 'true') {
              ev.preventDefault();
              ev.stopPropagation();
              setStudioOpen(false);
            }
            return;
          }
          if ((ev.ctrlKey || ev.metaKey) && ev.altKey && !ev.shiftKey && String(ev.key || '').toLowerCase() === 'p') {
            ev.preventDefault();
            setStudioOpen(!studioOpen);
          }
        }, true);
      };

      const stop = () => {
        stopped = true;
        if (retryTimer) {
          clearTimeout(retryTimer);
          retryTimer = null;
        }
        if (eventSource) {
          try {
            eventSource.close();
          } catch {
            /* ignore */
          }
          eventSource = null;
        }
        while (cleanups.length > 0) {
          try {
            cleanups.pop()();
          } catch {
            /* ignore */
          }
        }
        try {
          window.__agyPrismInspector?.destroy?.();
        } catch {
          /* ignore */
        }
        try {
          window.__agyPrismPanel?.destroy?.();
        } catch {
          /* ignore */
        }
        try {
          window.__agyPrism?.destroy?.();
        } catch {
          /* ignore */
        }
        document.getElementById(MODAL_ID)?.remove();
        document.getElementById(MODAL_STYLE_ID)?.remove();
        document.querySelectorAll(`script[${SCRIPT_ATTR}]`).forEach((el) => el.remove());
        document.documentElement?.removeAttribute('data-prism-host');
        try {
          delete window.__agyPrismCall;
          delete window.__dshPrismOpenStudio;
          delete window.__dshPrismCloseStudio;
          delete window.__dshPrismToggleStudio;
          delete window.__DSH_WALLPAPER_PRISM__;
        } catch {
          /* ignore */
        }
      };

      return { start, stop };
    }

    exports.name = 'agy-wallpaper-prism-client';
    exports.inject = [];
    exports.apply = function apply(ctx) {
      const controller = createController();
      void controller.start();
      ctx.effect(() => () => controller.stop(), 'agy-wallpaper-prism: browser surface');
    };

    return module.exports;
  },
});
