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

## Step 3 — Open Kiro

Bring Kiro to the front. The keypad switches to the **Kirocan for Mac** application in Logi Options+, which comes with the full Kirocan layout on three pages. You do not need to assign the keys yourself.

Kirocan actions also work in every other profile. Assign **Ask Kiro** on your Logi **default profile** (Options+ → your MX Creative Console → Actions tab → **Kirocan for Mac** category), so it is there while another app such as Chrome is in front.

With Kiro in front, the Dialpad and Actions Ring show the empty Kirocan for Mac entry; assign actions there if you want them in Kiro.

**Done.** Bridge runs automatically whenever the plugin is loaded.

## Upgrading from 1.8.1 or older

After updating, Logi Options+ lists your manual **Kiro** application and **Kirocan for Mac**. Kirocan for Mac is used whenever Kiro is in front and starts with the bundled layout. The manual entry and its layout are kept, unused; you can remove it yourself.

- Keep your own layout: manual Kiro entry → three dots → **Export profile**, then Kirocan for Mac → three dots → **Import profile**.
- Default layout again: Kirocan for Mac → three dots → **Add profile** (not **Add empty profile**).
- Actions on your default profile, such as Ask Kiro, keep working.

## Upgrading from 1.6 or older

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

---

## Optional — iPhone Record

See the [iPhone Shortcut setup guide](iphone-shortcut-setup.md) to capture video from your iPhone directly into Kiro chat.

**Requires:** iPhone and Mac on the same Wi-Fi network + `ffmpeg` installed (`brew install ffmpeg`). Pressing the button opens a QR code on your Mac; scanning it with the iPhone camera starts the capture Shortcut with a one-time upload URL.

## What this plugin exposes on your network

Nothing, except while you are sending a capture from your iPhone.

- **Control port (9848)** — bound to `127.0.0.1` only, so no other device can reach it. Every request must carry the random per-launch token the Bridge writes to `~/.kiro-mx/bridge-token` (mode `0600`); requests carrying a browser `Origin` header or a non-loopback `Host` header are rejected, state-changing calls are `POST`, and buttons send fixed prompt ids rather than free text.
- **No WebSocket port** — the WebSocket server the Bridge used to run has been removed entirely.
- **iPhone upload receiver (9849)** — the only network-reachable port, open only while the iPhone Record button is waiting: it closes after one upload or 60 seconds. It listens only on the Mac's active network address. The URL carries a one-time 16-character token (`http://<mac-ip>:9849/u/<token>`) shown to your iPhone as a QR code, other paths are refused, and the uploaded file's leading bytes are validated as a real image or video (10 MB photo / 50 MB video cap). Each upload is pasted only after you confirm it on the Mac (sender IP, type, size, preview); **Discard** is the default and deletes the file.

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
