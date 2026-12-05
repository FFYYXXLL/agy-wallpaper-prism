# DeepSeek Harness (DSH) Plugin Adaptation (`agy-wallpaper-prism`)

This fork adapts `agy-wallpaper-prism` into a native **DeepSeek Harness (`dsh` `0.2.x`)** plugin (Desktop & Web, Linux Wayland CSD / macOS / Windows) with **zero CDP** and **zero agent tokens**.

## Architecture

| Layer | File | Role |
|---|---|---|
| Bundle Manifest | `cordis.patch.yml`, `package.json` | Declares `dsh.bundle.patch`, `main: dsh/index.mjs`, `exports["./client"]: ./dsh/client.js`, and `icon: ./assets/logo.svg`. |
| Host Plugin | `dsh/index.mjs` | Cordis plugin (`inject = ['webServer']`) running the Wallpaper Prism engine inside the DSH Host process (data dir `~/.dsh/wallpaper-prism`, overridable via `DSH_PRISM_DATA_DIR`), mounting all routes under `/wallpaper-prism/*` and an unref'd loopback server for media streaming & browser popout. |
| Browser Client | `dsh/client.js` | Registered via `window.__ModuleLoader__`; loads same-origin `/wallpaper-prism/host/<capToken>/{stage,panel,inspector}.js`, opens a persistent host SSE channel, mounts the in-app **Prism Studio Modal** (`Ctrl+Alt+P`), and coordinates Live Host Region Picking directly over the DSH DOM. |
| DSH 0.2.x DOM & Linux Adaptation | `src/host/{wallpaper,panel,inspector}-inject.js`, `src/engine/{scanner,store}.mjs` | Maps all 12 Prism regions and `--dsw-*` tokens onto DSH Desktop (`body[data-ds-dark-theme]`, Linux Wayland CSD `html[data-platform="linux"]`, `[data-composer-card]` `::before` backdrop carrier, DockKit right sidebar, settings/menu contrast floor); deduplicates Linux Steam symlink roots (`~/.steam/steam -> ~/.local/share/Steam`). |

## Shortcuts & Controls

- **`Ctrl + Alt + W`**: Toggle the in-host Quick Prism Popover (also accessible via the composer toolbar `Prism` pill or floating corner orb).
- **`Ctrl + Alt + P`**: Toggle the full in-app **Wallpaper Prism Studio** modal (or click the open-studio icon in Quick Prism Popover).
- **`Ctrl + Alt + Shift + R`** (or `4× Esc`): Panic restore — disable the skin immediately and return to native DSH surfaces.

## Verification

```bash
npm run build
npm run test:dsh
```
