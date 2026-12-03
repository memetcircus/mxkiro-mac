# Loopback-only, token-authenticated Bridge with id-based prompts and one-time iPhone uploads (pass 3)

Third pass over `security-hardening` (base `03136a1a`, head `873b604`). The branch answers all three Logitech findings: the control port binds `127.0.0.1` only and every request passes a token + `Origin` + `Host` gate before routing, free-text `/prompt?text=` is replaced by Bridge-owned catalog ids, all state-changing routes are POST-only, the WebSocket server and its port are deleted, and the iPhone receiver only answers on a one-time `/u/<token>` path with magic-byte validation, split 10 MB / 50 MB caps, one accepted upload, a 60-second window and a notification that discloses all of it. `873b604` closes the three findings pass 2 raised: the start-up probe is now unauthenticated so a `200` identifies a pre-hardening Bridge (error logged, nothing adopted, nothing spawned) while `401` identifies a hardened one, failed token adoption logs a warning naming the token-file path, and README/INSTALL/CHANGELOG gained an "Upgrading from 1.6 or older" section.

Watch for: a second Bridge launch overwrites and then deletes the running Bridge's `~/.kiro-mx/bridge-token` — `HttpServer.start()` calls `server.listen()` without a listening callback or an `error` handler, so `index.ts` publishes the token file before the `EADDRINUSE` crash and `process.on('exit')` removes it on the way out, silently breaking the Kiro state hooks and the ghost animation they drive (confirmed in code; reachable only when the `scripts/install.sh` `KeepAlive` agent and the plugin-spawned Bridge both run). Second, the foreign-Bridge condition is reported only to the plugin log, so a 1.6 upgrader sees dead buttons with no on-device explanation (confirmed). Third, nothing in the behavioural constraint list has been exercised on hardware: no button press, snippet paste, dial turn, screenshot, screen record or iPhone capture, and the video brand allowlist has only seen a synthetic `isom` header (confirmed from the recorded evidence). None of these three weakens F1, F2 or F3.

**Verdict**: APPROVED

## High-level view

The gate is one choke point. `checkRequest()` runs ahead of all routing in `http-server.ts`: any `Origin` header is 403, any `Host` outside `127.0.0.1:9848` / `localhost:9848` / `[::1]:9848` is 403, a missing or mismatched `X-Kirocan-Token` is 401 via `timingSafeEqual`, and the listener is `server.listen(port, '127.0.0.1')`. A browser cannot reach it (no same-origin path, and a cross-origin POST always carries `Origin`), and a LAN host cannot reach it at all.

Free text is gone from the wire. `prompt-catalog.ts` owns all nineteen prompt and snippet strings, `/prompt` and `/snippet` take `{"id":"..."}` with an 8 KB body cap and a 400 on an unknown id, and every C# action sends a literal id. Even a caller that somehow holds the token can only choose among texts the Bridge already ships, which is what defuses Logitech's second finding.

The secret is a per-launch 32-byte value the plugin mints and hands to the Bridge through `KIROCAN_TOKEN`, republished at `~/.kiro-mx/bridge-token` (0600, removed on exit) for the Kiro hooks and `mcp-entry.ts`. Any process running as the user can read that file and drive the agent; that is the floor of this design, not a defect in it.

The iPhone receiver is the one listener still on `0.0.0.0`, and it has to be. Its exposure is bounded by a 6-character base32 path minted per press, a five-strike shutdown, a single accepted upload, a 60-second life and `isValidImage`/`isValidVideo` checks on every path. The token travels inside a QR code over plain LAN HTTP, so an on-path attacker within that window could use it — inherent to F3's own shape.

What is still open sits outside the gate. A duplicate Bridge launch destroys the token file the hooks depend on, and the 1.6 hand-off now ends in a log line plus manual `launchctl`/`pkill` steps rather than anything the user can see or fix from the console.

Zero-setup holds for a fresh install: no terminal command, no typed token, the hooks expand `$(cat ~/.kiro-mx/bridge-token)` at hook-run time rather than baking a stale value in, and `build-release.sh` packs a 23 MB `.lplug4` at version 1.7. Upgraders from 1.6 may need the documented terminal step, and every iPhone capture now costs a QR scan.

