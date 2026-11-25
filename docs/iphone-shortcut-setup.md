# iPhone Shortcut Setup — Kiro Record

The iPhone Record button lets you capture a photo or a short video with your iPhone and have it land in the Kiro chat input on your Mac.

The upload URL is generated fresh on every button press and is valid for one upload only, so it is never typed into the Shortcut. Your Mac shows it as a QR code and your iPhone reads it from there.

## How a capture works

1. Press the **iPhone Record** button on the MX Console.
2. A QR code opens in **Preview** on your Mac.
3. Point the **iPhone camera** at it and tap the notification that appears.
4. iOS launches the **"Kiro Record"** Shortcut with the upload URL as its Shortcut Input.
5. Capture the photo/video. It uploads to your Mac and is pasted into the Kiro chat input.
6. Type your prompt in Kiro and press Enter.

Because the URL is single-use, you scan the QR code again for every capture. You have 60 seconds from the button press to finish the upload.

## Prerequisites

- iPhone with iOS 16+ (Shortcuts app built-in)
- Mac and iPhone on the **same Wi-Fi network**
- Kirocan plugin installed (the Bridge starts with it); for development, `npx tsx packages/bridge/src/index.ts`
- `ffmpeg` on the Mac for video frame extraction (`brew install ffmpeg`)

## Step 1: Create the "Kiro Record" Shortcut

**Quick install:** [Download "Kiro Record" Shortcut](https://www.icloud.com/shortcuts/77cf9e0d6118431d99fcb7f955b2cc55)

> Maintainer note: the iCloud link above still points at the pre-v1.7 Shortcut with a hardcoded Mac hostname. It must be re-published with the Shortcut-Input version described below before this link is handed to users.

<p align="center">
  <img src="../assets/Kiro_Record_Shortcut.png" alt="Kiro Record Shortcut configuration" width="300">
</p>

**Or create it manually.** Open the **Shortcuts** app on your iPhone, create a Shortcut named exactly **"Kiro Record"**, and in its details turn on **Accept Shortcut Input** with type **Text**.

### Actions (in order):

1. **Record Video** (or **Take Photo** if you only want stills)
   - Camera: Back
   - Show Camera Preview: ON
2. *(photo only, optional)* **Resize Image** → Width `1280`, then **Convert Image** → JPEG, Quality 80%
3. **Get Contents of URL**
   - URL: **Shortcut Input** (tap the URL field and pick the `Shortcut Input` variable — do not type a host or path)
   - Method: POST
   - Request Body: File
   - File: *(the recorded video / converted image)*
4. **Show Notification** *(optional)*
   - Body: "📱 Sent to Kiro!"

The name must match "Kiro Record" — the QR code encodes a `shortcuts://run-shortcut?name=Kiro%20Record&input=text:<url>` deep link, and iOS matches the Shortcut by name.

## Step 2: If the camera scan does not launch Shortcuts

Some iOS camera/scanner setups will not follow a `shortcuts://` link. The upload URL always ends in a **6-character token** (for example `K7M2QT`), short enough to type by hand. The alphabet avoids look-alike characters, so there is no `0`, `1`, `8` or `9` to confuse.

To use it:

1. Run the "Kiro Record" Shortcut manually from the Home Screen, widget or Action Button.
2. When it asks for input, type `http://<your-mac>.local:9849/u/<TOKEN>`.

Where to read the token: your scanner usually shows the scanned link as text, and the URL is the part after `input=text:`. If your Mac could not open Preview at all, the macOS notification instead prints the full upload URL and the token directly.

A token is only valid for the 60-second window of the button press it belongs to.

## Step 3: Add a Quick Trigger

Optional, for the typed-token fallback and for re-running the Shortcut:

| Trigger | How |
|---------|-----|
| Home Screen widget | In Shortcuts → long-press the shortcut → Add to Home Screen |
| Action Button (iPhone 15 Pro+) | Settings → Action Button → Shortcut → select "Kiro Record" |
| Control Center (iOS 18+) | Settings → Control Center → Add Shortcut |
| Lock Screen widget | Edit Lock Screen → add Shortcuts widget |

## Step 4: macOS Firewall (First Time Only)

The first time the upload receiver starts, macOS may ask:

> "Do you want the application 'node' to accept incoming network connections?"

Click **Allow**. This permits your iPhone to reach the receiver on port 9849 while it is open.

If you accidentally clicked "Deny":

1. Open System Settings → Network → Firewall → Options
2. Find "node" in the list and set it to "Allow incoming connections"

## What the receiver accepts

- Only `POST` to the exact one-time path `/u/<token>`; every other path returns 404 and repeated bad requests close the receiver.
- Only `image/*`, `video/*` or `multipart/form-data` bodies, and the file's leading bytes must match a real image or video signature.
- Maximum 10 MB for a photo, 50 MB for a video.
- One successful upload, then the receiver shuts down. It also shuts down after 60 seconds.

## Troubleshooting

### Scanning the QR code does nothing
- Use the built-in Camera app (or Control Center's Code Scanner) and tap the banner it shows.
- If iOS refuses to open the Shortcuts link, use the typed 6-character token fallback above.

### "Connection refused" on iPhone
- Check Mac and iPhone are on the same Wi-Fi network
- Check the Bridge is running: `curl -s -H "X-Kirocan-Token: $(cat ~/.kiro-mx/bridge-token)" http://127.0.0.1:9848/health`
- Check macOS firewall allows node

### "Not found" / 404 on upload
- The URL was already used, or the window expired. Press the button again and scan the new QR code.

### "Timed out" notification on Mac
- You have 60 seconds to capture and upload after pressing the button
- Press the button again to start a new window

### Media doesn't appear in Kiro
- Make sure Kiro IDE is running
- Check System Settings → Privacy & Security → Accessibility includes the Bridge ("node")
- Try pressing the button again

### Video frames missing
- `ffmpeg` must be installed (`brew install ffmpeg`); frames are extracted at 1fps, max 8
