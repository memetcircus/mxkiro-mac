# How to Install (macOS)

## Step 1 — Install the Plugin

Download `Kirocan-for-Mac.lplug4` from [Releases](https://github.com/memetcircus/mxkiro-mac/releases) (or the [Logi Marketplace](https://marketplace.logi.com)) and double-click to install.

The plugin includes an embedded Bridge service that starts automatically — no terminal, no Node.js, no .NET SDK needed.

## Step 2 — Grant macOS Permissions

On first button press, macOS will ask "node wants access" → **Click "Allow"**.
- **Accessibility** (for keyboard shortcuts)
- **Screen Recording** (for screenshots)

**Screen Record** captures the screen from the Bridge itself, and macOS credits that to the app that launched it. If Screen Record reports that no frames were captured, open **System Settings → Privacy & Security → Screen & System Audio Recording**, enable **Logi Options+**, and restart Logi Options+.

<p align="center">
  <img src="../assets/node_permission.png" alt="Allow node to control System Events" width="400">
</p>

## Step 3 — Assign Buttons

Open Logi Options+ → your MX Creative Console → Actions tab → drag buttons from the **Kirocan for Mac** category.

**Done.** Bridge runs automatically whenever the plugin is loaded.

## Upgrading from 1.6 or older

A Bridge from 1.6 or earlier has no token and listens on every network interface. If it is still running it keeps port 9848, the 1.7 plugin refuses to adopt it (the plugin log says `Port 9848 is held by an unauthenticated Bridge`) and buttons stay dead. Stop the old Bridge once:

```bash
# Only if you ever ran scripts/install.sh — it installs a KeepAlive launch agent
launchctl unload ~/Library/LaunchAgents/com.mxkiro.bridge.plist 2>/dev/null
rm -f ~/Library/LaunchAgents/com.mxkiro.bridge.plist

# Kill any leftover Bridge process
pkill -f mxkiro-bridge

# Both must print nothing
lsof -nP -iTCP:9848 -sTCP:LISTEN
lsof -nP -iTCP:9847 -sTCP:LISTEN
```

Restart Logi Options+ afterwards; the 1.7 Bridge starts itself on `127.0.0.1` only.

---

## Optional — iPhone Record

See the [iPhone Shortcut setup guide](iphone-shortcut-setup.md) to capture video from your iPhone directly into Kiro chat.

**Requires:** iPhone and Mac on the same Wi-Fi network + `ffmpeg` installed (`brew install ffmpeg`). Pressing the button opens a QR code on your Mac; scanning it with the iPhone camera starts the capture Shortcut with a one-time upload URL.

## What this plugin exposes on your network

Nothing, except while you are sending a capture from your iPhone.

- **Control port (9848)** — bound to `127.0.0.1` only, so no other device can reach it. Every request must carry the random per-launch token the Bridge writes to `~/.kiro-mx/bridge-token` (mode `0600`); requests carrying a browser `Origin` header or a non-loopback `Host` header are rejected, state-changing calls are `POST`, and buttons send fixed prompt ids rather than free text.
- **No WebSocket port** — the WebSocket server the Bridge used to run has been removed entirely.
- **iPhone upload receiver (9849)** — the only network-reachable port, open only while the iPhone Record button is waiting: it closes after one upload or 60 seconds. The URL carries a one-time token (`http://<your-mac>.local:9849/u/<token>`) shown to your iPhone as a QR code, other paths are refused, and the uploaded file's leading bytes are validated as a real image or video (10 MB photo / 50 MB video cap).

## Verify Bridge is Running

```bash
curl -s -H "X-Kirocan-Token: $(cat ~/.kiro-mx/bridge-token)" http://127.0.0.1:9848/health
```

Should return `{"status":"ok",...}`

## Troubleshooting

| Issue | Solution |
|-------|----------|
| Buttons do nothing | Check if Bridge is running: `curl -s -H "X-Kirocan-Token: $(cat ~/.kiro-mx/bridge-token)" http://127.0.0.1:9848/health`. If not, restart Logi Options+. |
| Permission dialog for Logi Options+ | Click "Allow" — needed for keyboard automation. Screen Record also needs Screen Recording enabled for Logi Options+ in Privacy & Security |
| iPhone Record timeout | Ensure iPhone and Mac on same Wi-Fi. Check hostname in Shortcut URL. |

## Support

[github.com/memetcircus/mxkiro-mac/issues](https://github.com/memetcircus/mxkiro-mac/issues)
