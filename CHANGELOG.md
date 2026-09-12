# Changelog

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
