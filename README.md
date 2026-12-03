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
- **Kiro Hooks** — IDE events (`promptSubmit`, `agentStop`) notify Bridge of state changes
- **AppleScript** — Keyboard simulation for Kiro IDE interaction (Cmd+L, Ctrl+C, Cmd+Shift+4, etc.)

## What this plugin exposes on your network

Nothing, except for the few seconds you are sending a capture from your iPhone.

- **Control port (9848)** — bound to `127.0.0.1` only, so it is not reachable from your network. Every request must carry a random token that the Bridge mints at each launch and writes to `~/.kiro-mx/bridge-token` with `0600` permissions. Requests with a browser `Origin` header or a non-loopback `Host` header are rejected, and all state-changing calls are `POST`. Buttons send fixed prompt ids, never free text, so a local caller cannot choose what Kiro is told to do.
- **No WebSocket port** — the WebSocket server the Bridge used to run has been removed entirely.
- **iPhone upload receiver (9849)** — the only port reachable from your Wi-Fi, and only while you are using the iPhone Record button. It opens when you press the button and closes after one upload or 60 seconds, whichever comes first. Its URL contains a one-time token (`http://<your-mac>.local:9849/u/<token>`) delivered to your iPhone as a QR code on your Mac screen; a request to any other path is refused. The uploaded file's leading bytes are checked against known image and video signatures, and oversized uploads are rejected (10 MB for photos, 50 MB for video).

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

**Step 3 — Assign buttons**

Open Logi Options+ → your MX Creative Console → Actions tab → drag actions from the **Kirocan for Mac** category onto your buttons.

**Done.** Press any button and Kiro responds — no setup scripts.

> Optional: iPhone Record needs `ffmpeg` (`brew install ffmpeg`) and a one-time iPhone Shortcut. See [iPhone Record Setup](#iphone-record-setup-optional).

### Upgrading from 1.6 or older

A Bridge from 1.6 or earlier listens on every network interface without a token, and it keeps port 9848 even after you install 1.7 — the new plugin then refuses to take it over and logs `Port 9848 is held by an unauthenticated Bridge`. Stop the old one once:

```bash
# Only if you ever ran scripts/install.sh — it installs a KeepAlive launch agent
launchctl unload ~/Library/LaunchAgents/com.mxkiro.bridge.plist 2>/dev/null
rm -f ~/Library/LaunchAgents/com.mxkiro.bridge.plist

# Kill any leftover Bridge process
pkill -f mxkiro-bridge

# Nothing should be listening any more
lsof -nP -iTCP:9848 -sTCP:LISTEN
lsof -nP -iTCP:9847 -sTCP:LISTEN
```

Then reload the plugin (restart Logi Options+). The 1.7 Bridge starts itself, bound to `127.0.0.1` only.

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
npx tsx scripts/generate-sprites.ts

# 4. Compile the Bridge binary + build the plugin
./scripts/build-release.sh

# 5. Restart Logi Plugin Service to load the plugin
pkill -f LogiPluginService; sleep 4; open -a logioptionsplus
```

The build creates a `.link` file so Logi Plugin Service loads from the build output, and embeds the compiled Bridge binary — no LaunchAgent or terminal process needed. Then assign actions in Logi Options+ under the **Kirocan for Mac** category.

## LCD Button Layout (Recommended)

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

## Development

The plugin embeds a compiled Bridge binary and auto-spawns it on load, so there's no separate service to manage. For iterating on Bridge code, run it directly from source instead.

```bash
# Build C# plugin (auto-reloads in Logi Options+)
cd KiroMxConsolePlugin && dotnet build src/KiroMxConsolePlugin.csproj

# Run Bridge from source (hot iteration, instead of the embedded binary)
cd packages/bridge && npx tsx src/index.ts

# Regenerate sprites after changing ghost icons
npx tsx scripts/generate-sprites.ts

# Recompile the embedded Bridge binary + rebuild the release plugin
./scripts/build-release.sh

# Plugin restart
pkill -f LogiPluginService; sleep 4; open -a logioptionsplus

# Check Bridge health (the token file is written by the Bridge at launch)
curl -s -H "X-Kirocan-Token: $(cat ~/.kiro-mx/bridge-token)" http://127.0.0.1:9848/health | python3 -m json.tool
```

## Troubleshooting

| Issue | Solution |
|-------|----------|
| Permission prompts name Logi Options+ | The Bridge runs inside Logi Plugin Service, so its Accessibility and Screen Recording permissions are granted to **Logi Options+ / LogiPluginService**. Screen Record produces no frames until Screen Recording is enabled there. |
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
- **Multi-session animation** — when multiple sessions are active, animation reflects any working session
- **Nested scroll areas** — CGEvent scroll targets element under cursor, can't reliably target chat panel only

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
├── scripts/                 # Sprite generator, install scripts
└── .kiro/                   # Hooks and steering files
```

## License

Apache License 2.0 - see [LICENSE](LICENSE) for details.
