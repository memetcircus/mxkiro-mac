# Changelog
## v1.9 — Default key layout
A new install gets the full Kirocan keypad layout on its own instead of 27 keys assigned by hand. 1.8.1's security surface and everything else is unchanged; the Bridge source did not change.
### Changed
**Kirocan is an application plugin for Kiro IDE**
- The plugin now declares `HasApplication` and binds to Kiro IDE by its bundle id `dev.kiro.desktop`. Logi Options+ shows it as the application **Kirocan for Mac**, used whenever Kiro is in front. It does not declare `ActivatesApplication`, so it stays a universal plugin.
- Kirocan actions stay usable in every profile, not only with Kiro in front. Ask Kiro on your Logi default profile keeps working with another app such as Chrome in front.
**Bundled keypad profile**
- The package carries `profiles/DefaultProfile70mac.lp5`, the README "LCD Button Layout" on three pages: snippets and controls, utility (Ask Kiro deliberately not on it), prompts. Logi Plugin Service uses it only when it creates the Kirocan for Mac application, so a first install opens Kiro with every key in place and the walking ghost aligned on pages 1 and 3. It never overwrites an existing profile.
- The profile holds no per-key icon overrides (`ActionIcons`), so the ghost and the Christmas faces keep working.
### Upgrading
- Existing profiles are not changed. Options+ then lists your manual **Kiro** application and **Kirocan for Mac**. Kirocan for Mac is used while Kiro is in front and starts with the bundled layout; the manual entry and its layout are kept, unused, and you can remove it yourself.
- To move your own layout over: manual Kiro → three dots → **Export profile**, then Kirocan for Mac → **Import profile**. To get the default layout again: Kirocan for Mac → three dots → **Add profile** (not **Add empty profile**).
- With Kiro in front, the Dialpad and Actions Ring show the empty Kirocan for Mac entry; assign actions there if you want them in Kiro.
### Build
- `scripts/default-profile` (net10.0 tool) turns the Options+ export `assets/DefaultProfile70mac.lp5` into the bundled profile (`make`): it points the profile at the plugin's application `@_kiromxconsole` instead of the manual `dev.kiro.desktop` entry, which would otherwise receive it.
- `scripts/build-release.sh` fails unless the package contains `profiles/DefaultProfile70mac.lp5`, it parses, it names only `@_kiromxconsole`, every action it references is a public class in the built DLL, every animated key sits on its ghost tile, and it has no `ActionIcons` (`check`). All earlier checks stay.
## v1.8.1 — Security fixes
Answers the Logitech Marketplace security review of 1.7.1. Every key sends the same keystrokes as in 1.8. The one visible change: an iPhone upload is pasted into Kiro only after you confirm it on the Mac.
### Security
**iPhone Record: active network only, and nothing reaches Kiro without your OK**
- The upload receiver on port 9849 listened on all interfaces (`0.0.0.0`). 1.8.1 binds only the IPv4 address of the Mac's active network (the interface on the default route, or the first `en*` interface with an address when the default route is a VPN or virtual interface), still only for the 60 seconds after a press. The QR code and the notification carry that address: `http://<mac-ip>:9849/u/<token>`. The `.local` name is no longer used.
- The one-time token is 16 base32 characters (80 bits) instead of 6. The notification shows the full upload URL for the typed fallback.
- After an upload arrives the receiver closes, and the Mac asks first: a "Kirocan iPhone Upload" dialog shows the sender's IP address, Photo or Video, the size and a preview (the photo, or the first frame of the video). **Discard** is the default button. Discard, Escape and the 60-second timeout delete the file and any extracted frames at once, and nothing is pasted. Only **Paste into Kiro** attaches it to the Kiro chat input. The dialog comes to the front through System Events only when Logi Plugin Service may already control it; Kirocan never asks for that permission.
- Unchanged: constant-time token comparison, the 60-second window, closing after 5 invalid requests, the magic-byte check and the 10 MB photo / 50 MB video caps.
**Bridge program identity**
- The bundled Bridge is signed with **Developer ID** (Mehmet Akif Acar, team 9C98832Q99) and **notarized by Apple**, with the identifier `dev.kirocan.mxkiro-bridge` (instead of the generated `mxkiro-bridge-arm64-<hash>` style) and the hardened runtime. It gets only the two JIT entitlements its JavaScript engine needs (`allow-jit`, `allow-unsigned-executable-memory`).
- The plugin carries the SHA-256 of the Bridge it was built with and checks the file right before it starts it. On a mismatch it does not start the Bridge: the keys show **Bridge failed / Press to retry** and Options+ names the reason ("the bridge program does not match this plugin build").
**No shell between the Bridge and AppleScript**
- The Bridge sent its keystrokes and dialogs by building a shell command line, `osascript -e '<script>'`. In two places (keyboard shortcuts and the Ask Kiro copy) the script went in without shell escaping, so a single quote in a shortcut would have ended the shell string and run the rest as a shell command. No route set a shortcut from outside: the Bridge only ever sends its own four built-in shortcuts (Cmd+L, Cmd+T, Cmd+I, Cmd+Shift+R).
- 1.8.1 starts `/usr/bin/osascript` with `execFile` and the script as one argument, so no shell is involved anywhere. `pbpaste`, `sips`, `screencapture`, `ffprobe` and `ffmpeg` are started the same way, with file paths as separate arguments.
- Shortcuts are checked against an allow-list before any process starts: modifiers `cmd`, `shift`, `ctrl`, `alt`/`opt`; keys `a`–`z`, `0`–`9`, `, . / - = [ ] ;` and the named keys `f1 f2 f5 escape return tab space` and `` ` ``. Anything else is refused and nothing runs.
- Text that goes into an AppleScript string (prompt and snippet texts, notification texts, the shortcut key) is quoted by one function that escapes backslash, double quote, line breaks and tabs. File paths in the JavaScript-for-Automation scripts are written as JSON string literals.
**Screenshot thumbnail setting (users of 1.7.1 or earlier)**
- 1.7.1 and earlier switched off the macOS floating screenshot thumbnail at every Bridge start and never switched it back. 1.8 already stopped doing this, and 1.8.1 does not touch the setting either. To restore the macOS default, run `defaults delete com.apple.screencapture show-thumbnail`.
### Build
- `KIROCAN_OUTPUT=<path> ./scripts/build-release.sh` writes the package to another path, so a package already submitted is not overwritten.
- `scripts/build-release.sh` fails unless both Bridge slices carry the identifier and `(adhoc,runtime)`, and unless the plugin DLL embeds the SHA-256 of the Bridge next to it, both in the Release output and in the packed `.lplug4`.
- Optional Developer ID signing and notarization, driven by the environment only: `KIROCAN_SIGN_IDENTITY` (codesign identity) and `KIROCAN_NOTARY_PROFILE` (a keychain profile made with `xcrun notarytool store-credentials`). No credentials live in the repo. 1.8.1 is built without them.

## v1.8 — Christmas Edition

### Fixed

**A 1.6 Bridge that starts after Kirocan is found**
- 1.7.1 looked for an old 1.6 Bridge only when the plugin loaded, and only by asking `127.0.0.1:9848`. If Logi Plugin Service started first (for example at login) and the 1.6 login item second, the 1.6 Bridge bound `*:9848` and `*:9847` next to Kirocan's own Bridge on `127.0.0.1`. It answered the network without a token while the keys looked normal.
- 1.8 also checks 5 s after start, every 30 s and on key presses, on every address of ports 9848 and 9847, and for a 1.6 login item `com.mxkiro.bridge`, and identifies the process exactly as before (never by name pattern). A 1.6 Bridge found there shows **Old bridge / Press to fix** with the same consent dialog. After **Replace Old Bridge**, only the old Bridge and its login item are stopped; Kirocan's own Bridge keeps running. When the old Bridge listens on the network, the message and the dialog say so. The **Replace Old Bridge** dialog now comes to the front over other windows when Logi Plugin Service may already control System Events (it never asks for that permission itself), and a dialog that closes unanswered after 2 minutes is no longer treated as **Not Now**: the next key press asks again.

**Kirocan now works on Intel Macs**
- From v1.3 (the first release with the embedded Bridge) through 1.7.1, `bin/mxkiro-bridge` was built for Apple Silicon (arm64) only. On Intel Macs it never started (`Bad CPU type in executable`), so no key did anything.
- 1.8 ships one universal Bridge binary (x86_64 and arm64); macOS runs the right one. The release build fails if either architecture is missing.

**A Bridge that cannot start is shown, not hidden**
- Before, a failed start was one line in the plugin log while the keys looked normal and did nothing. Now every key shows **Bridge failed / Press to retry**, and Logi Options+ shows the error with the reason and a Troubleshooting link. No request is sent in that state. Pressing a key retries, at most once every 5 seconds. If the Bridge stops by itself later, the keys show **Bridge stopped / Press to restart** and Options+ says it stopped unexpectedly, with the exit code.

**The ghost follows Kiro without hooks**
- Without Kiro hooks, which is every install from the Marketplace, the ghost started only on a button prompt and stopped after a 2-minute timeout; a prompt typed in Kiro chat never started it. The Bridge now reads Kiro's turn records from its session files (`~/.kiro/sessions`, read-only, every 3 s): the ghost starts within about 3 seconds of a typed or button prompt and stops within about 3 seconds of the answer ending, also when it was aborted or failed. If Kiro quits or reloads mid-answer, the ghost stops after at most 2 minutes. Stop still wins. Kiro hooks, where installed, keep working and react faster, and a turn they ended is never restarted from the session file. The startup log no longer claims a file-based detection that did not exist.

**The ghost animation now works on every Mac**
- Until now the walking ghost only appeared on the developer's machine. No package before 1.8 (1.0 through 1.7.1) contained the sprite tiles, and the plugin found them only in the developer's source checkout. On every other Mac the animation silently did not start and the keys showed their text label.
- 1.8 ships the six sprite sets it uses inside the package (`sprites/tiles/<set>/`, 270 tiles each). The plugin also looks in the installed plugin folder by name, because the plugin's assembly path is not available inside Logi Plugin Service.
- The fallback into `~/Projects/mxkiro/assets/sprites` is removed, so the developer's machine behaves like a user's.

**Kirocan images fill the whole key**
- On the MX Creative Console, Logi drew the action name in a strip under every plugin image and shrank the image to the top of the key. That split the 3x3 walking ghost into separate tiles with labels between them. 1.8 ships a plugin icon template (`metadata/DefaultIconTemplate.ict`) that puts the plugin's image on the whole key and hides the text. The image stays Kirocan's live image, so the ghost walks and the faces change with the date. Keys without an image keep their usual label, and the action names in Options+ are unchanged.
- While the ghost walks, each key on pages 1 and 3 shows its label faintly over the ghost (white at 45 % with a soft outline), so Stop and the other keys can still be found. The idle Christmas faces get no extra text.
- Don't edit Kirocan key icons in Options+ "Edit icon", not even with **Reset icon to default**: Options+ stores a frozen copy that replaces the live image, so the ghost stops walking on that key. See README "Known Limitations" for how to undo it.

### New

**Christmas theme**
- From 1 December through 6 January (by your Mac's local date), the ghost wears a Santa hat and snow falls behind it, on the normal, worried and fire ghosts. Outside that window the normal look returns by itself, without an update.
- The snow is drawn by code, falls straight down at a steady pace, keeps falling the same way when the ghost turns around, and loops without a jump. Health switching (normal → worried → fire), timing and key tile order are unchanged.
- In the same window a key can show its own Christmas face, a complete image with its lettering. Keys without one keep their usual label. The "Old bridge / Press to fix" face and the walking ghost still take priority, and the keys redraw by themselves when the window starts or ends. Notification texts and the action names in Options+ are unchanged.

### Changed

**No more silent change to the macOS screenshot settings**
- Earlier versions turned off the macOS floating screenshot thumbnail (`defaults write com.apple.screencapture show-thumbnail -bool false`) every time the Bridge started, without asking. 1.8 no longer does this.
- With the thumbnail on (the macOS default), a Screenshot press attaches the image after about 5 seconds, when the thumbnail goes away. To make it instant, turn off **Show Floating Thumbnail** in the Options menu of Cmd+Shift+5. To restore the macOS default after an earlier version changed it, run `defaults delete com.apple.screencapture show-thumbnail`.

### Build

- `scripts/build-release.sh` fails when a packaged sprite set is missing or incomplete (270 tiles per set), when the Christmas art in `assets/christmas/` is missing, or when the Christmas tiles were generated with the placeholder hat or from an older version of the art. Christmas key faces (`assets/christmas/keys/<ActionClassName>.png`) are optional: the build lists which actions have one and fails only on a face that broke the generator's checks or is out of date. Faces ship downscaled to the 116×116 key size, not at source size.
- `SKIP_PLUGIN_LINK=1 ./scripts/build-release.sh` (or `dotnet build -p:SkipPluginLink=true`) builds without writing the development `.link` file or reloading the installed plugin.
- Package size: 55.1 MB (55,100,106 bytes): the universal Bridge (133 MB uncompressed, x86_64 + arm64), the six sprite sets and all 28 key faces (595 KB together, about 21 KB each at 116×116). 1.7.1 was 24.1 MB.

The v1.7 hardening is unchanged: loopback-only control port, per-launch token, Origin/Host rejection, POST-only actions, prompt ids only, no WebSocket server, one-time iPhone upload link, and the consented replacement of a 1.6 Bridge.

## v1.7.1 — Upgrade from 1.6

### Fixed

**Installing over 1.6 works without a terminal**

- When a 1.6 or older Bridge holds port 9848, the plugin sends it nothing. No button request and no state poll go to a Bridge that failed the version/auth check, so the misleading 404s in the plugin log are gone.
- Every Kirocan key shows **Old bridge / Press to fix**, and Logi Options+ shows a plugin error with a **How to fix** link to the README.
- Pressing any Kirocan key opens a **Replace Old Bridge** dialog that names the PID, folder and login item it will touch. Nothing happens without a yes.
- **Replace Old Bridge** runs `launchctl bootout gui/<uid>/com.mxkiro.bridge`, moves `~/Library/LaunchAgents/com.mxkiro.bridge.plist` unchanged to `~/.kiro-mx/disabled-launch-agents/` so it does not come back at the next login, stops the old Bridge process, and starts the 1.7.1 Bridge on `127.0.0.1:9848`. To undo, move the plist back and log out and in.
- **Not Now** leaves everything as it was. The keys stay blocked, and Kirocan asks again only when you press a key.
- Once port 9848 is free (after Replace, or if the old Bridge stops by itself), the plugin starts its own Bridge within 2 seconds. No plugin reload is needed.
- Only Kirocan's own launch agent and Bridge processes are matched, by exact plist path and label, the `@mxkiro/bridge` working directory and the `tsx src/index.ts` command line, or Kirocan's own embedded `mxkiro-bridge` executable. Any other program on 9848 is left alone and shown as **Port 9848 / in use**.

**Correct process pattern in the docs**

- The 1.6 standalone Bridge runs as `npm exec tsx src/index.ts` → `node …/tsx/dist/preflight.cjs … src/index.ts` from `<install dir>/packages/bridge`, under the KeepAlive launch agent `com.mxkiro.bridge`. `pkill -f mxkiro-bridge` does not match it. That advice is removed from the README, `docs/INSTALL.md` and the plugin log.

The v1.7 hardening is unchanged: loopback-only control port, per-launch token, Origin/Host rejection, POST-only actions, prompt ids only, no WebSocket server, one-time iPhone upload link.

## v1.7 — Security Hardening

### Security

**The helper is now private to your Mac**
- The Bridge listens on `127.0.0.1` only. No other device on your Wi-Fi can reach it, and neither can a web page you have open.
- Every request must carry a random token that the Bridge mints at each launch. The plugin receives it when it starts the Bridge; local tools (the Kiro state hooks) read it from `~/.kiro-mx/bridge-token`, which is written with `0600` permissions and deleted on shutdown.
- Requests that carry a browser `Origin` header, or a `Host` header that is not loopback, are rejected — so a page in your browser cannot reach the helper even from your own machine.
- Every action is now a `POST`; a plain link or image URL can no longer trigger one.

**Buttons send prompt ids, not free text**
- The console sends a fixed id such as `explain` or `be-honest`, and the Bridge looks the text up in its own catalog. Unknown ids are refused. Nothing can hand the Kiro agent arbitrary instructions through the helper any more.

**The WebSocket server is gone**
- The shipped plugin never used it, so it was removed rather than put behind authentication. One less port, one less surface.

**iPhone uploads are one-time and validated**
- Pressing iPhone Record now opens a QR code in Preview on your Mac. Scanning it with the iPhone camera launches the "Kiro Record" Shortcut with a single-use upload URL, so there is no hostname to type into the Shortcut any more and no reusable address.
- The upload receiver accepts exactly one upload at a secret path, closes after that upload or 60 seconds, refuses any other path, and checks the uploaded file's leading bytes against real image and video signatures (10 MB photo / 50 MB video cap).
- A macOS notification states what is open, for how long, and that it accepts a single upload.

**Upgrading from 1.6 or older**
- A 1.6 Bridge answers `/health` without a token, so the plugin recognises it as foreign and does not adopt it.
- 1.7 left those buttons dead and asked for a terminal step. Use 1.7.1, which replaces the old Bridge from a key press; see v1.7.1 above.

### Fixed
**Prompt buttons now attach the file you are looking at**
- Criticize, Refactor, Write Tests, Explain, Fix Bug, Optimize, Review, Document and Simplify prepend a `#[[file:<path>]]` reference for the active editor file, read from Kiro's window through the accessibility API. Kiro 1.6 only attaches a file by itself when text is selected, so these prompts previously reached the agent with no file context at all.
- With no saved file open the button sends nothing and shows a notification instead of a context-free prompt. `Git Commit`, `Understand Workspace`, `Start Spec` and `Go!` are not file-scoped and are unchanged, and snippet buttons still only append to what you are composing.

