# Kirocan v1.7 Security Hardening — Resubmission Report

Task: `task-mxkiro-security-hardening`
Branch: `security-hardening` → merged into `main` at `873b60409c2e564c0debe5dda870ee13193c9aa5`
Rebase onto `main` (`03136a1a`): nothing to replay, the branch already contained main's tip; `git merge --ff-only` fast-forwarded `main` from `03136a1a` to `873b604` with no conflicts.
Review verdict: APPROVED (pass 3, see `review.md`).
Marketplace submission copy: `docs/marketplace-v1.7-submission.md` (untracked by design — `.gitignore` excludes internal submission docs; it lives in the worktree at `.worktrees/security-hardening/docs/`).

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

## Verification already run on this commit

- `npm run build` across all workspaces — 0 errors; `bun build --compile src/index.ts` succeeds.
- `/usr/local/share/dotnet/dotnet build KiroMxConsolePlugin/src/KiroMxConsolePlugin.csproj` — Build succeeded, 0 warnings, 0 errors.
- Live Bridge curl matrix: `/health` without token → 401, with token → 200, with `Origin` → 403, with foreign `Host` → 403, `GET /cancel` → 405, `POST /prompt {"id":"nope"}` → 400.
- `lsof -nP -iTCP:9847 -sTCP:LISTEN` empty; `lsof -nP -iTCP:9848 -sTCP:LISTEN` shows `127.0.0.1:9848` only.
- `~/.kiro-mx/bridge-token` present at mode 600 while running, gone after SIGTERM.
- PhotoReceiver scratch-port cases: wrong path 404, bad bytes 415, real JPEG 200 then listener closed, second upload refused. QR PNG verified 1024×1024 with PNG magic bytes.
- Hook command lines return 200 against a running Bridge; `scripts/install-hooks.sh` and `mx-console.json` parse.

## Known open issues (from `review.md`, none weakens F1/F2/F3)

1. A second Bridge launch overwrites and then deletes the running Bridge's token file (`HttpServer.start()` has no `listening` wait or `EADDRINUSE` handler), silently breaking the Kiro state hooks. Reachable only with the dev `scripts/install.sh` KeepAlive agent plus a plugin-spawned Bridge.
2. The foreign/pre-1.7 Bridge condition is reported only to the plugin log, so a 1.6 upgrader sees dead buttons with no on-device explanation.
3. Upgrading from 1.6 may require the documented `launchctl unload` + `pkill -f mxkiro-bridge` terminal step.

## Manual hardware tests the user must perform

Nothing in the behavioural constraint list has been exercised on the MX Creative Console; all evidence so far is code-level and curl-level. Before resubmitting, run on-device:

1. **Button press** — press a prompt button and confirm the text arrives in the active Kiro chat and is submitted.
2. **Snippet paste** — press a snippet button and confirm the text is pasted into the chat input *without* Enter.
3. **Dial turn** — rotate the session dial past the 18-notch threshold in both directions and confirm session tabs switch.
4. **Screenshot** — press Screen Capture, select an area, confirm the file attaches to the chat input.
5. **Screen Record** — record a clip and confirm it reaches the chat input.
6. **iPhone photo capture** — scan the QR code, take a photo, confirm it pastes into chat; then repeat once using the typed 6-character fallback instead of the QR scan.
7. **Real iPhone video** — record an actual iPhone video (not a synthetic file) and confirm it uploads and frame-extracts. `isValidVideo()`'s `ftyp` brand allowlist has only been exercised with a synthetic `isom` header, so an unlisted real-device brand would 415 and lose the recording.
8. **Ghost animation state sync** — with the hooks installed, confirm the ghost animation starts on prompt submit and stops on agent stop (this exercises the 0600 token file path), and that the physical Stop button cancels generation.
