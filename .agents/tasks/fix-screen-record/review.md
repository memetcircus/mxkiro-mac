# Review — fix-screen-record (4fde062)

Diff reviewed: `git diff main...HEAD` in `.worktrees/fix-screen-record` — 4 files, +135/-18
(`packages/bridge/src/logger.ts` new, `shortcut-executor.ts`, `index.ts`, `docs/INSTALL.md`).

## Root cause: supported

The commit names the cause as a macOS TCC denial: `screenRecordToChat()` captures with
`/usr/sbin/screencapture -x` (shortcut-executor.ts:450), which requires Screen Recording
permission for the calling process; the Bridge is a child of Logi Plugin Service, and the
recorded TCC query shows `kTCCServiceScreenCapture|com.logi.pluginservice|0` (denied).
Denied, `screencapture` writes no file.

The diff and surrounding code back this up:
- Pre-fix, both the capture and resize `exec()` callbacks were `() => resolve()`, so a missing
  PNG was never noticed; the `.jpg` glob then matched nothing and the only user-visible output
  was the old `Sending 0 frames to Kiro...` notification (old line 510). That matches the
  observed symptom exactly.
- It also explains why the user's Screen Capture button still works: `screenshotToChat()`
  captures by posting `Cmd+Shift+4` through CGEvent and watching the Desktop
  (shortcut-executor.ts:573-616), i.e. the system screenshot UI does the capture, so no TCC
  grant on the Bridge is needed. Only the programmatic `screencapture -x` path needs it.

Alternative causes are ruled out correctly:
- Media guard: `isMediaBlocked()` (index.ts:77) is only consumed by
  `httpServer.setMediaState(...)` (index.ts:261) and surfaced via `/health`; nothing in the
  screen-record path refuses or truncates media. Ruled out.
- ffmpeg/ffprobe: not referenced anywhere in `screenRecordToChat()`; only the iPhone video
  path uses them.
- v1.7 hardening: the path has no internal self-call, no spawned helper HTTP hop and no GET
  form; `POST /screen-record` (http-server.ts:311) just calls the handler, and the plugin log
  already proves the button → POST hop works.

## Zero-frame path now reports why

- Per-frame failure is detected on three signals: non-zero exit, missing file, zero-byte file
  (shortcut-executor.ts:450-453) and logged with the real stderr/error text (:459).
- Zero captured frames logs `Screen record captured 0 of N frames — <reason>`, raises a sound
  notification naming the reason plus the exact System Settings path, removes the temp dir and
  rejects (:470-480). The rejection is caught at index.ts:428, so no unhandled rejection.
- Partial success is no longer silently lost: failed frames are skipped and the survivors are
  still sent, and a `sips` conversion failure falls back to the PNG (:497-504) instead of
  dropping the frame — the same fallback `screenshotToChat` uses. Scope is proportionate.
- The implementer demonstrated the failure branch by pointing the capture binary at a
  nonexistent path in a `/tmp` copy of `dist`: 5 per-frame errors, the aggregate error, the
  notification, temp cleanup and a rejected promise.

## Modes

`screenRecordToChat()` offers exactly Quick (5 frames / 500 ms) and Long (10 frames / 800 ms),
plus Cancel (:406-418). Both go through the single capture loop, so both were affected and both
are fixed by the same change. Recorded real runs: Quick → `Captured 5/5 frames`, 5 JPEGs at
1280x720 ~167-170 KB; Long → `Captured 10/10 frames`, 10 JPEGs ~234-237 KB. Requirement 4 is
answered.

## Logging addition

`logger.ts` is 75 lines: mirrors `console.log/warn/error` into `~/.kiro-mx/bridge.log`, 1 MB
single rotation, mode 0600, every failure path swallowed so logging cannot take the Bridge down,
installed as the first statement in `index.ts`. Console output is preserved for standalone runs.
No secret leaks into the file: no `console.*` call in the bridge emits the control token, the
minted upload token or the QR payload (only `index.ts:499` mentions the port). Stayed small and
stayed out of `~/.kiro-mx/config.json`.

## v1.7 hardening intact

`http-server.ts` and `auth.ts` are untouched by the diff. Bind is still `server.listen(this.port,
'127.0.0.1')` (http-server.ts:354), `/screen-record` is still POST-only behind the token check,
no free-text prompt was introduced, and no WebSocket server was added.

## Verification evidence

Recorded in the commit message: `npm run build` for `packages/shared` and `packages/bridge`
passes (root `npm run build` still fails on `packages/kiro-power` having no build script —
pre-existing, untouched); two real recordings with frame files listed and counted; the forced
failure branch; the log file written at 0600. The implementer states plainly that their own
process inherited a granted Screen Recording context, so the permission denial was not
reproduced locally and the user must confirm on hardware after granting Logi Options+ Screen
Recording and restarting it. That is the honest disclosure requirement 3 asked for, not a false
success claim. Scratch artifacts were removed and the installed plugin was left alone.

## Blockers

None.

Non-blocking note (not a requested change): `showNotification` escapes only `"` before
interpolating into a single-quoted `osascript -e` string (shortcut-executor.ts:874-877). The
reasons fed to it come from fixed constant paths, so no single quote can reach it today, and the
helper is pre-existing and unchanged by this diff.

Verdict: APPROVED.