**Screen Record reports its failures**
- A capture that produced nothing used to report "Sending 0 frames to Kiro" with no reason. The underlying cause is a missing macOS Screen Recording permission for Logi Options+, which the Bridge now names, along with the System Settings path to fix it.
- The Bridge mirrors its output to `~/.kiro-mx/bridge.log` (rotating at 1 MB). Running inside Logi Plugin Service, it previously had nowhere to log, so no user-reported Bridge fault could be diagnosed.

**iPhone video frames keep their orientation**
- The portrait-to-landscape transpose is gone. ffmpeg already honours the rotation metadata an iPhone writes, so transposing again put the frames on their side.

### Build
- `scripts/build-release.sh` builds `@mxkiro/shared` before compiling the Bridge and fails if the built constants are stale. A `dist` left over from August once shipped a Bridge that bound a random port instead of 9848, which `logiplugintool verify` cannot detect.

### Documentation
- README and `docs/INSTALL.md` gained a "What this plugin exposes on your network" section and an "Upgrading from 1.6 or older" section.
- `docs/iphone-shortcut-setup.md` rewritten for the QR flow, including the typed 6-character token fallback.
- Health-check snippets use the token-bearing `127.0.0.1` form.

### Files Modified
- `packages/bridge/src/auth.ts` (new) — per-launch token, `0600` token file, Origin/Host/token guard
- `packages/bridge/src/prompt-catalog.ts` (new) — the fixed prompt and snippet id catalog
- `packages/bridge/src/qr-setup.ts` (new) — one-time upload token, QR rendering, Preview presentation
- `packages/bridge/src/ws-server.ts` (deleted) — WebSocket server removed
- `packages/bridge/src/http-server.ts`, `index.ts`, `photo-receiver.ts`, `shortcut-executor.ts` — auth gate, POST-only routes, id-based prompts, one-time upload path, media validation
- `packages/bridge/src/mcp-entry.ts`, `config-manager.ts` — the MCP state notifier now POSTs with the token from `~/.kiro-mx/bridge-token`; default config points at the loopback control port
- `packages/shared/src/constants.ts`, `packages/bridge/package.json` — WebSocket constants dropped, `qrcode` dependency added
- `KiroMxConsolePlugin/src/Bridge/BridgeAuth.cs` (new), `Bridge/BridgeClient.cs`, `KiroMxConsolePlugin.cs` — token generation and handover, POST requests with the token header
- `KiroMxConsolePlugin/src/Actions/**` — every button sends its fixed prompt/snippet id
- `KiroMxConsolePlugin/src/package/metadata/LoupedeckPackage.yaml` — version 1.7
- `scripts/install-hooks.sh`, `scripts/setup.ts`, `scripts/install.sh`, `packages/kiro-power/hooks/mx-console.json` — hooks POST with the token header to `127.0.0.1`
- `README.md`, `docs/INSTALL.md`, `docs/iphone-shortcut-setup.md`, `docs/marketplace-v1.7-submission.md` (new) — network disclosure, QR flow, submission notes

