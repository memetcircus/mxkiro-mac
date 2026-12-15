# iPhone Shortcut Setup — Kiro Record

The iPhone Record button lets you capture a photo or a short video with your iPhone and have it land in the Kiro chat input on your Mac.

The upload URL is generated fresh on every button press and is valid for one upload only, so it is never typed into the Shortcut. Your Mac shows it as a QR code and your iPhone reads it from there.

## How a capture works

1. Press the **iPhone Record** button on the MX Console.
2. A QR code opens in **Preview** on your Mac.
3. Point the **iPhone camera** at it and tap the notification that appears.
4. iOS launches the **"Kiro Record"** Shortcut with the upload URL as its Shortcut Input.
5. Capture the photo/video. It uploads to your Mac, and the receiver closes.
6. Confirm on the Mac: a **Kirocan iPhone Upload** dialog shows the sender's IP address, Photo or Video, the size and a preview. Click **Paste into Kiro** to attach it to the Kiro chat input, or **Discard** (the default) to delete it.
7. Type your prompt in Kiro and press Enter.

Because the URL is single-use, you scan the QR code again for every capture. You have 60 seconds from the button press to finish the upload.

## Prerequisites

- iPhone with iOS 16+ (Shortcuts app built-in)
- Mac and iPhone on the **same Wi-Fi network**, the one the Mac currently uses (its active network)
- Kirocan plugin installed (the Bridge starts with it); for development, `npx tsx packages/bridge/src/index.ts`
- `ffmpeg` on the Mac for video frame extraction (`brew install ffmpeg`)

## Step 1: Create the "Kiro Record" Shortcut

**Quick install:** [Download "Kiro Record" Shortcut](https://www.icloud.com/shortcuts/35e72104496f401d8c7d1aeef93135d8)

> Keep the name exactly **Kiro Record**. The QR code encodes a deep link that finds the Shortcut by
> name, so if you already have a Shortcut with that name, iOS will import this one as "Kiro Record 1"
> and the QR scan will keep launching your old one. Rename or delete the old copy first.

<p align="center">
  <img src="../assets/Shortcut-1.png" alt="Kiro Record Shortcut, first half" width="280">
  <img src="../assets/Shortcut-2.png" alt="Kiro Record Shortcut, second half" width="280">
</p>

**Or create it manually.** Open the **Shortcuts** app on your iPhone and create a Shortcut named
exactly **"Kiro Record"**. In its details (the `⌄` next to the name), set **Receive** to **Text**
from **Share Sheet**, and for "If there's no input" choose **Stop and Respond** with a message such
as "No extracted url".

### Actions (in order):

1. **Get text from** → `Shortcut Input`
2. **Take video with** Back camera (or **Take Photo** if you only want stills)
   - Show Camera Preview: ON
   - *(photo only, optional)* **Resize Image** → Width `1280`, then **Convert Image** → JPEG, Quality 80%
3. **Get Contents of URL**
   - URL: the `Text` variable from step 1 — do not type a host or path
   - Method: **POST**
   - Request Body: **File**
   - File: the `Video` variable from step 2 (or the converted image)
4. **Get** `Value` **for** `ok` **in** `Contents of URL`
5. **If** `Dictionary Value` **has any value**
   - **Show Notification** → "📱 Sent to Kiro!"
6. **Otherwise**
   - **Show Notification** → "⚠️ Upload failed — press the button again." plus `Contents of URL`
7. **End If**

Steps 4-6 are what makes a failure visible. A plain unconditional notification reports success even
when the upload returned 404 or 415, because the notification action does not look at the response.
On success the Bridge answers JSON such as `{"type":"video","size":8028489,"ok":true}`; on failure
the body is not JSON, so `ok` has no value and the Otherwise branch shows the real response.

The name must match "Kiro Record" — the QR code encodes a `shortcuts://run-shortcut?name=Kiro%20Record&input=text:<url>` deep link, and iOS matches the Shortcut by name.

## Step 2: If the camera scan does not launch Shortcuts

Some iOS camera/scanner setups will not follow a `shortcuts://` link. The upload URL always ends in a **16-character token** (for example `K7M2QTXA4PZRHW6B`). It is longer than before, but it can still be typed by hand. The alphabet avoids look-alike characters, so there is no `0`, `1`, `8` or `9` to confuse.

To use it:

1. Run the "Kiro Record" Shortcut manually from the Home Screen, widget or Action Button.
2. When it asks for input, type the upload URL `http://<mac-ip>:9849/u/<TOKEN>`, for example `http://192.168.1.23:9849/u/K7M2QTXA4PZRHW6B`.

Where to read it: the macOS notification shown at the button press prints the full upload URL. Your scanner usually shows the scanned link as text too, and the URL is the part after `input=text:`.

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

> "Do you want the application 'mxkiro-bridge' to accept incoming network connections?"

Click **Allow**. This permits your iPhone to reach the receiver on port 9849 while it is open.

If you accidentally clicked "Deny":

1. Open System Settings → Network → Firewall → Options
2. Find "mxkiro-bridge" in the list and set it to "Allow incoming connections"

## What the receiver accepts

- Only `POST` to the exact one-time path `/u/<token>`; every other path returns 404 and repeated bad requests close the receiver.
- Only `image/*`, `video/*` or `multipart/form-data` bodies, and the file's leading bytes must match a real image or video signature.
- Maximum 10 MB for a photo, 50 MB for a video.
- Only on the IPv4 address of the Mac's active network (the one the QR code shows), never on every interface.
- One successful upload, then the receiver shuts down. It also shuts down after 60 seconds.
- Nothing is pasted until you click **Paste into Kiro** in the confirmation on the Mac. **Discard**, Escape or letting the dialog wait 60 seconds deletes the file.

## Troubleshooting

### Scanning the QR code does nothing
- Use the built-in Camera app (or Control Center's Code Scanner) and tap the banner it shows.
- If iOS refuses to open the Shortcuts link, use the typed URL fallback above.

### "Connection refused" on iPhone
- The iPhone must be on the Mac's active network: the receiver listens only on the address in the QR code. If the Mac uses Ethernet and the iPhone a different Wi-Fi, or a VPN is in the way, the upload cannot connect
- Check the Bridge is running: `curl -s -H "X-Kirocan-Token: $(cat ~/.kiro-mx/bridge-token)" http://127.0.0.1:9848/health`
- Check macOS firewall allows node

### "Not found" / 404 on upload
- The URL was already used, or the window expired. Press the button again and scan the new QR code.

### "Timed out" notification on Mac
- You have 60 seconds to capture and upload after pressing the button
- Press the button again to start a new window

### Nothing pasted

- The confirmation on the Mac was discarded, closed or left for 60 seconds; the file was deleted. Press the button again.
- The dialog may be behind other windows when Logi Plugin Service may not control System Events. Look for **Kirocan iPhone Upload** in the Dock or with Cmd+Tab.

### Media doesn't appear in Kiro
- Make sure Kiro IDE is running
- Check System Settings → Privacy & Security → Accessibility includes **Logi Options+ / LogiPluginService**, which is the process the Bridge runs inside
- Try pressing the button again

### Video frames missing
- `ffmpeg` must be installed (`brew install ffmpeg`); frames are extracted at 1fps, max 8
