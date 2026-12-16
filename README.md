# Kirocan for Mac — Physical AI Coding Companion

<p align="center">
  <img src="assets/demo.gif" alt="Ghost Animation on MX Creative Console" width="480">
</p>

A physical AI coding companion that connects **Logitech MX Creative Console** to **Kiro IDE** on macOS. Press LCD buttons to send prompts, navigate sessions with the dial, see Kiro's status via ghost animations, and capture screenshots directly into chat. (pronounced "kee-ro-jan")

> Looking for the Windows version? See [memetcircus/kirocan](https://github.com/memetcircus/kirocan).

![Architecture](https://img.shields.io/badge/Architecture-C%23_%2B_Node.js_%2B_AppleScript-purple)
![Platform](https://img.shields.io/badge/Platform-macOS-blue)
![Status](https://img.shields.io/badge/Status-Working_on_Hardware-green)

## What It Does

| Feature | Description |
|---------|-------------|
| 🎨 **Ghost Animation** | 9-tile animated Kiro ghost walks across LCD while Kiro is working |
| 🔥 **Context Health** | Ghost changes appearance based on real context window usage (normal → worried → fire) |
| 📸 **Screenshot → Chat** | One button: crosshair → select area → auto-compress JPEG → paste into Kiro chat |
| 🎬 **Screen Record → Chat** | Quick mode (5 frames) or Long mode (10 frames) — select area, capture sequence, auto-paste into chat for visual analysis |
| 📱 **iPhone Record** | Record video with iPhone → frames extracted (ffmpeg, 1fps, max 8) → auto-paste into Kiro chat. Capture physical screens, whiteboards, devices |
| ❓ **Ask Kiro** | Select text in any app, press button — Kiro answers about the selected content |
| ⏹️ **Stop/Cancel** | Physical button to cancel Kiro's active generation |
| 🔄 **Session Navigate** | Dial rotation to switch between Kiro chat sessions |
| 🆕 **New Session** | Button to open a fresh Kiro chat tab |
| ✏️ **Inline Chat** | Button to open inline AI editing at cursor position |
| ⌨️ **Terminal → Chat** | Button to send terminal errors to Kiro for analysis |
| 📝 **Prompt Buttons** | 9 quick prompts that work on the active file: Explain, Criticize, Document, Fix Bug, Optimize, Refactor, Review, Simplify, Write Tests. Press any button and Kiro analyzes the currently open file. |
| 📐 **Struct Prompt** | Rewrites your messy prompt into a clear, structured one |
| 📋 **Start Spec** | Begin a spec workflow — creates requirements, design, tasks before execution |
| 📦 **Git Commit** | Generate a commit message from current changes and commit |
| 🔍 **Understand Workspace** | Ask Kiro to analyze and summarize the project structure |

## Architecture

```
MX Creative Console → C# Plugin (Logi SDK) → HTTP → Bridge Service (Node.js) → Kiro IDE (AppleScript)
```

- **C# Plugin** — Runs inside Logi Plugin Service, renders LCD animations, sends HTTP requests
- **Bridge Service** — Node.js orchestrator on `127.0.0.1:9848` (loopback only, token-authenticated), routes commands to Kiro IDE
- **Session files** — the Bridge reads Kiro's turn records in `~/.kiro/sessions` (read-only) to know when Kiro is answering, so no setup is needed
- **Kiro Hooks** (optional) — IDE events (`promptSubmit`, `agentStop`) notify the Bridge a little faster
- **AppleScript** — Keyboard simulation for Kiro IDE interaction (Cmd+L, Ctrl+C, Cmd+Shift+4, etc.)

## What this plugin exposes on your network

Nothing, except for the few seconds you are sending a capture from your iPhone.

- **Control port (9848)** — bound to `127.0.0.1` only, so it is not reachable from your network. Every request must carry a random token that the Bridge mints at each launch and writes to `~/.kiro-mx/bridge-token` with `0600` permissions. Requests with a browser `Origin` header or a non-loopback `Host` header are rejected, and all state-changing calls are `POST`. Buttons send fixed prompt ids, never free text, so a local caller cannot choose what Kiro is told to do.
- **No WebSocket port** — the WebSocket server the Bridge used to run has been removed entirely.
- **iPhone upload receiver (9849)** — the only port reachable from your Wi-Fi, and only while you are using the iPhone Record button. It opens when you press the button and closes after one upload or 60 seconds, whichever comes first. It listens only on your Mac's active network address, not on every interface. Its URL contains a one-time 16-character token (`http://<mac-ip>:9849/u/<token>`) delivered to your iPhone as a QR code on your Mac screen; a request to any other path is refused. Nothing reaches Kiro until you confirm the upload on the Mac: the dialog shows the sender's IP address, the type, the size and a preview, and **Discard** (the default) deletes the file. The uploaded file's leading bytes are checked against known image and video signatures, and oversized uploads are rejected (10 MB for photos, 50 MB for video).

## Installation

### Install from .lplug4 (recommended)

The easiest way — no terminal, no Node.js, no .NET SDK. Everything (including the Bridge service) is bundled in the plugin.

**Step 1 — Install the plugin**

Download `Kirocan-for-Mac.lplug4` from [Releases](https://github.com/memetcircus/mxkiro-mac/releases) (or the [Logi Marketplace](https://marketplace.logi.com)) and double-click to install. The Bridge starts automatically whenever the plugin loads.

**Step 2 — Allow macOS permissions**

On first button press, macOS asks for permissions. **Click "Allow"** — this enables keyboard simulation and screen capture. The Bridge runs inside Logi Plugin Service, so the prompts and the Privacy & Security entries name **Logi Options+ / LogiPluginService**; a Bridge started by hand for development shows up as `node` instead.

<p align="center">
  <img src="assets/node_permission.png" alt="Allow node to control System Events" width="400">
</p>

**Step 3 — Open Kiro**

Bring Kiro to the front. The keypad switches to the **Kirocan for Mac** application in Logi Options+, which comes with the full Kirocan layout on three pages ([LCD Button Layout](#lcd-button-layout-recommended)). You do not need to assign the keys yourself.

Kirocan actions also work in every other profile. Assign **Ask Kiro** on your Logi **default profile** (Options+ → your MX Creative Console → Actions tab → **Kirocan for Mac** category), so it is there while another app such as Chrome is in front.

With Kiro in front, the Dialpad and Actions Ring show the empty Kirocan for Mac entry; assign actions there if you want them in Kiro.

**Done.** Press any button and Kiro responds — no setup scripts.

> Optional: iPhone Record needs `ffmpeg` (`brew install ffmpeg`) and a one-time iPhone Shortcut. See [iPhone Record Setup](#iphone-record-setup-optional).

### Upgrading from 1.8.1 or older

Install 1.9 over your current version as usual. None of your existing profiles is changed. After updating, Logi Options+ lists two Kiro entries: your manual **Kiro** application and **Kirocan for Mac**, which the plugin adds.

- Kirocan's own entry is used whenever Kiro is in front. It starts with the bundled three-page layout.
- Your manual Kiro entry and its layout are kept but no longer used. You can remove it yourself.
- To keep your own layout: in the manual Kiro entry, three dots → **Export profile**; then in Kirocan for Mac, three dots → **Import profile**.
- To get the default layout again later: in Kirocan for Mac, three dots → **Add profile** (not **Add empty profile**).
- With Kiro in front, the Dialpad and Actions Ring show the empty Kirocan for Mac entry; assign actions there if you want them in Kiro.

Actions you assigned on your default profile, such as Ask Kiro, keep working.

### Upgrading from 1.6 or older

Install 1.7.1 over 1.6 as usual. You do not need a terminal.

A 1.6 or older Bridge has no token, listens on every network interface and may still hold port 9848. 1.7.1 detects it and never sends it a request. Until it is replaced:

- Every Kirocan key is blocked. While the plugin reports this error, Logi Plugin Service usually draws its own orange warning triangle on the Kirocan keys instead of Kirocan's **Old bridge / Press to fix** face.
- Logi Options+ shows a plugin error for Kirocan with a **How to fix** link to this section.

Press any Kirocan key. A **Kirocan** dialog asks to replace the old bridge and lists the process (PID and folder) and the login item it will turn off.

- **Replace Old Bridge**: Kirocan stops only its own launch agent `com.mxkiro.bridge` and its own old Bridge process, then starts the 1.7.1 Bridge on `127.0.0.1:9848`. The keys return to normal within about 10 seconds, with no plugin reload.
- **Not Now** (or closing the dialog, or 2 minutes without an answer): nothing is touched. The keys stay blocked and Kirocan does not ask again until you press a key.

If the old Bridge stops by itself (for example you quit it), Kirocan notices within 2 seconds and starts its own Bridge.

**What Replace does, exactly**

1. If the login item is loaded: `launchctl bootout gui/<uid>/com.mxkiro.bridge`. launchd stops the job and its processes, and KeepAlive no longer restarts it.
2. `~/Library/LaunchAgents/com.mxkiro.bridge.plist` is moved, unchanged, to `~/.kiro-mx/disabled-launch-agents/com.mxkiro.bridge.plist` (a timestamp is added if that file already exists). It is not edited, not deleted, and no `launchctl disable` override is written. Outside `~/Library/LaunchAgents` it does not load at the next login.
3. Each remaining old Bridge on port 9848 gets SIGTERM, then SIGKILL after 5 seconds if it is still running. Each PID is identified again right before the signal.

Only these are ever matched:

- The launch agent: the exact file above, with label `com.mxkiro.bridge`, ProgramArguments `<…>/npx tsx src/index.ts` and a working directory `…/packages/bridge` whose `package.json` is `@mxkiro/bridge`.
- The 1.6 standalone Bridge process. It is a listener on port 9848 that answers `/health` without a token. Its working directory is that `packages/bridge` folder and its command line runs `tsx src/index.ts`.
- A 1.6 embedded Bridge left running after Logi Plugin Service quit unexpectedly: a listener on 9848 whose executable is Kirocan's own `…/Plugins/KiroMxConsole/bin/mxkiro-bridge`.

Any other program on port 9848 is never touched. The keys then show **Port 9848 / in use** and Logi Options+ names the program and PID. Kirocan starts its Bridge as soon as the port is free.

**The correct process pattern.** The 1.6 standalone Bridge does not run as `mxkiro-bridge`. launchd starts `npm exec tsx src/index.ts`, which runs `node …/.bin/tsx src/index.ts`, which runs `node --require …/tsx/dist/preflight.cjs --import … src/index.ts` from `<install dir>/packages/bridge`. The last process holds port 9848. That is why `pkill -f mxkiro-bridge` does not stop it, and why KeepAlive restarts it if only the process is killed.

**To undo**, move `~/.kiro-mx/disabled-launch-agents/com.mxkiro.bridge.plist` back to `~/Library/LaunchAgents/` (Finder › Go › Go to Folder…) and log out and back in. Kirocan 1.7.1 will detect that Bridge again and offer to replace it.

**Manual fallback** (only if the dialog cannot be used). It targets nothing but the Kirocan Bridge:

```bash
launchctl bootout gui/$(id -u)/com.mxkiro.bridge
mkdir -p ~/.kiro-mx/disabled-launch-agents
mv ~/Library/LaunchAgents/com.mxkiro.bridge.plist ~/.kiro-mx/disabled-launch-agents/
lsof -nP -iTCP:9848 -sTCP:LISTEN          # note the PID
ps -p <PID> -o command=; lsof -a -p <PID> -d cwd   # must be tsx src/index.ts in …/packages/bridge
kill <PID>
```

Kirocan starts its own Bridge within 2 seconds of the port becoming free.

### Prerequisites (.lplug4 install)

- macOS
- [Kiro IDE](https://kiro.dev)
- [Logitech MX Creative Console](https://www.logitech.com/products/keyboards/mx-creative-console.html)
- [Logi Options+](https://www.logitech.com/software/logi-options-plus.html)

### Install from source (for development)

Only needed if you want to build the plugin yourself or hack on the code.

**Prerequisites:** macOS, the hardware/software above, plus [.NET 10 SDK](https://dotnet.microsoft.com/download), [Node.js 20+](https://nodejs.org), [Bun](https://bun.sh) (to compile the Bridge binary), and [ffmpeg](https://ffmpeg.org) (`brew install ffmpeg`).

```bash
# 1. Clone
git clone https://github.com/memetcircus/mxkiro-mac.git
cd mxkiro-mac

# 2. Install dependencies
npm install

# 3. Generate sprite animations
npm run generate:sprites

# 4. Compile the Bridge binary + build the plugin
./scripts/build-release.sh

# 5. Restart Logi Plugin Service to load the plugin
pkill -f LogiPluginService; sleep 4; open -a logioptionsplus
```

The build creates a `.link` file so Logi Plugin Service loads from the build output, and embeds the compiled Bridge binary and the ghost sprite tiles — no LaunchAgent or terminal process needed. Use `SKIP_PLUGIN_LINK=1 ./scripts/build-release.sh` to build without the `.link` file and reload, for example on a Mac that has the packaged plugin installed. Then assign actions in Logi Options+ under the **Kirocan for Mac** category.

## LCD Button Layout (Recommended)

This is the layout the plugin ships as its default profile, so a new install gets it automatically. The order only matters if you rearrange keys yourself.

**Page 1 — Snippets & Controls (9 buttons, animated):**

Buttons must be assigned in this exact order for ghost animation tiles to align correctly:

| | Col 1 | Col 2 | Col 3 |
|---|-------|-------|-------|
| Row 1 | Screen Capture (tile 0) | Be Honest (tile 1) | Don't Code Yet (tile 2) |
| Row 2 | Show Options (tile 3) | Explain Why (tile 4) | Stop (tile 5) |
| Row 3 | Keep Short (tile 6) | No Tests (tile 7) | Go! (tile 8) |

**Page 2 — Utility Controls (9 buttons, no animation):**

These buttons carry no ghost tile, so the order is free — this is the recommended grouping:

| | Col 1 | Col 2 | Col 3 |
|---|-------|-------|-------|
| Row 1 | New Session | Struct Prompt | Inline Chat |
| Row 2 | Terminal to Chat | Screen Record | Understand Workspace |
| Row 3 | iPhone Camera | Start Spec | Git Commit |

**Ask Kiro** is a tenth utility action, deliberately left off this page. It sends the current
selection to the chat, so it is useful from any app, not just Kiro — and the console leaves the Kiro
application profile the moment you focus another app such as Chrome. Assign it on your Logi **default
profile** instead, where it stays reachable while you are outside Kiro. It needs a selection: with
nothing selected, pressing it does nothing.

> In Logi Options+ the iPhone Record feature appears as the action **iPhone Camera**, and some labels
> are shortened on the key itself (Struct Prompt shows as "Struct").

**Page 3 — Prompt Commands (9 buttons, animated):**

Each button sends a prompt about the active file. Must be in this order for animation:

| | Col 1 | Col 2 | Col 3 |
|---|-------|-------|-------|
| Row 1 | Criticize (tile 0) | Refactor (tile 1) | Write Tests (tile 2) |
| Row 2 | Explain (tile 3) | Fix Bug (tile 4) | Optimize (tile 5) |
| Row 3 | Review (tile 6) | Document (tile 7) | Simplify (tile 8) |

**Dial:** Session Navigate (18 notch threshold)
**Roller:** Assign Logi native action (Volume, Zoom, etc.)

## Session Health Indicator

The ghost animation reflects Kiro's actual context window usage, read from IDE session files:

| Usage | Ghost | Meaning |
|-------|-------|---------|
| 0-60% | Normal 👻 | Healthy working range |
| 60-75% | Worried 😰 | Session getting long, context filling up |
| 75%+ | On Fire 🔥 | Start a new session — auto-summarization imminent |

Kiro auto-summarizes at 80%, so the fire animation warns you **before** context loss occurs.

### Christmas theme

From 1 December through 6 January, by your Mac's local date, all three ghosts wear a Santa hat and snow
falls behind them. The theme is picked at the start of each walk loop, so it switches on and off at
midnight by itself, without an update or a restart. Everything else stays the same: actions, health
switching, timing and tile order.

In the same window a key can show its own Christmas face: one complete image per action, with the
illustration and the label lettering made together in an image tool. The plugin shows it as-is and prints
no text on it. A key without a face keeps its normal label. While the ghost walks, pages 1 and 3 show the
ghost as before; the "Old bridge / Press to fix" face always wins. Outside the window every key shows its
normal label again.

## Development

The plugin embeds a compiled Bridge binary and auto-spawns it on load, so there's no separate service to manage. For iterating on Bridge code, run it directly from source instead.

```bash
# Build C# plugin (auto-reloads in Logi Options+)
cd KiroMxConsolePlugin && dotnet build src/KiroMxConsolePlugin.csproj

# Build without writing the .link file or reloading the installed plugin
# (worktrees, or a Mac with the packaged plugin installed)
dotnet build KiroMxConsolePlugin/src/KiroMxConsolePlugin.csproj -p:SkipPluginLink=true

# Run Bridge from source (hot iteration, instead of the embedded binary)
cd packages/bridge && npx tsx src/index.ts

# Regenerate sprites after changing ghost icons
npm run generate:sprites

# Regenerate only the Christmas sets and key faces (after changing assets/christmas/)
npm run generate:sprites -- --christmas-only

# Pipeline test without the art: a crude TEMP hat (build-release.sh refuses to package it)
npm run generate:sprites -- --christmas-only --christmas-placeholder

# Contact sheet, loop strip and GIF per set, assembled from the real 3x3 tiles
npm run preview:sprites -- --out /tmp/kirocan-previews

# Check the Christmas window edges (30 Nov, 1 Dec, 6 Jan, 7 Jan) with a fixed clock
dotnet run --project scripts/verify-season

# Recompile the embedded Bridge binary + rebuild the release plugin
./scripts/build-release.sh

# Plugin restart
pkill -f LogiPluginService; sleep 4; open -a logioptionsplus

# Check Bridge health (the token file is written by the Bridge at launch)
curl -s -H "X-Kirocan-Token: $(cat ~/.kiro-mx/bridge-token)" http://127.0.0.1:9848/health | python3 -m json.tool
```

**Where the plugin finds its sprites.** Every build copies the sets the plugin uses from
`assets/sprites/tiles/` into `KiroMxConsolePlugin/bin/<Debug|Release>/sprites/tiles/`, and the package
carries them at `sprites/tiles/<set>/`. The plugin looks next to its assembly, then in the installed
plugin folder (`~/Library/Application Support/Logi/LogiPluginService/Plugins/KiroMxConsole/sprites/tiles/`),
then in the build output named by a development `.link` file, then in `~/.kiro-mx/sprites/<set>`. It never
reads a source checkout, so after changing sprites, rebuild the plugin. The log line
`👻 Found sprites at: …` shows which folder was used.

**Christmas art.** The Christmas sets are made from three images drawn from the base images, with only
the Santa hat added:

| Christmas input | Drawn from | Produces |
|-----------------|------------|----------|
| `assets/christmas/ghost_icon_new_new.png` | `assets/ghost_icon_new_new.png` | `ghost-walk-christmas` |
| `assets/christmas/ghost_icon_worried.png` | `assets/ghost_icon_worried.png` | `ghost-walk-worried-christmas` |
| `assets/christmas/ghost_icon_onfire_new.png` | `assets/ghost_icon_onfire_new.png` | `ghost-walk-fire-christmas` |

The generator checks each one and names the file and rule when one fails:
1. PNG, square, at least 1024×1024 (the bases are 2048×2048), fully opaque.
2. Same framing as the base: the ghost's white body in the lower half keeps its size and position (within 24 px at 2048).
3. The hat stays inside the image: only background within 16 px of every edge (scaled to the image size).
4. Flat background: every border pixel within 16 per RGB channel of the border's median colour. No vignette, gradient or painted snow. Snow is drawn by code.
5. A plain Santa hat on the head that reads at about 270 px tall (3 keys); checked by eye in the previews.

**Christmas key faces.** Optional, one complete image per action at
`assets/christmas/keys/<ActionClassName>.png`, for example `ScreenshotToChat.png`. The full list of
actions, file names and today's labels is in `assets/christmas/keys/README.md`. The generator checks each
image (PNG, square, at least 256×256, fully opaque, file name is an action class name) and warns about
light corners, since rounded-corner art on white shows white corners on the square key. It writes the
packaged copy at the key size, 116×116, to `assets/sprites/keys/christmas/` (packaged at
`sprites/keys/christmas/`, about 26 KB each). The user's large source files are not packaged.
`npm run preview:sprites` also writes `key-faces-proof.png`, each face at key size next to a 3x
enlargement, for proofreading the lettering.

`assets/sprites/tiles/christmas-manifest.json` records the source, the SHA-256 of the input and whether
the placeholder hat was used. `build-release.sh` packages the Christmas sets only when they come from the
current real art. It does not require any key face; it lists which actions have one and fails only on a
face that is broken or out of date.

## Troubleshooting

| Issue | Solution |
|-------|----------|
| Permission prompts name Logi Options+ | The Bridge runs inside Logi Plugin Service, so its Accessibility and Screen Recording permissions are granted to **Logi Options+ / LogiPluginService**. Screen Record produces no frames until Screen Recording is enabled there. |
| Keys show **Bridge failed / Press to retry** or **Bridge stopped / Press to restart** | The plugin's Bridge could not start, or it stopped after starting. Logi Options+ shows the reason next to the plugin. Press any Kirocan key to try again (at most once every 5 s). The plugin log has the details: `grep -E "Failed to start bridge|Own bridge" ~/Library/Application\ Support/Logi/LogiPluginService/Logs/plugin_logs/KiroMxConsole.log`. Before 1.8 the Bridge ran on Apple Silicon Macs only; 1.8 runs on Intel too |
| Bridge not responding | Check: `curl -s -H "X-Kirocan-Token: $(cat ~/.kiro-mx/bridge-token)" http://127.0.0.1:9848/health`. If offline, restart Logi (the plugin auto-spawns the Bridge on load): `pkill -f LogiPluginService; sleep 4; open -a logioptionsplus` |
| Plugin not loading | Restart Logi: `pkill -f LogiPluginService; sleep 4; open -a logioptionsplus` |
| Non-ASCII characters garbled | Known Kiro/Electron clipboard bug when copying FROM Kiro chat. Non-English characters (ö, ü, ñ, é, etc.) get corrupted. Works fine when copying from other apps (browser, Notes, VS Code). |

## iPhone Record Setup (Optional)

The iPhone Record button lets you capture video from your iPhone and have frames automatically extracted and pasted into Kiro chat. Useful for recording physical screens, whiteboards, or devices.

**How it works:** press the iPhone Record button → a QR code opens in Preview on your Mac → scan it with the iPhone camera → the "Kiro Record" Shortcut runs with the one-time upload URL as its input → record → frames land in Kiro chat.

**Quick install:** [Download "Kiro Record" Shortcut](https://www.icloud.com/shortcuts/35e72104496f401d8c7d1aeef93135d8) → Open on iPhone.

> Keep the name exactly **Kiro Record**. The QR code's deep link finds the Shortcut by name, so an existing Shortcut with that name will make iOS import this one as "Kiro Record 1" and the scan will keep launching the old one.

<p align="center">
  <img src="assets/Shortcut-1.png" alt="Kiro Record Shortcut, first half" width="280">
  <img src="assets/Shortcut-2.png" alt="Kiro Record Shortcut, second half" width="280">
</p>

**Manual Shortcut setup:**

1. Open **Shortcuts** app on iPhone
2. Create a new Shortcut named "Kiro Record". In its details set **Receive** to **Text** from **Share Sheet**
3. Add these actions:
   - **Get text from** → `Shortcut Input`
   - **Take video with** back camera (~5 seconds)
   - **Get Contents of URL**: URL = the `Text` variable, Method: POST, Request Body: File, File = `Video`
   - **Get** `Value` for `ok` in `Contents of URL`
   - **If** `Dictionary Value` has any value → **Show Notification** "📱 Sent to Kiro!"
   - **Otherwise** → **Show Notification** "⚠️ Upload failed" plus `Contents of URL`
4. Add Shortcut to Home Screen widget or Action Button for quick access

The `ok` check is what makes failures visible: an unconditional notification claims success even when
the upload returned 404 or 415.

**Network:** iPhone and Mac must be on the same Wi-Fi network. The upload URL is single-use, so you scan the QR code each time you capture.

**First use:** Allow incoming connections for `mxkiro-bridge` when the macOS firewall dialog appears.

See `docs/iphone-shortcut-setup.md` for detailed instructions.

## Known Limitations

- **macOS only** — relies on AppleScript and CGEvent for IDE interaction
- **Clipboard trade-off** — prompts and screenshots use clipboard for paste
- **Non-ASCII clipboard** — clipboard copy from Kiro chat corrupts non-English characters (Kiro/Electron bug)
- **Multi-session animation** — the ghost follows the Kiro session file that changed last. With two Kiro windows answering at once it may stop when the first answer ends, and it never walks more than 2 minutes after both have ended
- **Nested scroll areas** — CGEvent scroll targets element under cursor, can't reliably target chat panel only
- **Keys stay active under the walking ghost** — while the ghost walks across pages 1 and 3, those keys still run their action when pressed. Each key shows its label faintly over the ghost so you can find it, Stop included (tile 5 on page 1). Pre-existing behaviour, tracked for a later release
- **Don't edit Kirocan key icons in Options+** — any change in Options+ "Edit icon" for a Kirocan key, including **Reset icon to default**, saves a frozen copy of the key image in your Logi profile. Options+ then shows that copy instead of Kirocan's live image, so the ghost stops walking on that key and a Christmas face stays after 6 January. To undo it, quit Logi Options+, delete that key's `$KiroMxConsole___<action>.ict` file in `~/Library/Application Support/Logi/LogiPluginService/Applications/<device>/<app>/Profiles/<id>/ActionIcons/`, and restart Logi Plugin Service (`pkill -f LogiPluginService; sleep 4; open -a logioptionsplus`). Kirocan images already fill the whole key through the plugin's icon template; no icon setting is needed
- **Screenshot delay with the floating thumbnail** — with the macOS floating thumbnail on (the default), Screenshot attaches after about 5 s, when the thumbnail goes away. Turn off **Show Floating Thumbnail** in the Cmd+Shift+5 Options menu for an instant attach
- **Screenshot thumbnail turned off by 1.7.1 or earlier** — those versions switched off the macOS floating screenshot thumbnail (`com.apple.screencapture show-thumbnail`) at every Bridge start and never switched it back. Since 1.8 Kirocan does not touch this setting. To restore the macOS default, run `defaults delete com.apple.screencapture show-thumbnail` in Terminal

## Project Structure

```
mxkiro-mac/
├── KiroMxConsolePlugin/     # C# Logi Plugin (LCD animations, buttons, dial)
│   └── src/
│       ├── Actions/         # Button commands, dial adjustments
│       ├── Animation/       # Ghost walk animation manager
│       ├── Bridge/          # HTTP client to Bridge
│       └── Helpers/         # Logging utilities
├── packages/
│   ├── bridge/              # Node.js Bridge service
│   │   └── src/
│   │       ├── index.ts          # Main orchestrator
│   │       ├── http-server.ts    # HTTP endpoints
│   │       ├── shortcut-executor.ts  # AppleScript automation
│   │       ├── acp-client.ts     # Kiro CLI ACP connection
│   │       └── session-monitor.ts    # Session file reader
│   └── shared/              # Shared types and constants
├── assets/                  # Ghost icons and sprite sheets
│   ├── christmas/           # Santa-hat art for the Christmas sets, keys/ for the optional key faces
│   └── sprites/             # tiles/: 3x3 walk tiles, keys/christmas/: key faces (both packaged)
├── scripts/                 # Sprite generator and preview, release build, season check
└── .kiro/                   # Hooks and steering files
```

## License

Apache License 2.0 - see [LICENSE](LICENSE) for details.