## v1.6 — Paste Reliability Fix

### Bug Fixes

**Media pastes always land in the chat input**
- Screenshots, screen recordings, and iPhone photos/videos now always paste into the Kiro chat input
- Previously, if focus was on an editor tab or the side file-viewer, the captured file could be dropped into the wrong place (e.g. into the project) instead of the chat
- Root cause: the paste paths assumed activating Kiro alone restores chat focus, which is false when focus was on an editor or file-viewer
- Fix: send `Cmd+L` (`kiroAgent.focusChatInput`, a focus-only command) right before `Cmd+V` on all three media paste paths

### Files Modified
- `packages/bridge/src/shortcut-executor.ts` — added chat-input focus before paste in `pasteFileIntoKiroChat`, `screenRecordToChat`, and `iPhoneCameraToChat`

## v1.5 — Cmd+L Context Leak + Session Health

### Bug Fixes

**Chat context leak (Cmd+L)**
- Snippet buttons, prompt commands, screenshots, screen recordings, and iPhone captures no longer attach the active editor file to the chat message
- Recent Kiro versions auto-attach the focused file on `Cmd+L` (`kiroAgent.focusContinueInput`); the text/prompt paths now paste directly without triggering it

**Session health reads the right data**
- Reads the current session from Kiro's new session logs (`~/.kiro/sessions/<workspace>/sess_*/messages.jsonl`, JSONL) instead of the old, frozen storage location
- Real context-window usage drives the worried/fire ghost animation
- Screenshot/attachment counts detected again (session format changed across Kiro versions)
- With multiple Kiro windows open, health reflects the workspace you last prompted in — targeted via the hook's `session_id`, not a mtime guess