<details>
<summary>Issues (4)</summary>

1. **Duplicate Bridge launch destroys the live token file** — `HttpServer.start()` has no `error` handler on `server.listen()`, so a second instance writes `~/.kiro-mx/bridge-token` with its own token, crashes on `EADDRINUSE`, and removes the file via the `exit` handler; the hooks then 401 and the ghost animation stops tracking state. Bind before publishing: await the `listening` event and exit on `EADDRINUSE` without touching the token file.
2. **Foreign-Bridge condition is log-only** — `StartBridge()` logs `Port 9848 is held by an unauthenticated Bridge` and returns, leaving every button dead with no console-visible reason. Surface it on the LCD (or in a notification) so an upgrader does not have to open the plugin log.
3. **Upgrade from 1.6 needs terminal commands** — README and `docs/INSTALL.md` now instruct `launchctl unload` + `pkill -f mxkiro-bridge`, which breaks the zero-setup promise for existing users. Confirm the marketplace update path actually unloads the 1.6 plugin (and with it its child Bridge), and reduce the section to a fallback if so.
4. **Nothing verified on hardware** — no button, snippet, dial, screenshot, screen-record or iPhone capture has been run on the MX Console, and `isValidVideo()`'s brand allowlist has only been exercised with a synthetic `isom` header, so a real iPhone capture with an unlisted brand would 415 and lose the recording. Run the on-device pass (including the typed 6-character fallback and a real iPhone video) before resubmitting.

</details>

<details>
<summary>Details</summary>

### Token file is published before the port is held

`index.ts` starts the server and then publishes the secret:

```ts
await httpServer.start();
writeTokenFile(bridgeToken);
process.on('exit', () => removeTokenFile());
```

