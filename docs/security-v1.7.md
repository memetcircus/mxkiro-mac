# Kirocan v1.7 — Security Hardening Report

This is the write-up that accompanies the v1.7 Marketplace resubmission. It maps each finding from
the Logitech Marketplace security review to what shipped, and records how it was verified.

Everything below was checked against the packaged `.lplug4` that a user installs, with the Bridge
spawned by Logi Plugin Service — not only against a Bridge run from source.

## What shipped per Logitech finding

**F1 — loopback bind, per-launch token, Origin/Host rejection, fixed prompt ids, POST**
- Control port 9848 listens on `127.0.0.1` only.
- The C# plugin mints a 32-byte per-launch token and hands it to the Bridge it spawns via `KIROCAN_TOKEN`; the Bridge republishes it at `~/.kiro-mx/bridge-token` (mode 0600, removed on exit) so the Kiro state hooks and `mcp-entry.ts` can authenticate. Comparison is `timingSafeEqual`; missing or wrong token → 401.
- `checkRequest()` in `http-server.ts` runs ahead of all routing: any `Origin` header → 403, any `Host` outside `127.0.0.1:9848` / `localhost:9848` / `[::1]:9848` → 403.
- `prompt-catalog.ts` owns all nineteen prompt and snippet texts. `POST /prompt {"id":...}` and `POST /snippet {"id":...}` resolve against it, bodies capped at 8 KB, unknown id → 400. No endpoint accepts free text.
- Only `GET /health` stays a GET; every state-changing route is POST and answers 405 to a GET.

**F2 — WebSocket server**
Removed outright. `packages/bridge/src/ws-server.ts` deleted, port 9847 constants gone, no listener remains. The shipped plugin never had a WebSocket client (it polls `/health` every 500 ms).

**F3 — one-time tokenized upload URL, single upload, media validation, disclosure**
- Each iPhone Record press mints a fresh 6-character base32 token; the receiver answers only on `POST /u/<token>`, any other path 404s.
- The URL is delivered as a QR code (ECC H, 1024 px) written 0600 inside a 0700 temp dir, opened in Preview, deleted after 30 s. A typed 6-character fallback exists.
- Receiver shuts down after the first valid upload, after 60 s, or after 5 invalid requests.
- Content-Type must be `image/*`, `video/*` or `multipart/form-data` **and** the leading bytes must match a known signature (JPEG, PNG, HEIC/HEIF, MP4/MOV with a known `ftyp` brand), otherwise 415. Caps: 10 MB photo, 50 MB video.
- A macOS notification on every press states that port 9849 opens to the LAN for 60 s and accepts exactly one upload; README, `docs/INSTALL.md` and `docs/iphone-shortcut-setup.md` carry the network-exposure section.

Version metadata is `1.7` in `LoupedeckPackage.yaml`; `scripts/build-release.sh` produces the `.lplug4`.

## Verification

- `npm run build` across all workspaces — 0 errors; `bun build --compile src/index.ts` succeeds.
- `/usr/local/share/dotnet/dotnet build KiroMxConsolePlugin/src/KiroMxConsolePlugin.csproj` — Build succeeded, 0 warnings, 0 errors.
- Live Bridge curl matrix: `/health` without token → 401, with token → 200, with `Origin` → 403, with foreign `Host` → 403, `GET /cancel` → 405, `POST /prompt {"id":"nope"}` → 400.
- `lsof -nP -iTCP:9847 -sTCP:LISTEN` empty; `lsof -nP -iTCP:9848 -sTCP:LISTEN` shows `127.0.0.1:9848` only.
- `~/.kiro-mx/bridge-token` present at mode 600 while running, gone after SIGTERM.
- PhotoReceiver scratch-port cases: wrong path 404, bad bytes 415, real JPEG 200 then listener closed, second upload refused. QR PNG verified 1024×1024 with PNG magic bytes.
- Hook command lines return 200 against a running Bridge; `scripts/install-hooks.sh` and `mx-console.json` parse.

