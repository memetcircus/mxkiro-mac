# Shipping a ready-made button profile with Kirocan

Read-only investigation. Repo `/Users/akif/Projects/mxkiro`, branch `main`, commit `873b604`.
Machine: Logi Plugin Service 6.4.2.3414, Logi Options+ 2.9.1013853, logiplugintool 6.1.4.22672.

## Summary answer

**Yes, and it is a supported, documented, first-party mechanism.** A plugin package can carry a
default application profile. Logi Plugin Service picks it up when it creates an application profile,
so the nine keys (and the dial, on the Dialpad) land pre-assigned with no user drag-and-drop and no
terminal commands.

The exact mechanism, verified both locally and in Logitech's docs:

- Put `profiles/DefaultProfile70mac.lp5` in the `.lplug4` package root (next to `bin/` and
  `metadata/`). `70` = MX Creative Keypad; `71` = MX Creative Dialpad (for the Session Navigate
  dial); `72` = Actions Ring. The `mac` postfix scopes it to macOS.
- The file is a zip archive produced by **Export profile** in Logi Options+. Its internal package
  type is `Profile5` and its own extension is `.lp5`.
- `logiplugintool pack` includes the directory and `logiplugintool verify` passes — I ran both.

**There is one hard precondition, and it is a real change to the plugin's shape.** The default-profile
path only fires for an **application plugin**. Kirocan is currently a universal plugin
(`HasNoApplication => true`, `HasApplication` commented out in the YAML), and the "Kiro" entry in the
user's Options+ is a hand-added custom application with `hasNativePlugin: false`. For that
application, Logi Plugin Service has no plugin to ask for a default profile. So shipping a profile
means binding the plugin to the Kiro IDE bundle id `dev.kiro.desktop` and declaring
`HasApplication`.

**The profile is a correctness feature, not just convenience.** Each animated action hard-codes its
ghost tile index in its constructor (`AnimatedPromptCommand(..., tileIndex: 0..8)`), so a key shows
the wrong slice of the 3x3 ghost unless it sits on the matching physical key. A shipped profile makes
the alignment guaranteed; manual setup cannot. The manual burden it removes is 27 keys across three
pages plus the dial — and on this very machine the live profile shows the gap: only two of the three
pages exist and the dial is unassigned.

There is **no SDK API** for a plugin to assign keys at runtime. Options+/the user own key assignment;
the package-level default profile is the only hook.

---

## Evidence

### 1. The package-level default profile (question 1)

