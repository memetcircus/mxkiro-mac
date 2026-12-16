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
- Each iPhone Record press mints a fresh 6-character base32 token (16 characters since 1.8.1); the receiver answers only on `POST /u/<token>`, any other path 404s.
- The URL is delivered as a QR code (ECC H, 1024 px) written 0600 inside a 0700 temp dir, opened in Preview, deleted after 30 s. A typed 6-character fallback exists (16 characters since 1.8.1).
- Receiver shuts down after the first valid upload, after 60 s, or after 5 invalid requests.
- Content-Type must be `image/*`, `video/*` or `multipart/form-data` **and** the leading bytes must match a known signature (JPEG, PNG, HEIC/HEIF, MP4/MOV with a known `ftyp` brand), otherwise 415. Caps: 10 MB photo, 50 MB video.
- A macOS notification on every press states that port 9849 opens to the LAN for 60 s and accepts exactly one upload (since 1.8.1: on the active network's address only, with the full URL, and every upload needs a confirmation on the Mac; see the 1.8.1 section); README, `docs/INSTALL.md` and `docs/iphone-shortcut-setup.md` carry the network-exposure section.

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
is loaded and running. Results are from the hardware upgrade run on 2026-12-04 (MX Creative Console, macOS).

| Case | Setup and action | Expected | Result |
|------|------------------|----------|--------|
| U1 | 1.6 agent loaded (`*:9848`, `*:9847`, `/health` 200 without token). Install 1.7.1, restart Logi Plugin Service. Press a key | Plugin log shows one unauthenticated `/health` probe and then `Request … not sent`. No request reaches the old Bridge, so there are no 404s. Keys show "Old bridge / Press to fix" and Logi Options+ shows the plugin error | Passed. 1.7.1 loaded at 16:12:12 and logged `Legacy bridge check: listeners [7748=Tsx (/private/tmp/mxkiro-v1.6/packages/bridge)] … loaded=True, ours=True` → `OldBridgeDetected`. The user saw the Options+ message "An old Kirocan bridge … is blocking this version. Press any Kirocan key to replace it." A 0.2 s `lsof` sampler on 9848 recorded one connection from the plugin, the load-time probe, and none after it. A Screenshot press logged `Request /screenshot not sent`. The old Bridge log has no request lines and there were no 404s |
| U2 | From U1, press a key and click **Not Now** | Keys stay blocked. No new dialog over ≥ 60 s of polling. Old agent and process untouched | Passed. 16:15:02 `dialog closed: exit 1` → `Declined (Kirocan is blocked: the old bridge (1.6 or earlier) was kept …)`. No dialog and no log line until the next deliberate press at 16:20:22, 5 min 20 s later. No new connection to 9848, old PID 7748 and agent PID 7733 unchanged |
| U3 | Press a key and click **Replace Old Bridge** | `launchctl print gui/<uid>/com.mxkiro.bridge` exits 113 and the label is absent from `launchctl list`. The plist is in `~/.kiro-mx/disabled-launch-agents/`, the old processes are gone, and the own Bridge is on `127.0.0.1:9848` without a plugin reload. Nothing listens on 9847 | Passed on the second run, after a fix (see the note below). 16:28:02 `answer "Replace Old Bridge"` → `launchctl bootout gui/501/com.mxkiro.bridge exited 0` → `Moved ~/Library/LaunchAgents/com.mxkiro.bridge.plist to ~/.kiro-mx/disabled-launch-agents/com.mxkiro.bridge.plist` (SHA-256 unchanged) → `Bridge started (PID: 87003)` → `Ready` at 16:28:03, without a reload. Afterwards `launchctl print` exits 113, the label is absent from `launchctl list`, and no `npm exec tsx` / tsx / node `src/index.ts` process is left. The only listener is the packaged `…/Plugins/KiroMxConsole/bin/mxkiro-bridge` on `127.0.0.1:9848`, nothing is on 9847, and `~/.kiro-mx/bridge-token` is back with mode 0600. The next Screenshot press opened the macOS crosshair |
| U4 | From U1 or U2, stop the old Bridge outside Kirocan (agent booted out) | Own Bridge starts within ~2 s, keys return to normal, no reload | Passed (first run). The agent was booted out, but the plugin went to `ReplaceFailed` (see the note). The 2 s port check then logged `Port 9848 is free, starting own bridge` → `Bridge started (PID: 58401)` → `Ready` at 16:20:31, about 1 s later, without a reload, and Screenshot worked |
| U5 | Throughout U1–U4 | PhantomDeck's node process and its 9948 listener keep the same PID | Passed. PhantomDeck node PID 40846 (started Nov 27) and its listeners are unchanged in every `lsof` snapshot. On this machine its bridge listens on `127.0.0.1:9958`, and nothing listens on 9948. Only 9848 listeners are ever examined |
| U6 | v1.7 control-port matrix against the Bridge binary extracted from the 1.7.1 `.lplug4` | No/invalid token 401, `Origin` 403, foreign `Host` 403, GET on `/prompt` and `/session/new` 405, unknown prompt id 400, free-text body 400, single listener `127.0.0.1:9848`, nothing on 9847 | Passed, and re-run on the rebuilt package after the fix: 401/401, 403, 403, 405/405, 400, 400, single listener `127.0.0.1:9848`, nothing on 9847 |
| U7 | Orphaned 1.6 embedded Bridge (Logi Plugin Service quit without unloading the plugin) | Identified by its executable path `…/Plugins/KiroMxConsole/bin/mxkiro-bridge` and a parent that is not the plugin, then handled like U1–U3 | Covered by the code path only. Not run on hardware |


Test setup for U1–U5: a 1.6 Bridge built from commit `03136a1` in a temporary worktree, run by a test launch agent with the
installer's label and shape (`com.mxkiro.bridge`, `<nvm>/bin/npx tsx src/index.ts`, `RunAtLoad`/`KeepAlive`). The 1.6
plugin (also built from `03136a1`) was loaded ("Bridge already running, skipping spawn"). Then the 1.7.1 `.lplug4`
was installed over it through Logi Options+. The repo's own agent could not be used, because its working directory now
holds 1.7 source.

Defect found and fixed during this run: on the first replace, `launchctl bootout` exited 0, but `launchctl print` still
reported the job about 30 ms later, because launchd removes the job asynchronously. The plugin reported `ReplaceFailed`
and did not move the plist, so the 1.6 agent would have loaded again at next login. `LegacyBridge.Replace` now waits up
to 10 s for the job to go away before it moves the plist. The second run (U3) passed.

## Kirocan 1.8 (Christmas Edition) — test matrix

1.8 is the first release after the 1.7.1 upgrade work and the first that ships the sprite tiles. The Bridge
change in 1.8 is the removal of the `defaults write com.apple.screencapture show-thumbnail` call; the control
port code is unchanged. Results are filled in by the art and hardware runs.

Hardware-run package (co-bind detection, turn detection, universal Bridge, start-failure state): `Kirocan-for-Mac.lplug4` 1.8, 55,100,106 bytes, SHA-256
`7956b141d3509690405248a64557b1467bb3bc9231d1557991424bbc5c127157`; six sprite sets of 270 tiles, 28 key faces,
`metadata/DefaultIconTemplate.ict`. Packaged Bridge `bin/mxkiro-bridge` universal (x86_64 baseline, arm64), SHA-256
`29c4c97db426aaa5e362b375171a5114310424b8a465ae3b5e81b464f2317a12`. Earlier 1.8 builds: the art-run package
(`fbc69ae9…1ec1`) showed a label strip on the device, see the note below the table; `e0102dcd…8efd` (arm64-only
Bridge, `1eaa05d4…7ee3`) failed on the Intel Mac, see C11.

| Case | Setup and action | Expected | Result |
|------|------------------|----------|--------|
| C1 | Second Mac or second macOS account without `~/Projects/mxkiro`. Install the 1.8 `.lplug4` through Logi Options+, press a prompt key | The ghost walks. `KiroMxConsole.log` shows `Found sprites at: …/Plugins/KiroMxConsole/sprites/tiles/ghost-walk-christmas` (and the other five sets), none under `Projects/mxkiro` | Passed on orion-2 (Intel MacBook Pro, no repo), 10 Dec: the plugin log showed all six sets and `Christmas key faces … (28)` loaded from inside `…/Plugins/KiroMxConsole/`, none under `Projects/mxkiro`; the ghost walked with hat and snow |
| C2 | Same install, page 1 and page 3 assigned in README order, during 1 Dec – 6 Jan | Hat and snow walk across all 9 keys with aligned tiles; snow falls downward throughout, also when the ghost turns around and at the loop point | Previews from the packaged tiles (art run): hat on all three ghosts, snow falls downward in every frame including the 14→15 turn and 29→0, no seams. Device, main Mac, package `5e5d1cb8…`: the ghost on page 3 fills the keys and joins across the 3x3 grid, hat and face across the centre tiles, snow on every tile, no label strips |
| C3 | Main Mac, long session (worried, then fire) | Worried and fire ghosts also wear the hat with snow; switches happen at the start of a walk loop as before | Pending |
| C4 | `dotnet run --project scripts/verify-season` | 30 Nov 23:59:59 normal, 1 Dec 00:00 Christmas, 6 Jan 23:59:59 Christmas, 7 Jan 00:00 normal, for every health level and for the key faces of pages 1–3; one redraw event at each window edge and none in between | Passed in the build loop (all six dates, four levels); key faces and redraw events passed in the label loop |
| C5 | v1.7 control-port matrix against the Bridge binary in the 1.8 package | No/invalid token 401, `Origin` 403, foreign `Host` 403, GET on `/prompt` and `/session/new` 405, unknown prompt id 400, free-text body 400, single listener `127.0.0.1:9848`, nothing on 9847 | Per architecture, on a scratch-port build of the same source (port 19848, scratch HOME; the user's Bridge holds 9848): x86_64 and arm64 both 401/401, 200 with the token, Origin 403, foreign Host 403, GET `/prompt` and `/session/new` 405, unknown id 400, free text 400, single listener `127.0.0.1:19848`, nothing on 9847, token file 0600. The packaged universal binary's slices both start and stop with EADDRINUSE on 9848. On port against the installed universal Bridge (`29c4c97d…`, PID 86676) from `7956b141…`, 11 Dec: no/invalid token 401/401, valid 200, `Origin` 403, foreign `Host` 403, GET `/prompt` and `/session/new` 405/405, unknown id 400, free text 400, single listener `127.0.0.1:9848`, nothing on 9847, LAN and `[::1]` refused |
| C6 | U1–U3 re-run with 1.8 over the 1.6 test setup | Same results as U1–U3 above | Passed with `7956b141…` (11 Dec), Logitech order (1.6 agent first, then Logi Plugin Service relaunched; Kirocan's Bridge stopped by its exact path) and no Automation permission. U1: `Legacy bridge check: listeners [75059=Tsx (/private/tmp/mxkiro-v1.6/packages/bridge)] … port probe, ours=True` → OldBridgeDetected, keys blocked (Logi warning icon), Options+ message with the network sentence. U2: 10:38:14 `dialog closed: exit 1` → Declined; no dialog over 60 s, `node 75059 *:9848` and agent (print 0) untouched. U3: 10:39:34 `answer "Replace Old Bridge"` → Replacing → `launchctl bootout gui/501/com.mxkiro.bridge exited 0` → `Moved … to ~/.kiro-mx/disabled-launch-agents/com.mxkiro.bridge.20261211-103935.plist` → `Bridge started (PID: 86676)` → Ready, no reload. Afterwards only `mxkiro-br 86676 127.0.0.1:9848`, nothing on 9847, 127.0.0.1 401, `[::1]` and LAN `10.35.36.194` refused, agent print 113, plist gone from LaunchAgents, no tsx, PhantomDeck 40846; Explain walks, Screenshot works |
| C7 | Screenshot press on a Mac with the floating thumbnail on (`defaults read com.apple.screencapture show-thumbnail` absent or 1) | The image attaches to the Kiro chat input after about 5 s; `show-thumbnail` is not written by Kirocan | Pending |
| C8 | Same install as C1, during 1 Dec – 6 Jan, Bridge idle | Each action with a face in the package (the build prints the list) shows that image, lettering readable on the LCD; every other key shows its usual Logi label. Pressing a page 1 or page 3 key replaces the faces with the walking ghost, and they come back when it stops. Saved key assignments are intact. `KiroMxConsole.log` shows `Found Christmas key faces at: …/Plugins/KiroMxConsole/sprites/keys/christmas (N)` | Passed on the main Mac with package `5e5d1cb8…` (9 Dec, icon template): the Christmas faces fill the keys with no Logi label strip. Second Mac pending |
| C9 | Main Mac during U1 (old 1.6 Bridge holding the port) | Keys show "Old bridge / Press to fix", not a Christmas face | Main Mac, Logitech order, `7956b141…` (11 Dec): keys blocked; Options+ shows "An old Kirocan bridge (1.6 or earlier) is blocking this version. It can be reached from your network without a password. Press any Kirocan key to replace it." with How to fix. On the device the keys show Logi Plugin Service's orange warning triangle, not the plugin's text face: LPS swaps in its own image for a plugin in error status (ApplicationProfileImages: plugin status check sets the unknown-image flag). Same mechanism in 1.7.1, which also used PluginStatus.Error for this state; not new in 1.8. Still UI-visible on the keys and in Options+ |
| C10 | Same install, ghost walking on page 1 and page 3 | Each tile shows its usual label faintly over the ghost, readable on purple and on the white body, Stop findable at tile 5; no box, seams invisible; idle faces have no extra text | Previews at 116 px (30/45/60 %): readable at 45 % with the outline. Passed on the main Mac at the default 45 % (package `e31d99ee…`, 9 Dec): labels faint but readable on the device |
| C11 | Intel Mac without the repo (MacBook Pro, i9-9880H, `orion-2`). Install the 1.8 `.lplug4`, press Explain and Be Honest | `Bridge started (PID …)`, one `mxkiro-bridge` process (x86_64) on `127.0.0.1:9848`, `~/.kiro-mx/bridge-token` 0600, the ghost walks and Be Honest pastes | Failed with `e0102dcd…`: `Failed to start bridge: … Bad CPU type in executable`, then `Bridge state: Ready` with dead keys (also in an older 1970-dated entry, so earlier versions failed the same way). The Bridge had been arm64-only since v1.3. Fixed with the universal Bridge; on the build Mac both slices run (`arch -x86_64` under Rosetta and `arch -arm64`) and pass the control-port matrix on a scratch port. Intel retest with `ed76f571…` (10 Dec, orion-2, i9-9880H): passed, one `…/Plugins/KiroMxConsole/bin/mxkiro-bridge` (PID 15032) on `127.0.0.1:9848`, token 0600, `lipo -archs` x86_64 arm64, `Bridge started` → Ready, no `Bad CPU type`, snippets and buttons work. Passed with the shipping package `96e1f118…` (10 Dec, orion-2): installed Bridge `29c4c97d…`, `lipo -archs` x86_64 arm64, `xattr` empty, single `mxkiro-br` on `127.0.0.1:9848`, nothing on 9847, Be Honest pastes, the ghost walks |
| C12 | Own Bridge cannot start, or exits by itself | Every key shows "Bridge failed / Press to retry", Options+ shows the error with the reason, no request is sent, a press retries at most once every 5 s | Passed offline (bridge-fail-harness on the built DLL, 11/11, including a real spawn of a Mach-O with an unknown CPU type giving "Bad CPU type in executable"). On orion-2 with `ed76f571…`: `kill` → `Own bridge exited … exit code 0` → StartFailed, a key press → Starting → `Bridge started` → Ready in 0.3 s. Defect found: the reason showed the last stdout line ("📝 Snippet appended to Kiro chat") and said "could not start"; fixed in `a7b7d39` ("stopped unexpectedly", stderr "error" lines only). Passed on orion-2 with `96e1f118…`: `kill` → `Own bridge stopped unexpectedly: exit code 0` → `StartFailed (The Kirocan bridge stopped unexpectedly (exit code 0). Press any Kirocan key to restart it.)` → `Request /screenshot not sent: bridge state is StartFailed` → `Starting` → `Bridge started (PID 19546)` → `Ready` in 0.27 s; no stdout text in the reason, no `Bad CPU` |
| C13 | Mac without Kiro hooks (`~/.kiro/hooks` absent), Kiro IDE 1.6.42. Type a prompt in Kiro chat; press Explain; press Stop during an answer; quit Kiro mid-answer. Main Mac with hooks: "hi" and a long prompt | Ghost starts within ~3 s of a typed prompt and stops within ~3 s of the answer; after Explain it stops at the answer's end, not after 2 min; Stop ends it and it does not restart. Bridge log: `Kiro turn started (session file)` / `Kiro turn ended (session file)`, no `Auto-idle fallback`, no `No Kiro turn records`; quitting Kiro mid-answer ends the ghost within 2 min (`Auto-idle fallback`). With hooks: one `idle → working` per turn, no file-driven restart after `Kiro hook → idle`, `messageCount` +1 per turn | Before the fix (orion-2, `01e4bdc0…`): Explain walked until the 2-minute fallback, a typed prompt did nothing. Fixed in `8cc45f9`; review B1 (no fallback for file-driven turns) and Q1 (hook priority per turn) fixed in `c9c6d06`; turn-harness 37/37 incl. 720 real local session files. orion-2 without hooks, `96e1f118…`: `Kiro turn detection from session files: ON`, a typed prompt → `Kiro turn started (session file) → working` (12:41:10Z) → `Kiro turn ended (session file) → idle` (12:41:22Z), ghost started and stopped on the keys. Explain stopping at the answer's end and Stop mid-answer were observed by the user on the previous build `4bc0542a…` (same code path, without the fallback). Quit-Kiro-mid-answer: covered by turn-harness (a turn without a pause goes idle at 2 min) and the c9c6d06 review, not observed on the device (with Kiro quit the console leaves the Kiro profile, so the ghost cannot be seen). Main Mac with hooks pending |
| C14 | Reverse order (main Mac): 1.8 running with its Bridge on `127.0.0.1:9848`, then the 1.6 test agent is bootstrapped | Within 30 s (or at the next key press) the keys show "Old bridge / Press to fix" and the log says `A Kirocan 1.6 bridge is listening next to this one`; no request goes to the 1.6 Bridge; Replace stops only the 1.6 Bridge and the agent, our Bridge keeps its PID, keys back to normal without a reload | Found in hardware run B1 with `96e1f118…` (10 Dec): both listened on 9848 (ours 127.0.0.1, 1.6 `*`), the plugin stayed Ready. Fixed in `2cec768` and `d7b937e` (also a 1.6-source launch agent, loaded or plist present); coexist-harness 15/15 with real processes (loopback-only fake 1.6 listener, scratch HOME for the agent cases). Passed on the main Mac with `70d9ee20…` (10 Dec): own `mxkiro-br 60107` on 127.0.0.1, 1.6 `node 62855` on `*:9848`/`*:9847`; the periodic check, before any key press, logged `Legacy bridge check: listeners [62855=Tsx (/private/tmp/mxkiro-v1.6/packages/bridge)] … loaded=True` → `A Kirocan 1.6 bridge is listening next to this one` → `OldBridgeDetected`. Replace: `bootout … exited 0` (launchd ended the 1.6 process, so no SIGTERM was needed) → `Moved … com.mxkiro.bridge.20261210-165941.plist` → `Bridge already running, adopted its token` → `Ready`, PID 60107 unchanged, no new `Bridge started`. Defect: the first consent dialog opened behind other windows, gave up after 120 s and was logged as Declined; fixed in `a8c5036` and `4905239` (dialog via System Events only when that permission already exists, checked without a prompt; 180 s Apple-event timeout, no second dialog; no answer → ask again; network text only for a non-loopback listener) |
| C15 | After C14 and after U3 | `curl http://<LAN IP>:9848/health` refused, `curl http://[::1]:9848/health` refused, nothing on 9847, `127.0.0.1:9848` answers 401 (our Bridge) | B1 with `96e1f118…`: LAN IP and `[::1]` answered 200 from the 1.6 Bridge. Passed after C14 with `70d9ee20…`: only `mxkiro-br 60107 127.0.0.1:9848`, nothing on 9847, 127.0.0.1 401, `[::1]` 000, LAN `10.35.36.194` 000, agent print exit 113. After U3 (Logitech order, `7956b141…`): same, only `mxkiro-br 86676 127.0.0.1:9848`, `[::1]` and LAN refused, nothing on 9847 |
| C16 | Logitech order with no Automation permission for Logi Plugin Service (`tccutil reset AppleEvents com.logi.pluginservice`); press a key, leave the dialog 120 s | No macOS permission prompt; the consent dialog in front; it closes after 120 s, no second dialog; keys stay blocked; next press asks again | Passed on the main Mac with `7956b141…` (11 Dec): no prompt, dialog in front, text includes "It can be reached from your network without a password." Log: `Automation permission for System Events (no prompt): -1744` → `dialog closed: exit 0, answer "GAVE_UP"` (10:27:03 → 10:29:05, 122 s) → `dialog got no answer; the next key press asks again` → `OldBridgeDetected`, no Declined. Outcome: the plain dialog is frontmost without the permission, so 1.8 ships with the no-prompt rule |

Defect found on the device and fixed (9 Dec): with the art-run package every Kirocan image, Christmas face and ghost tile alike,
filled only the upper ~70 % of the key, with Logi's text label in a strip below it, so the 3x3 ghost was split by label strips.
Logi Plugin Service 6.4.3 draws a plugin image together with a non-empty display name through the icon template (image
x15 y0 70x70, text y70 h30). It hides the text and makes the image full-screen only for the Loupedeck CT family. 1.7.1 had the same
code path. A first fix (`1cb8599`, empty display name while the key has an image) did not work and was reverted (`b81deca`):
PluginApi treats an empty name as no name and Logi falls back to the constructor name, so the strip stayed. 1.8 now ships
`metadata/DefaultIconTemplate.ict` (documented, SDK "Icon Templates", plugin level): image item at 0,0,100,100, text item
hidden. `GetPluginImageBitmap` takes the plugin template whenever the key has an image and a name, sets the live image and
the name into it, and `ActionIconBuilder` skips invisible items, so the live image fills the key without text. Text-only keys
go through `GetTextBitmap`, which does not use the template.

Second finding from the same run: any edit of a Kirocan key in Options+ "Edit icon", including **Reset icon to default**
(with or without Apply to Multiple), saves `…/Profiles/<GUID>/ActionIcons/$KiroMxConsole___<action>.ict` with a frozen copy
of the key image at that moment. Options+ draws that copy instead of the plugin's live image, so the ghost stops walking on that
key and a Christmas face would stay after 6 January. On 9 Dec, Text off + icon-only on Screen Capture wrote one such file and a
reset then wrote 27 (default layout, image x18 y0 65x65 with the label visible). The only remedy found is to delete the
`$KiroMxConsole___…ict` files (backed up to `~/.kiro-mx/frozen-icon-backup-20261209-163231/`) and restart Logi Plugin Service; none
was recreated afterwards. README "Known Limitations" documents this.

Known limitation, tracked for January (not a 1.8 regression): while the ghost walks, keys on pages 1 and 3
still accept presses (`AnimatedPromptCommand.RunCommand` and the page 1 actions do not check
`GhostAnimationManager.IsRunning`). Since `0c12ee9` each walking tile shows its label faintly (white at 45 %, soft dark
outline), so Stop and the other keys can be found under the ghost.
## Kirocan 1.8.1 — answers to the security review of 1.7.1
Logitech's security review of 1.7.1 reported one medium and three low findings. 1.8.1 follows 1.8 (Christmas
Edition) and changes only what is described here. The control port, the prompt-id catalog, the old-Bridge
replacement and the turn detection are unchanged from 1.8. Logitech accepted the plans for #1 and #2 below
before they were built.
**Low — the Bridge executable is ad-hoc signed only.** Fixed in 1.8.1. Logitech confirmed that Developer ID
signing is not required for the listing, because the Marketplace package signature and its per-file SHA-256 cover
`bin/mxkiro-bridge` at install and at every plugin load. 1.8.1 follows their recommendation anyway:
- The universal Bridge (x86_64 + arm64) is signed with **Developer ID Application: Mehmet Akif Acar (9C98832Q99)**,
  identifier `dev.kirocan.mxkiro-bridge`, hardened runtime (`flags=0x10000(runtime)`) and a secure timestamp. The
  only entitlements are `com.apple.security.cs.allow-jit` and `com.apple.security.cs.allow-unsigned-executable-memory`
  (`scripts/mxkiro-bridge.entitlements`), which bun's JavaScriptCore needs. Both slices passed the control-port
  matrix with the runtime on (S4, S9).
- It is **notarized by Apple**: submission `bddb5c27-4626-4133-aca9-52b6a2e27679`, status Accepted, "Ready for
  distribution", no issues. The ticket lists both slices with cdhashes `accc15a2…` (x86_64) and `99a5dcb6…`
  (arm64), which match the binary inside the shipped `.lplug4`. A bare Mach-O cannot be stapled, so macOS looks
  the ticket up online.
- The plugin embeds the SHA-256 of the signed Bridge (assembly metadata `BridgeSha256`, written by the
  `EmbedBridgeSha256` build target) and `BridgeIntegrity.Check()` hashes the file right before `Process.Start`.
  On a mismatch, a missing fingerprint or a read error the Bridge is not started, and the keys show the existing
  StartFailed state ("Bridge failed / Press to retry") with the reason in Options+, e.g. "the bridge program does
  not match this plugin build". `scripts/build-release.sh` fails unless the DLL embeds the hash of the Bridge next
  to it, in the Release output and again in the packed `.lplug4`.
- Signing and notarization are driven by the environment only (`KIROCAN_SIGN_IDENTITY`, `KIROCAN_NOTARY_PROFILE`,
  a keychain profile made with `xcrun notarytool store-credentials`). No secret is in the repository. Without those
  variables the build falls back to ad hoc with the hardened runtime.
**Medium — the iPhone camera action opens an HTTP listener on all interfaces.** Fixed in 1.8.1, with the Mac
confirmation as the main protection, as agreed with Logitech:
- Bind: the receiver listens only on the IPv4 address of the active interface (the one on the default route,
  `route -n get default`; when that is a `utun`, `bridge`, `awdl`, `llw` or `lo` interface or has no IPv4, the
  first `en*` interface with a non-internal IPv4), only for the 60 s window. The QR code and the notification carry
  `http://<mac-ip>:9849/u/<token>`. Loopback and every other interface are refused.
- Confirmation: after one valid upload the listener closes at once, whatever the user answers. Before anything
  reaches Kiro, a "Kirocan iPhone Upload" dialog shows the sender's IP address, Photo or Video, the size, and a
  256 px preview (an `.icns` made with `sips` from the photo or from the first extracted video frame; "Preview not
  available" with the caution icon when `sips` fails). Discard is the default and the cancel button; Discard,
  Escape, the 60 s give-up and any error delete the file, the extracted frames and the preview at once, and nothing
  is pasted. Only "Paste into Kiro" continues to the paste. All dynamic text in the dialog is quoted by
  `appleScriptString()`. While the dialog is open a second press gets "already listening".
- Bringing the dialog to the front: the plugin runs its no-prompt Automation check (the same one as the 1.8 consent
  dialog) on the key press and asks for `POST /iphone-camera?frontmost=1` only when System Events may already be
  controlled. Then the dialog is shown through System Events, with a fallback to the plain dialog on -1743, -1744,
  -600 or -10004. No permission prompt is ever triggered. The flag changes nothing but how the dialog is raised.
- Token: 16 base32 characters (80 bits) instead of 6. It is still sent in clear text over HTTP, so the token alone
  is not relied on: anyone who sees it can at most make the confirmation appear, with their own IP address in it.
  TLS was not used because iPhone Shortcuts' "Get Contents of URL" rejects a self-signed certificate unless the
  user installs a root CA profile with full trust, which would be a worse trade.
- Unchanged: constant-time token comparison, the 60 s timeout, closing after 5 invalid requests, the magic-byte
  check, and the 10 MB / 50 MB caps.
**Low — the Bridge changes `com.apple.screencapture show-thumbnail` and never restores it.** Fixed in 1.8: the
`defaults write` call is gone and no Kirocan code reads or writes that setting. Kirocan does not switch it back
itself, because it cannot tell whether the user changed it since. Users of 1.7.1 or earlier can restore the
macOS default with `defaults delete com.apple.screencapture show-thumbnail` (README "Known Limitations" and the
1.8.1 changelog say so).
**Low — a shortcut string is interpolated into `osascript` through a shell.** Fixed in 1.8.1.
- Where shortcut strings come from: only from the Bridge's own code. `ShortcutExecutor.execute()` is called
  with four literals, `cmd+l` and `cmd+t` (New Session), `cmd+i` (Inline Chat) and `cmd+shift+r` (Terminal to
  Chat). No HTTP route accepts a shortcut: the control port has no `/shortcut` route (404) and `/prompt` and
  `/snippet` take catalog ids only. The `shortcut` buttons in `~/.kiro-mx/config.json` are written as defaults
  but never executed (`getButtonForPress` has no caller). The MCP entry point only posts `/state/*`, and the
  iPhone receiver hands over a file path, never a script. So in 1.7.1 the injection was not reachable from the
  network or by a token holder; it was a latent defect.
- No shell: every `osascript` run goes through one function, `runOsascript()`, which calls
  `execFile('/usr/bin/osascript', ['-e', script])` (or `['-l', 'JavaScript', '-e', script]`). `pbpaste`, `sips`,
  `screencapture`, `ffprobe` and `ffmpeg` are also started with `execFile` and argument lists, so file names
  such as a screenshot name are never parsed by a shell. `grep -nE "\bexec\(" packages/bridge/src` is empty.
- Allow-list: `buildShortcutScript()` accepts the modifiers `cmd`, `shift`, `ctrl`, `alt`, `opt` and as key
  either a named key (`f1`, `f2`, `f5`, `` ` ``, `escape`, `return`, `tab`, `space`, sent by key code) or one
  character out of `a`–`z`, `0`–`9` and `, . / - = [ ] ;`. Anything else, including an unknown modifier, is
  refused before a process starts.
- AppleScript strings: prompt and snippet texts, notification texts and the shortcut key are quoted by
  `appleScriptString()`, which escapes backslash and double quote and turns line breaks and tabs into
  AppleScript escapes. File paths inside the JavaScript-for-Automation scripts are JSON string literals.
### 1.8.1 verification
| Case | Check | Result |
|------|-------|--------|
| S1 | Dry-run harness: the Bridge's compiled `shortcut-executor.js` from 1.8 and from 1.8.1, with `node:child_process` replaced by a recorder (no osascript or other tool runs; the 1.8 shell strings are parsed by `/bin/sh` with every tool replaced by a function that prints its argv). 45 steps: the 12 shortcut strings (the 4 used plus the 8 config defaults), all 13 prompts, all 6 snippets, prompt with file, Struct read/replace and its Return, Stop (Ctrl+C), session left/right, scroll, Ask Kiro, Screenshot, Screen Record, photo paste, video frames, notification | All 45 identical: same programs, same argv (51 osascript scripts byte for byte), same timeouts |
| S2 | Same harness, 18 hostile shortcuts: `'`, `"`, `\`, `'; touch …; '`, `$(…)`, backticks, an AppleScript `do shell script` break-out, `a;b`, newlines, unknown and prototype-named modifiers (`evil`, `constructor`, `__proto__`), empty key, `cmd+;` | 1.8.1: 17 refused with no process started, marker file never created; `cmd+;` sends the `;` keystroke. 1.8: `cmd+'; touch /tmp/kc181-pwned; '` ran `touch` through the shell (marker created) |
| S3 | Real `osascript`, no UI: `return <appleScriptString(payload)>` and the JXA JSON literal for 7 payloads with quotes, backslashes, line breaks, `do shell script`, `$(…)` | 7/7 returned the payload unchanged, no command ran |
| S4 | Control-port matrix (as C5) on a scratch-port build of the 1.8.1 source (port 19848, scratch HOME), x86_64 under Rosetta and arm64 | Both: no/invalid token 401/401, valid 200, `Origin` 403, foreign `Host` 403, GET `/prompt` and `/session/new` 405/405, unknown id 400, free text on `/prompt` and `/snippet` 400/400, `POST /shortcut` 404, `[::1]` and LAN refused, single listener `127.0.0.1:19848`, nothing on 9847, token file 0600 and removed on SIGTERM |
| S5 | Packaged universal Bridge, each slice, scratch HOME, while the installed Bridge holds 9848 | Both slices start and exit 1 with "Failed to start server. Is port 9848 in use?"; the installed Bridge keeps its PID |
| S6 | Receiver bind and token, compiled 1.8.1 `photo-receiver.js` / `qr-setup.js`, scratch port 19849 | `resolveReceiverAddress()` returned the default-route interface's IPv4 (en1, `172.20.10.2` at the time). `lsof` showed only `172.20.10.2:19849`; `127.0.0.1:19849` refused; a real JPEG to `/u/<token>` 200 with `remoteAddress` `172.20.10.2`, `isVideo` false and the size, then nothing listening; 5 wrong tokens 404 and the listener closed; `mintUploadToken()` 16 characters from the base32 alphabet |
| S7 | Confirmation, dry-run harness (as S1) with the recorder answering the dialog, photo and video, plain and frontmost | "Paste into Kiro": the paste runs. Discard (error -128), `GAVE_UP` and an osascript error: no paste, media file and `/tmp/kiro-iphone-frames` deleted at once, "Discarded the upload from <ip>." notification, busy flag cleared. All four dialog variants (plain/frontmost, with/without icon) compile with `osacompile` (no UI shown). `buildPreviewIcon` gives a "Mac OS X icon" `.icns` for a JPEG, a HEIC and an ffmpeg frame, and null (temp dir removed) for a non-image |
| S8 | Pre-launch SHA-256 check | Debug and Release DLLs embed the SHA-256 of `bin/mxkiro-bridge` (`grep -a -c` 1 each); `build-release.sh` checks it in the Release output and in the packed `.lplug4` |
| S9 | Hardened-runtime gate: scratch slices signed exactly like the release (`-i dev.kirocan.mxkiro-bridge -o runtime --entitlements`), S4 matrix under Rosetta (x86_64) and arm64 | Both `flags=0x10002(adhoc,runtime)`, both passed every S4 row; the runtime is kept |
| S10 | Release signature checks | `build-release.sh` fails unless both slices show `Identifier=dev.kirocan.mxkiro-bridge` and `flags=0x10002(adhoc,runtime)` (or `0x10000(runtime)` with Developer ID); the 1.8.1 package build passed them |
## Kirocan 1.9 — bundled default profile
1.9 changes only the plugin's shape and the package contents. The Bridge source is unchanged, so the control port,
the iPhone receiver with its Mac confirmation, the Developer ID signature and the pre-launch SHA-256 check are as
in 1.8.1.
- The plugin declares `HasApplication` and binds to Kiro IDE (`dev.kiro.desktop`). It does not declare
  `ActivatesApplication`, so it stays universal (`UsesApplicationApiOnly`) and its actions run from any profile.
- The package carries `profiles/DefaultProfile70mac.lp5`, generated by `scripts/default-profile` from the
  Options+ export `assets/DefaultProfile70mac.lp5`. It names the plugin's own application `@_kiromxconsole`, so
  Logi Plugin Service never writes into a user's manual `dev.kiro.desktop` application. It holds no
  `ActionIcons` (`.ict`) files and no personal strings.
- No Kirocan code writes into Logi Plugin Service folders; Logi Plugin Service seeds the profile itself.
### 1.9 verification
| Case | Check | Result |
|------|-------|--------|
| P1 | `default-profile check` on the 1.9 package (also run by `build-release.sh`) | Passed: entry present and parses (5 entries), no `ActionIcons`/`.ict`, application `@_kiromxconsole` and plugin `KiroMxConsole` in both JSON files, no `dev.kiro.desktop`, all 27 referenced actions are public classes in the built DLL, all 18 animated keys on their ghost tile. Pages as README "LCD Button Layout" |
| P2 | Negative checks on scratch packages | The unconverted export fails (6 findings: `dev.kiro.desktop` in both files, wrong application and plugin names). A profile with an `ActionIcons/a.ict` entry, an unknown action and two swapped animated keys fails on each |
| P3 | Generated profile against the export | Only `name`/`applicationName`, `displayName`, `nativePluginName`, `hasNativePlugin`, `processOrBundleName`, `defaultProfileName` and the `KiroMxConsole` entry of `additionalNativePluginNames` differ; layout and `metadata/*` identical; the export's SHA-256 `439ed69a…6836` unchanged |
| P4 | Control-port matrix (as S4) on a scratch-port build of the 1.9 source (port 19848, scratch HOME), slices signed like the release, x86_64 under Rosetta and arm64 | Both: no/invalid token 401/401, valid 200, `Origin` 403, foreign `Host` 403, GET `/prompt` and `/session/new` 405/405, unknown id 400, free text on `/prompt` and `/snippet` 400/400, `POST /shortcut` 404, `[::1]` and LAN refused, single listener `127.0.0.1:19848`, nothing on 9847, token file 0600 and removed on SIGTERM |
| P5 | Release build (`build-release.sh` with Developer ID and notarization) | Notarization `status: Accepted`; both slices `Identifier=dev.kirocan.mxkiro-bridge`, `flags=0x10000(runtime)`; DLL embeds the bridge SHA-256 in the Release output and the package; `spctl`: accepted, Notarized Developer ID; every earlier check passed |
| P6 | Submitted packages on the Desktop (1.7.1, 1.8, 1.8.1) | SHA-256 unchanged before and after the build |
| P7 | Hardware (a): first install with no prior Kiro profile | Passed on the main Mac (Mac mini, arm64), package `6c5631cb…`, 16 Dec. Run without a new macOS account: the user uninstalled Kirocan, removed the manual "Kiro" application in Options+ (no `dev.kiro.desktop` left), then installed 1.9; all keys came automatically. Read-only proof: `Loupedeck70` holds `@_kiromxconsole` and no `dev.kiro.desktop`; ApplicationInfo `name @_kiromxconsole`, `nativePluginName KiroMxConsole`, `hasNativePlugin True`, `processOrBundleName None`; one profile with pages 1-3 exactly as README (ScreenshotToChat…YesCommand, NewSessionCommand…GitCommitCommand, CriticizeCommand…SimplifyCommand); 0 `ActionIcons`; `@_kiromxconsole` also on `Loupedeck71`/`72` (empty, as documented); installed version 1.9; single listener `mxkiro-br 127.0.0.1:9848`, nothing on 9847; log `Bridge started (PID: 89284)` → `Ready`, no StartFailed or mismatch. `AskKiroCommand` still assigned in the default profile (configuration verified; pressing it with a browser in front was not observed in 1.9). Not run: a fresh macOS account and the Intel host for 1.9; the x86_64 slice of the same universal notarized bridge was proven on orion-2 in 1.8/1.8.1 and passed P4 under Rosetta |
| P8 | Hardware (b): upgrade over 1.8.1 with a manual Kiro application | Not run: the user removed the manual "Kiro" application before installing (P7), so the two-entries state and preservation of a manual profile on upgrade are untested on hardware. Covered only by the code analysis in the plan (LPS creates `@_kiromxconsole` separately and never merges, migrates or deletes custom applications; the bundled profile contains no `dev.kiro.desktop`, enforced by P1). The user accepted this |
| P9 | Hardware (c): Add profile gives the default layout | Not run on hardware; the user accepted this. The first-install path in P7 uses the same bundled template |