## Known open issues (none weakens F1, F2 or F3)

1. A second Bridge launch overwrites and then deletes the running Bridge's token file (`HttpServer.start()` has no `listening` wait or `EADDRINUSE` handler), silently breaking the Kiro state hooks. Reachable only with the dev `scripts/install.sh` KeepAlive agent plus a plugin-spawned Bridge.
2. ~~The foreign/pre-1.7 Bridge condition is reported only to the plugin log, so a 1.6 upgrader sees dead buttons with no on-device explanation.~~ **Resolved in 1.7.1**: every key shows "Old bridge / Press to fix" and Logi Options+ shows a plugin error with a support link. See the upgrade test matrix below.
3. ~~Upgrading from 1.6 may require a manual `launchctl unload` + `pkill` terminal step.~~ **Resolved in 1.7.1**: a key press opens a "Replace Old Bridge" dialog and, after a yes, the plugin boots out `com.mxkiro.bridge`, moves its plist to `~/.kiro-mx/disabled-launch-agents/`, stops the old Bridge and starts its own without a reload. The old `pkill -f mxkiro-bridge` advice never matched the 1.6 Bridge, which runs as `tsx src/index.ts`.

## Hardware verification

The control-port and receiver checks above are reproducible from a terminal. The rest needs the
physical device, and was performed on an MX Creative Keypad with the packaged plugin installed:
prompt buttons, snippet paste without send, the session dial, screenshot, screen record, the
iPhone photo and video round trip through the QR code, the ghost animation driven by the
token-authenticated `/health` poll, and the physical stop button. All passed.

## Upgrade from 1.6 (v1.7.1) — test matrix

Logitech's functional QA found that the v1.7 hardware pass above was done on a clean install only. These
cases cover installing 1.7.1 over a 1.6 install whose standalone Bridge launch agent `com.mxkiro.bridge`
is loaded and running. Cases marked *pending* need the physical device and an on-screen click, and are
filled in by the hardware upgrade run.

| Case | Setup and action | Expected | Result |
|------|------------------|----------|--------|
| U1 | 1.6 agent loaded (`*:9848`, `*:9847`, `/health` 200 without token). Install 1.7.1, restart Logi Plugin Service. Press a key | Plugin log shows one unauthenticated `/health` probe and then `Request … not sent`. No request reaches the old Bridge, so there are no 404s. Keys show "Old bridge / Press to fix" and Logi Options+ shows the plugin error | Pending hardware verification |
| U2 | From U1, press a key and click **Not Now** | Keys stay blocked. No new dialog over ≥ 60 s of polling. Old agent and process untouched | Pending hardware verification |
| U3 | Press a key and click **Replace Old Bridge** | `launchctl print gui/<uid>/com.mxkiro.bridge` exits 113 and the label is absent from `launchctl list`. The plist is in `~/.kiro-mx/disabled-launch-agents/`, the old processes are gone, and the own Bridge is on `127.0.0.1:9848` without a plugin reload. Nothing listens on 9847 | Pending hardware verification |
| U4 | From U1 or U2, stop the old Bridge outside Kirocan (agent booted out) | Own Bridge starts within ~2 s, keys return to normal, no reload | Pending hardware verification |
| U5 | Throughout U1–U4 | PhantomDeck's node process and its 9948 listener keep the same PID | Pending hardware verification |
| U6 | v1.7 control-port matrix against the Bridge binary extracted from the 1.7.1 `.lplug4` | No/invalid token 401, `Origin` 403, foreign `Host` 403, GET on `/prompt` and `/session/new` 405, unknown prompt id 400, free-text body 400, single listener `127.0.0.1:9848`, nothing on 9847 | Passed |
| U7 | Orphaned 1.6 embedded Bridge (Logi Plugin Service quit without unloading the plugin) | Identified by its executable path `…/Plugins/KiroMxConsole/bin/mxkiro-bridge` and a parent that is not the plugin, then handled like U1–U3 | Covered by code path; hardware optional, pending |