Official documentation:
[Default Application Profiles](https://logitech.github.io/actions-sdk-docs/csharp/plugin-features/default-application-profiles/)
(Logi Actions SDK docs, no publication date shown). It states that default application profiles
should be used only with application plugins; that the service uses the plugin's default profile when
creating an application profile and falls back to an empty profile otherwise; that an updated default
profile does **not** overwrite an existing user profile but becomes the template for newly created
ones; that the recommended location is the `profiles` subdirectory of the plugin package root; and
that the per-device file names are `DefaultProfile70.lp5` (MX Creative Keypad),
`DefaultProfile71.lp5` (MX Creative Dialpad), `DefaultProfile72.lp5` (Actions Ring), with `win`/`mac`
postfixes for OS-specific variants. Content was rephrased for compliance with licensing restrictions.

Confirmed locally against the shipped SDK, which is what actually runs:

- `Loupedeck.PluginPackage.ProfilesDirectoryName = "profiles"` — a **public const** in
  `PluginApi.dll` (`/Applications/Utilities/LogiPluginService.app/Contents/MonoBundle/PluginApi.dll`,
  decompiled line 87955). Public and documented, which matters because the Plugin Approval Guidelines
  forbid using undocumented PluginApi members.
- `Loupedeck.CommonStrings.DefaultProfileFileName = "DefaultProfile"` — read by reflection from the
  installed `PluginApi.dll`.
- `PluginPackage.FindDefaultProfileFilePath(DeviceType)` → `FindProfileFilePath(deviceType,
  "DefaultProfile")`, which looks in `Path.Combine(PluginPackageDirectoryPath, "profiles")`.
- `PluginPackage.EnumerateProfileFileNames(DeviceType.Loupedeck70, "DefaultProfile")`, invoked by
  reflection, returns the search order:
  `DefaultProfile70mac.lp5 | DefaultProfile70mac.lp4 | DefaultProfile70.lp5 | DefaultProfile70.lp4 | DefaultProfilemac.lp5 | DefaultProfilemac.lp4 | DefaultProfile.lp5 | DefaultProfile.lp4`.
  The same shape for `Loupedeck71` and `Loupedeck72`. So the per-device file wins over the generic
  one, and `.lp5` over `.lp4`.
- `DeviceType` enum: `Loupedeck70 = 65536`, `Loupedeck71`, `Loupedeck72`. Matches the device folder
  names under `~/Library/Application Support/Logi/LogiPluginService/Applications/`.
- The load path in `LoupedeckService.dll`: `ApplicationProfile.LoadFromNativePlugin(plugin,
  deviceType, CommonStrings.DefaultProfileFileName)` → `FindProfileFilePath` first, then
  `FindEmbeddedProfileFilePath` (the legacy embedded-resource route) → `new
  ApplicationProfileArchive(path).ExtractProfile(deviceType)`. The archive route confirms `.lp5` is a
  zip, not raw JSON.

Which SDK version introduced it: **not determinable.** The docs give no version, and the naming
scheme covers Loupedeck CT/Live (`DefaultProfile20/30/50`), so the mechanism predates the Creative
Console; only the `70/71/72` names are new. Nothing suggests raising
`minimumLoupedeckVersion: 6.0`.

Packaging accepts it — verified by running the real tool on a copy in `/tmp` (the repo was not
touched):

```
logiplugintool pack /tmp/packtest/src /tmp/packtest/out.lplug4   → OK
logiplugintool verify /tmp/packtest/out.lplug4                   → OK
unzip -l out.lplug4 → profiles/DefaultProfile70mac.lp5, metadata/LoupedeckPackage.yaml,
                       metadata/Icon256x256.png, metadata/PackageHash.bin
```

`LoupedeckPluginToolbox.Pack` (decompiled, unobfuscated) copies the input directory recursively,
deletes forbidden/hidden files only at the top level, then generates `PackageHash.bin` and zips. A
`profiles/` subdirectory passes through untouched. `VerifyPluginDirectory` only requires
`metadata/LoupedeckPackage.yaml` with `type: plugin4`; it imposes no restriction on extra
directories. (Side observation: `verify` calls `LibraryPackageHashFile.VerifyHashFile` but ignores
its return value — I appended a byte to the packed profile, re-zipped, and `verify` still reported
OK. Not a problem here, just don't treat `verify` as a tamper check.)

### 2. User-facing export/import in Options+ (question 2)

- Extension: **`.lp5`**. Resolved definitively by invoking
  `Loupedeck.LibraryPackageHelpers.GetLibraryPackageFileExtension` from the installed
  `LoupedeckShared.dll`:

  | LibraryPackageType | extension | install root |
  |---|---|---|
  | IconLibrary (1) | `licons` | `…/LogiPluginService/Media/Icons` |
  | SoundLibrary (2) | `lsounds` | `…/LogiPluginService/Media/Sounds` |
  | Plugin4 (4) | `lplug4` | `…/LogiPluginService/Plugins` |
  | Plugin5 (5) | (null) | (null) |
  | Profile5 (15) | `lp5` | (null) |

  `Profile5` has no install root because a profile is imported into an application's `Profiles`
  directory rather than installed as a library package.

- On-disk profile storage (read, not modified):
  `~/Library/Application Support/Logi/LogiPluginService/Applications/<DeviceType>/<appName>/Profiles/<GUID>/ProfileInfo.json`,
  alongside `ApplicationInfo.json` which carries a `defaultProfileName` field.

- Archive layout: the service also writes periodic snapshots to
  `~/Library/Application Support/Logi/LogiPluginService/Snapshots/*.st4`. These are zips with exactly
  the profile-archive layout, which is how I established the format without exporting anything:

  ```
  ApplicationInfo.json
  ProfileInfo.json
  metadata/LoupedeckPackage.yaml     ← type: Profile5, name/displayName/version
  metadata/ProfilePreview.json       ← per-control actionName, displayName, description, base64 PNG
  metadata/AdvancedInfo.json         ← { "additionalPluginNames": ["KiroMxConsole"] }
  ```

- Backend support for export/import exists and is reachable from the UI's message bus:
  `ProfileManager.ExportApplicationProfile(deviceType, applicationName, profileName, archiveFileName,
  overwrite)` and `ProfileManager.ImportApplicationProfile(profileFilePath, …)`, exposed as
  `ExportApplicationProfile` / `ImportApplicationProfile` message handlers in `LoupedeckService.dll`.

- Whether the Options+ 2.9 UI shows an "Export profile" menu item: **documented, not verified by me
  on screen.** The SDK page above instructs developers to create the profile in Logi Options+ or
  Loupedeck and use "Export profile" from the three-dot menu next to the profile, which I take as
  official. I extracted the Electron bundle (`app.min.js` from
  `/Applications/logioptionsplus.app/Contents/Resources/app.asar`) and found profile-related symbols
  including `defaultProfilePreview`, `getDefaultProfilePreview`, `predefinedProfiles`,
  `isPredefinedProfileInstalled` and `profilesToBeInstalled`, plus macro import/export
  (`importMacroCard`, `exportMacroCard`, `onContextExport`). I could not find a profile
  import/export string, but the bundle is obfuscated with string fragments chopped to ~10 characters,
  so absence proves nothing. Treat the UI path as documented.

- Hand-authorable: yes in principle — `ProfileInfo.json` is plain JSON with `$type` discriminators
  and a flat `controls` list, so generating one is mechanical. The docs explicitly discourage editing
  the archive by hand because an export can retain personal information such as the account name. The
  `$type` strings bind to internal `LoupedeckService` class names (e.g.
  `Loupedeck.Service.Devices.Loupedeck7Devices.ProfileLayoutControl7`), which is an undocumented
  surface that could change between releases. **Export once from Options+, commit the artifact; do
  not generate it.**

### 3. How a profile names a plugin action (question 3)

Verified against the user's real live profile,
`~/Library/Application Support/Logi/LogiPluginService/Applications/Loupedeck70/dev.kiro.desktop/Profiles/2DC8098374CB40559DF9E92D26282898/ProfileInfo.json`
(read only):

```json
{ "controlId": 0, "pressAction": "$KiroMxConsole___Loupedeck.KiroMxConsolePlugin.ScreenshotToChat",
  "rotateAction": null }
```

The format is `$<pluginName>___<fully-qualified action class name>`. Not a GUID, not a localized
display name. Consequences:

- `pluginName` is `KiroMxConsole`, from `name:` in `LoupedeckPackage.yaml`. Renaming the plugin
  breaks every profile.
- The action is identified by the **C# class name and namespace**. Renaming a class breaks it;
  changing a button's `displayName` is safe.
- Controls are addressed by integer `controlId` 0-8 per page, in reading order — the same index space
  the ghost tiles use.
- `v1.7` renamed nothing. `git show --stat a1b0bdf -- KiroMxConsolePlugin/src/Actions` is all
  modifications, no adds, deletes or renames; the protocol change was internal
  (`PromptId`/`PostPromptAsync`). The only historical rename in `Actions/` is
  `JustDoItSnippet.cs → DontCodeYetSnippet.cs`, already reflected in the live profile. So an export
  taken today is correct for 1.7.

The live profile also documents the problem this feature solves. It has two pages, not three:
page 1 matches README page 1 (`ScreenshotToChat`, `BeHonestSnippet`, `DontCodeYetSnippet`,
`ShowOptionsSnippet`, `ExplainWhySnippet`, `KiroStopCommand`, `KeepShortSnippet`, `NoTestsSnippet`,
`YesCommand` — tiles 0-8 in order), page 2 matches README page **3** (the prompt commands). The
utility page is missing entirely, `rotatePages` is `[]`, and there is no `dev.kiro.desktop` profile
under `Applications/Loupedeck71/` or `Loupedeck72/` at all, so the Session Navigate dial is
unassigned on this machine.

Tile indices in the source match the README layout exactly, so an export of the README layout is
self-consistent:

| tile | page 1 (`AnimatedCommand`) | page 3 (`AnimatedPromptCommand`) |
|---|---|---|
| 0 | Screenshot | Criticize |
| 1 | Be Honest | Refactor |
| 2 | Don't Code Yet | Write Tests |
| 3 | Show Options | Explain |
| 4 | Explain Why | Fix Bug |
| 5 | Stop Kiro | Optimize |
| 6 | Keep Short | Review |
| 7 | No Tests | Document |
| 8 | Go! | Simplify |

`tileIndex` is a constructor argument baked into each class
(`src/Actions/Prompts/AnimatedPromptCommand.cs`, `src/Animation/AnimatedCommand.cs`), consumed by
`GetCommandImage` → `GhostAnimationManager.Instance.GetTileData(this._tileIndex)`. It is **not** an
action parameter the user picks, so Options+ offers no way to correct a misplacement — the user must
move the button. That is precisely what a shipped profile fixes.

### 4. Marketplace rules and December 15 signing (question 4)

[Plugin Approval Guidelines](https://logitech.github.io/actions-sdk-docs/plugin-approval-guidelines/)
— read in full. Nothing prohibits bundling a profile, and nothing restricts package contents beyond
requiring `metadata/Icon256x256.png` and `metadata/LoupedeckPackage.yaml`. Two clauses are relevant
and both are satisfied: plugins may not use Logi libraries other than PluginApi or undocumented
PluginApi members (the default-profile mechanism is public and documented); and plugins must not
implement features unrelated to their major functionality (a default key layout is core). Content
was rephrased for compliance with licensing restrictions.

Logitech also sells profiles as a product type in their own right —
[Logi Marketplace](https://www.logitech.com/en-us/software/marketplace) lists plugins, profiles and
icon packs — so a standalone `.lp5` is a legitimate distribution channel, not a workaround.

**Signing: I found no public documentation.** No page on `logitech.github.io/actions-sdk-docs` or
`logitech.com` that I could find mentions the December 15 signing requirement; the only source is the
Marketplace team's email. So I cannot confirm what signing does or does not constrain. What I can say
is that the profile lives **inside** the `.lplug4` as an ordinary data file already covered by
`metadata/PackageHash.bin`, so a signed package containing a profile is not structurally different
from a signed package containing `metadata/Icon256x256.png`. The risk that signing forbids it is low
but unverified. **Ask Joanna in the resubmission thread** — it costs one sentence and removes the
guess.

Fallbacks if the profile cannot ship inside the signed package: publish the `.lp5` as a separate
Marketplace profile listing linked from the plugin page, or attach it to a GitHub release and
document "Import profile". Both cost the user one extra click and no terminal. Generating the profile
at runtime by writing into `Applications/.../Profiles/` is technically possible but would mean the
plugin writing into Logi Plugin Service's private state through an undocumented file format — that
breaks the "no undocumented surface" clause and is exactly the kind of thing the current security
review is looking for. **Do not do it.**

### 5. Runtime API for key assignment (question 5)

**None.** I enumerated every public `Profile`-named member of `PluginApi.dll`
(6.4.2.3414, decompiled). The complete set is:

- `PluginPackage.FindDefaultProfileFilePath` / `FindProfileFilePath` /
  `EnumerateProfileFileNames` / `ProfilesDirectoryName` — read-only lookup of the bundled file.
- `PluginProfileActionData` / `PluginProfileActionTree` / `MakeProfileAction` /
  `ActionEditorProfileActionType` — the dynamic action-list and action-editor feature (populating a
  dropdown of actions), unrelated to key assignment.
- Action-name constants `@ChangeProfile`, `@ProfileAction`, `@StoredProfileCommand`,
  `@StoredProfileAdjustment` — switching between existing profiles, not authoring them.

Nothing writes a profile, creates one, or sets a control's assignment. Key assignment is strictly
Options+/user territory, and the bundled default profile is the only documented way for a plugin to
influence it.

---

## Conclusions and recommendation

Ship the layout as a bundled default profile. The implementation shape:

1. **Make Kirocan an application plugin bound to Kiro IDE.** Remove
   `public override Boolean HasNoApplication => true;` from
   `src/KiroMxConsolePlugin.cs`; fill in `src/KiroMxConsoleApplication.cs` with
   `GetBundleName() => "dev.kiro.desktop"` and a real `GetApplicationStatus()`; uncomment
   `- HasApplication` under `pluginCapabilities` in
   `src/package/metadata/LoupedeckPackage.yaml`. Re-check `UsesApplicationApiOnly => true`
   against the [Plugin Capabilities](https://logitech.github.io/actions-sdk-docs/csharp/plugin-features/plugin-capabilities/)
   doc — the two flags interact in how the plugin appears in the profile dropdown and the Action
   Panel, and this is the one part of the change I could not verify without installing.
2. **Build the three-page layout by hand once, in Options+,** exactly as README lines 133-165
   specify, then **Export profile** → commit as
   `KiroMxConsolePlugin/src/package/profiles/DefaultProfile70mac.lp5`. Do the Dialpad separately
   (Session Navigate on the dial) → `DefaultProfile71mac.lp5`. Inspect both archives before
   committing and scrub anything personal from `ApplicationInfo.json` / `metadata/*`; the service
   overwrites `applicationName` and `nativePluginName` on load, so those fields do not need to be
   right, but they should not leak an account name.
3. `src/KiroMxConsolePlugin.csproj` already copies `package/**/*` into the output root via the
   `CopyPackage` target, so `package/profiles/` lands in `bin/Release/profiles/` with no build
   change. Confirm with `unzip -l` on the packed `.lplug4` that `profiles/DefaultProfile70mac.lp5`
   is present.
4. **Update `docs/INSTALL.md` and the README**: the manual 27-key assignment table becomes "the
   layout is applied automatically", with a one-line note for existing users — three dots next to
   the profile → *Add profile* (not *Add empty profile*) creates a fresh profile from the shipped
   default without disturbing their current one.

Effort: the code change is an afternoon. The real cost is building and exporting the two profiles
carefully and then testing the install on a clean machine or a reset Options+ configuration, because
the one path that matters — first install creates the profile — cannot be exercised on a machine that
already has a hand-made Kiro profile.

### Failure modes

- **Renamed action.** A profile references `Loupedeck.KiroMxConsolePlugin.<Class>`. Rename a class
  and that key comes back blank. Nothing in the build catches it. Add a CI check that every
  `pressAction`/`rotateAction` in the committed `.lp5` resolves to a type in the built assembly — it
  is a few lines against `ProfileInfo.json` and it also protects the ghost-tile ordering.
- **Plugin rename.** `$KiroMxConsole___` is the YAML `name:`. Never change it.
- **Device mismatch.** `DefaultProfile70mac.lp5` applies only to the Keypad. A Dialpad-only or
  Actions Ring user gets an empty profile unless `71`/`72` files ship too. The generic
  `DefaultProfilemac.lp5` fallback exists but a keypad layout on a dialpad is meaningless, so ship
  per-device files.
- **Existing users keep their layout.** By design: the docs are explicit that an updated default does
  not migrate into an existing profile. Good for safety, but it means the fix does not reach current
  users automatically — hence the "Add profile" note in step 4. It also means the profile can never
  clobber a user's work, which is the right default.
- **Duplicate Kiro application.** Users who, like this machine, added `dev.kiro.desktop` as a custom
  application will have a user-owned "Kiro" entry; once the plugin declares the same bundle id,
  Options+ may show two Kiro entries or reconcile them. I could not test this without modifying the
  user's configuration. **Test on a clean profile before submitting** — this is the most likely
  source of a confusing first-run experience.
- **Options+ version differences.** The `$type` values inside `ProfileInfo.json` name internal
  `LoupedeckService` classes (`…Loupedeck7Devices.ProfileLayoutControl7`). An exported profile is
  tied to the serialization of the version that produced it. The archive carries a `version:` field
  and the service has `conversionHistory` plumbing, so forward migration is anticipated, but export
  with a current Options+ and re-verify after major Options+ releases.
- **Unverified precondition.** Everything above rests on the plugin becoming an application plugin.
  If, on testing, `HasApplication` turns out to conflict with how Kirocan's universal actions are
  surfaced today (actions currently reachable from any profile would become Kiro-profile-scoped),
  that is a user-visible behavior change and needs a decision before it ships.

### Open question for the user

None on the layout — settled: the shipped profile encodes the README "LCD Button Layout
(Recommended)" exactly (README lines 133-165), three pages plus Session Navigate on the dial, with
the Roller left to a Logi native action.

The one thing worth asking Logitech rather than deciding here: whether the December 15 signing
requirement places any constraint on non-code files inside the `.lplug4`. Raise it in the existing
resubmission thread.

---

## Method notes

- Nothing in the repo, the user's Logi Options+ configuration, or any installed plugin was modified.
  All writes went to `/tmp` (`/tmp/packtest`, `/tmp/st4probe`, `/tmp/probe`, `/tmp/svcsrc`,
  `/tmp/apisrc`, `/tmp/asarx`) and to this report.
- The Logi assemblies are obfuscated (string literals behind `h.\ue000(id)` decryptors, control-flow
  flattening), so `strings` and decompilation alone could not resolve the constants. Where a value
  mattered I loaded the real assembly and invoked the method by reflection — that is how
  `DefaultProfileFileName`, `ProfilesDirectoryName`, the per-device file-name search order and the
  `Profile5 → lp5` extension were established as fact rather than inference. `ilspycmd` was installed
  to `/tmp/ilspy` via `--tool-path`, not into the user's global tool store.
- Clearly inferred rather than verified, and flagged as such above: that the Options+ 2.9 UI exposes
  "Export profile" (documented by Logitech, not seen by me); and that package signing permits the
  `profiles/` directory.