`start()` is `async` in name only — it creates the server, calls `server.listen(this.port, '127.0.0.1')` and returns without waiting for `listening` or attaching an `error` handler. A second Bridge therefore gets as far as `writeTokenFile()` (which `rmSync`es the existing file and rewrites it with the newcomer's token) before the unhandled `EADDRINUSE` kills the process, and the `exit` handler then deletes the file outright. The Bridge that actually owns the port keeps serving with a token no local caller can read any more: the Kiro state hooks and `mcp-entry.ts` both `cat`/`readFileSync` that path on every call, so state notifications 401 and the ghost animation stops following Kiro. The plugin itself is unaffected (it holds the token in memory), which is what makes the failure hard to attribute.

The reachable trigger is `scripts/install.sh`, which installs a `KeepAlive` launch agent: it respawns, clobbers, crashes and deletes on a loop while the plugin-spawned Bridge holds the port. The marketplace path has no launch agent, so this is a dev-install fault, but the blast radius is a silently half-working install.

### What the probe can and cannot tell apart

```csharp
using var probe = BridgeAuth.NewProbeRequest("/health");
using var check = Http.SendAsync(probe).Result;
if (check.StatusCode == HttpStatusCode.Unauthorized) { /* ours: adopt token */ }
if (check.IsSuccessStatusCode) { /* foreign: log error, spawn nothing */ }
```

`401` can only come from a Bridge that runs `checkRequest()` and a 1.6 Bridge answers `/health` with `200` unconditionally, so pass 2's silent-bypass path is closed: the plugin no longer leaves a wildcard-bound unauthenticated helper in charge while its own POSTs 404. The recovery, though, is entirely manual and invisible from the console, and the same `200` branch catches any unrelated service that happens to answer on 9848, with the same dead-button outcome.

### Residual risk carried over from earlier passes

Any process running as the user can read `~/.kiro-mx/bridge-token` and then drive the agent with any catalog id. Inherent to notifying state from shell hooks; 0600 plus per-launch rotation is the limit of this design.

A multipart body is still read under the 50 MB video cap before the part is parsed, so a 50 MB multipart image is buffered before the 10 MB image cap refuses it.

`isValidVideo()` requires an `ftyp` box plus a brand from a fixed list (`qt  `, `isom`, `iso2/4/5/6`, `mp41`, `mp42`, `M4V*`, `avc1`, `mmp4`, `dash`). An unlisted brand is a 415, and because the receiver accepts exactly one upload the capture is lost with no second attempt inside the 60-second window.

The published iCloud "Kiro Record" Shortcut is still the pre-1.7 build with a hardcoded hostname and ignores the URL the QR now supplies; README and `docs/iphone-shortcut-setup.md` carry the caveat and the manual Shortcut-Input steps, but the link itself is a maintainer action that has not happened.

### Test coverage

No automated tests. The evidence is the curl matrix recorded in each commit message, re-run on the head tree. Covered on the control port: 401 missing and invalid token, 403 on `Origin`, 403 on a non-loopback `Host`, 200 on `Host: localhost:9848`, 405 on `GET /cancel` and `GET /state/idle`, 400 on unknown prompt and snippet ids, 404 on an unknown path, `lsof` showing a single `127.0.0.1:9848` listener for the process and nothing on 9847 or 9849, and the token file at 0600 while running and gone after shutdown. Finding 1 was also reproduced live against the author's still-running 1.6 Bridge, which answered an unauthenticated `GET http://10.81.32.50:9848/health` with `200` from the LAN address. The receiver was exercised on 19849: wrong path 404, text body as `image/jpeg` 415, real JPEG 200 followed by connection-refused, five bad paths closing the receiver, `video/mp4` with a synthetic `ftyp/isom` header 200. Builds: `tsc` 0 errors for bridge, shared and logi-plugin, C# `Build succeeded. 0 Warning(s) 0 Error(s)`, bun single-file compile, and `build-release.sh` producing a 23 MB `.lplug4` at version 1.7. The non-zero `npm run build` exit is the missing `build` script in `packages/kiro-power`, which also fails on `origin/main`.

Not tested: every route that drives the IDE with a valid payload — no real prompt or snippet id was posted, and `/screenshot`, `/screen-record`, `/cancel` and `/iphone-camera` were never called with their real verb, deliberately. Not tested at all: the 401-adopt-and-retry path in `BridgeClient.SendAsync` and the poller (only the 401 they key on was confirmed), the foreign-Bridge probe branch, the duplicate-launch case above, button presses on all three pages, snippet paste-without-send, the ghost animation driven by the token-bearing poller, the session-health fire indicator, dial navigation, stop/cancel, screenshot, screen record, and the iPhone photo/video round trip including the QR scan and the typed-token fallback.

</details>

<details>
<summary>File map</summary>

Changed in this pass (`873b604`):

- `KiroMxConsolePlugin/src/KiroMxConsolePlugin.cs` — unauthenticated start-up probe; `401` adopts, `200` logs a foreign/legacy Bridge and spawns nothing; warning when adoption fails
- `KiroMxConsolePlugin/src/Bridge/BridgeAuth.cs` — public `TokenFilePath`, new `NewProbeRequest()`
- `README.md`, `docs/INSTALL.md`, `CHANGELOG.md` — "Upgrading from 1.6 or older" steps

Earlier commits on the branch (reviewed in passes 1-2): `packages/bridge/src/auth.ts`, `prompt-catalog.ts`, `qr-setup.ts` (new); `http-server.ts`, `index.ts`, `photo-receiver.ts`, `shortcut-executor.ts`, `mcp-entry.ts`, `config-manager.ts`; `packages/bridge/src/ws-server.ts` (deleted); `packages/shared/src/constants.ts`; `KiroMxConsolePlugin/src/Bridge/BridgeClient.cs` and every action under `KiroMxConsolePlugin/src/Actions/**`; `LoupedeckPackage.yaml` (1.7); `scripts/install-hooks.sh`, `scripts/setup.ts`, `scripts/install.sh`, `packages/kiro-power/hooks/mx-console.json`; `docs/iphone-shortcut-setup.md`, `.gitignore`, `package.json`, `package-lock.json`.

Full diff: `git -C /Users/akif/Projects/mxkiro/.worktrees/security-hardening diff 03136a1adfba967b25c70acb5c998e0f93188c60...HEAD`

</details>