### Other
- Rebranded to "Kirocan for Mac" (Windows plugin ships separately)
- README rewritten: `.lplug4` install is the recommended path; embedded Bridge, no terminal/Node.js/SDK

## v1.2.0 — iPhone Record + Screenshot Fix

### New Features

**iPhone Record Button**
- New "iPhone Record" button on MX Creative Console
- Record video with iPhone → frames automatically extracted and pasted into Kiro chat
- Supports both photo (single image) and video (multi-frame) modes
- Video frames extracted at 1fps using ffmpeg
- Portrait videos auto-rotated to landscape (most content is horizontal)
- Max 50MB video upload support
- Uses `.local` hostname (Bonjour/mDNS) — survives IP/network changes
- 60-second timeout with macOS notification feedback
- One-time iPhone Shortcut setup required (see `docs/iphone-shortcut-setup.md`)

**Bridge Enhancements**
- New `GET /iphone-camera` endpoint triggers photo/video receiver
- New `PhotoReceiver` module — temporary single-use HTTP server on port 9849
- `/health` endpoint now includes `iphoneCameraListening` field
- New `pasteFileIntoKiroChat()` reusable utility (shared between screenshot and iPhone flows)
- `showNotification()` helper for macOS notifications via osascript
- `getLocalNetworkInfo()` returns hostname + all IPs

### Bug Fixes

**Screenshot Compression**
- Screenshots now compressed to JPEG (80% quality, max 1920px width) before pasting
- Fixes "file type not supported" error when capturing large screen areas
- Retina full-screen captures (~20MB PNG) now reduced to ~200-500KB JPEG

### Files Added
- `packages/bridge/src/photo-receiver.ts` — Photo/video HTTP receiver
- `KiroMxConsolePlugin/src/Actions/IPhoneCameraCommand.cs` — MX Console button
- `docs/iphone-shortcut-setup.md` — iPhone Shortcut setup guide

### Files Modified
- `packages/bridge/src/shortcut-executor.ts` — iPhone camera flow + screenshot compression
- `packages/bridge/src/http-server.ts` — `/iphone-camera` endpoint + health field
- `packages/bridge/src/index.ts` — Wiring for iPhone camera handler

### Dependencies
- `ffmpeg` required on Mac (brew install ffmpeg) for video frame extraction
- No new npm packages — uses Node.js built-in `http` module

### Setup
See `docs/iphone-shortcut-setup.md` for iPhone Shortcut configuration.
