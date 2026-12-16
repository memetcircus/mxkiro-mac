#!/bin/bash
# Build release .lplug4 package for Logitech Marketplace
# Usage: ./scripts/build-release.sh
#
# Optional Developer ID signing and notarization of the bundled bridge, driven only by
# the environment (no secrets live in this repo):
#   KIROCAN_SIGN_IDENTITY  codesign identity, e.g. "Developer ID Application: Name (TEAMID)"
#   KIROCAN_NOTARY_PROFILE keychain profile created beforehand with
#                          `xcrun notarytool store-credentials <profile>`
# Neither set: the bridge is signed ad hoc with the hardened runtime, as before.
#
# The package must carry profiles/DefaultProfile70mac.lp5 (the bundled keypad layout):
# it must parse, name only the plugin's own application, reference only actions that
# exist in the built DLL on their ghost tiles, and hold no ActionIcons overrides.

set -e

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
PROJECT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
BUN="$HOME/.bun/bin/bun"
PLUGIN_DIR="$PROJECT_DIR/KiroMxConsolePlugin"
BRIDGE_DIR="$PROJECT_DIR/packages/bridge"
BRIDGE_ID="dev.kirocan.mxkiro-bridge"
BRIDGE_ENTITLEMENTS="$SCRIPT_DIR/mxkiro-bridge.entitlements"
# KIROCAN_OUTPUT writes the package elsewhere, e.g. to keep a submitted package untouched
OUTPUT="${KIROCAN_OUTPUT:-$HOME/Desktop/Kirocan-for-Mac.lplug4}"
TILES_DIR="$PROJECT_DIR/assets/sprites/tiles"
CHRISTMAS_DIR="$PROJECT_DIR/assets/christmas"
# Sprite sets the plugin loads; each must hold 30 frames x 9 tiles = 270 PNGs
SPRITE_SETS="ghost-walk ghost-walk-worried ghost-walk-fire ghost-walk-christmas ghost-walk-worried-christmas ghost-walk-fire-christmas"
# Christmas set → user-supplied input under assets/christmas/
CHRISTMAS_INPUTS="ghost-walk-christmas:ghost_icon_new_new.png ghost-walk-worried-christmas:ghost_icon_worried.png ghost-walk-fire-christmas:ghost_icon_onfire_new.png"
# Optional Christmas key faces: generated assets/sprites/keys/christmas/<Action>.png from user-supplied assets/christmas/keys/<Action>.png
KEYS_DIR="$PROJECT_DIR/assets/sprites/keys/christmas"
# SKIP_PLUGIN_LINK=1 builds without writing the dev .link file or reloading the installed plugin
DOTNET_EXTRA_ARGS=()
if [ "${SKIP_PLUGIN_LINK:-0}" = "1" ]; then
  DOTNET_EXTRA_ARGS+=("-p:SkipPluginLink=true")
fi

echo ""
echo "╔══════════════════════════════════════╗"
echo "║     📦 MX Kiro Release Builder       ║"
echo "╚══════════════════════════════════════╝"
echo ""

# ─── Check tools ───
if [ -n "${KIROCAN_NOTARY_PROFILE:-}" ] && [ -z "${KIROCAN_SIGN_IDENTITY:-}" ]; then
  echo "❌ KIROCAN_NOTARY_PROFILE is set but KIROCAN_SIGN_IDENTITY is not: notarization needs a Developer ID signature"
  exit 1
fi

if ! command -v dotnet &>/dev/null; then
  echo "❌ dotnet not found"
  exit 1
fi

if [ ! -f "$BUN" ]; then
  echo "❌ bun not found at $BUN"
  echo "   Install: curl -fsSL https://bun.sh/install | bash"
  exit 1
fi

if ! command -v logiplugintool &>/dev/null; then
  export PATH="$HOME/.dotnet/tools:$PATH"
  if ! command -v logiplugintool &>/dev/null; then
    echo "❌ logiplugintool not found"
    echo "   Install: dotnet tool install --global logiplugintool"
    exit 1
  fi
fi

# ─── Step 0: Build workspace packages the Bridge imports ───
# @mxkiro/shared resolves through its "main": "dist/index.js". bun inlines whatever
# dist holds at compile time, so a stale dist silently ships wrong constants — a stale
# BRIDGE_HTTP_PORT once made the packaged Bridge bind a random port instead of 9848.
echo "🔨 Building @mxkiro/shared..."
cd "$PROJECT_DIR"
npm run build --workspace @mxkiro/shared

if ! grep -q "BRIDGE_HTTP_PORT" "$PROJECT_DIR/packages/shared/dist/constants.js"; then
  echo "❌ packages/shared/dist is missing BRIDGE_HTTP_PORT — the shared build did not run"
  exit 1
fi
echo "   ✅ shared/dist carries the current constants"

# ─── Step 0b: Check sprite sets ───
# Before 1.8 no package carried the sprite tiles, so the ghost only walked on the
# developer's machine. The release must ship every set complete, and the Christmas
# sets must come from the user's real art, never the generator's placeholder hat.
echo "🔍 Checking sprite sets..."
SPRITE_HINT="   Regenerate: npm run generate:sprites -- --christmas-only"
for set in $SPRITE_SETS; do
  dir="$TILES_DIR/$set"
  if [ ! -d "$dir" ]; then
    echo "❌ Sprite set missing: assets/sprites/tiles/$set"
    echo "$SPRITE_HINT"
    exit 1
  fi
  count=$(find "$dir" -maxdepth 1 -type f | wc -l | tr -d ' ')
  if [ "$count" != "270" ]; then
    echo "❌ Sprite set incomplete: assets/sprites/tiles/$set has $count files (expected 270)"
    echo "$SPRITE_HINT"
    exit 1
  fi
  for f in $(seq 0 29); do
    for t in $(seq 0 8); do
      tile="frame-$(printf %02d "$f")-tile-$t.png"
      if [ ! -f "$dir/$tile" ]; then
        echo "❌ Sprite tile missing: assets/sprites/tiles/$set/$tile"
        echo "$SPRITE_HINT"
        exit 1
      fi
    done
  done
done
echo "   ✅ $(echo $SPRITE_SETS | wc -w | tr -d ' ') sprite sets, 270 tiles each"

for entry in $CHRISTMAS_INPUTS; do
  set="${entry%%:*}"
  file="${entry#*:}"
  if [ ! -f "$CHRISTMAS_DIR/$file" ]; then
    echo "❌ Christmas art missing: assets/christmas/$file (needed for $set)"
    echo "   The release never ships the placeholder hat. Add the real art, then:"
    echo "$SPRITE_HINT"
    exit 1
  fi
  hash=$(shasum -a 256 "$CHRISTMAS_DIR/$file" | awk '{print $1}')
  if ! result=$(node -e '
    const fs = require("fs");
    const [manifestPath, set, hash] = process.argv.slice(1);
    let m;
    try { m = JSON.parse(fs.readFileSync(manifestPath, "utf8")); } catch { console.log("manifest missing or unreadable"); process.exit(1); }
    const e = m.sets && m.sets[set];
    if (!e) { console.log("no manifest entry"); process.exit(1); }
    if (e.placeholder !== false) { console.log("tiles were generated with the placeholder hat"); process.exit(1); }
    if (e.sha256 !== hash) { console.log("tiles were generated from a different version of the art"); process.exit(1); }
  ' "$TILES_DIR/christmas-manifest.json" "$set" "$hash"); then
    echo "❌ $set: $result (assets/sprites/tiles/christmas-manifest.json)"
    echo "$SPRITE_HINT"
    exit 1
  fi
done
echo "   ✅ Christmas sets generated from the current real art"
# Key faces are optional: a missing face is fine (Logi's label), a broken or stale one is not.
if ! node -e '
  const fs = require("fs"); const path = require("path"); const crypto = require("crypto");
  const [root, manifestPath] = process.argv.slice(1);
  const inDir = path.join(root, "assets/christmas/keys"), outDir = path.join(root, "assets/sprites/keys/christmas");
  const pngs = (d) => fs.existsSync(d) ? fs.readdirSync(d).filter((f) => f.endsWith(".png")).sort() : [];
  const actions = [];
  const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) walk(p);
    else if (e.name.endsWith(".cs")) for (const m of fs.readFileSync(p, "utf8").matchAll(/public\s+class\s+(\w+)\s*:\s*(KiroCommand|AnimatedCommand|AnimatedPromptCommand)\b/g)) actions.push(m[1]);
  } };
  walk(path.join(root, "KiroMxConsolePlugin/src/Actions"));
  let keys = {};
  try { keys = JSON.parse(fs.readFileSync(manifestPath, "utf8")).keys || {}; } catch { console.log("❌ assets/sprites/tiles/christmas-manifest.json missing or unreadable"); process.exit(1); }
  let bad = false;
  const inputs = pngs(inDir), outputs = pngs(outDir);
  for (const f of inputs) {
    const name = f.slice(0, -4), e = keys[name];
    const hash = crypto.createHash("sha256").update(fs.readFileSync(path.join(inDir, f))).digest("hex");
    if (!e || !outputs.includes(f)) { console.log(`❌ key face ${name}: assets/christmas/keys/${f} was not generated (broken input, or generator not run)`); bad = true; }
    else if (e.sha256 !== hash) { console.log(`❌ key face ${name}: generated from a different version of assets/christmas/keys/${f}`); bad = true; }
    else for (const w of e.warnings || []) console.log(`   ⚠  key face ${name}: ${w}`);
  }
  for (const f of outputs) if (!inputs.includes(f)) { console.log(`❌ key face ${f.slice(0, -4)}: assets/sprites/keys/christmas/${f} has no input in assets/christmas/keys/`); bad = true; }
  if (bad) process.exit(1);
  const withFace = actions.filter((a) => outputs.includes(a + ".png")).sort();
  const without = actions.filter((a) => !outputs.includes(a + ".png")).sort();
  console.log(`   🎄 Christmas key faces: ${withFace.length} of ${actions.length} actions`);
  console.log(`      with a face: ${withFace.join(", ") || "none"}`);
  console.log(`      normal label: ${without.join(", ") || "none"}`);
' "$PROJECT_DIR" "$TILES_DIR/christmas-manifest.json"; then
  echo "$SPRITE_HINT"
  exit 1
fi

# ─── Step 1: Compile Bridge binary ───
# One universal binary (x86_64 + arm64), so the Bridge runs on Intel and Apple Silicon
# Macs; macOS picks the native slice. bun keeps the bundled JS in a __BUN section of
# each Mach-O, so lipo carries it over unchanged. Each slice is ad-hoc signed first:
# bun's own signature does not verify after compiling.
echo "🔨 Compiling Bridge binary with bun (x86_64 + arm64)..."
cd "$BRIDGE_DIR"
BRIDGE_SLICES="$(mktemp -d)"
# x64-baseline (no AVX2 needed) so older Intel Macs do not crash with SIGILL; a local
# Bridge does not need the faster instruction set.
for target in x64-baseline arm64; do
  "$BUN" build --compile --target="bun-darwin-$target" src/index.ts --outfile "$BRIDGE_SLICES/mxkiro-bridge-$target"
  codesign --force --sign - -i "$BRIDGE_ID" -o runtime --entitlements "$BRIDGE_ENTITLEMENTS" "$BRIDGE_SLICES/mxkiro-bridge-$target"
done
lipo -create "$BRIDGE_SLICES/mxkiro-bridge-x64-baseline" "$BRIDGE_SLICES/mxkiro-bridge-arm64" \
  -output "$PLUGIN_DIR/bin/mxkiro-bridge"
rm -rf "$BRIDGE_SLICES"

# Optional: Developer ID signature (+ notarization). Runs before the C# build, so the
# SHA-256 the plugin embeds is the hash of the final binary.
if [ -n "${KIROCAN_SIGN_IDENTITY:-}" ]; then
  echo "🔏 Signing Bridge with Developer ID..."
  codesign --force --options runtime --timestamp -i "$BRIDGE_ID" --entitlements "$BRIDGE_ENTITLEMENTS" \
    --sign "$KIROCAN_SIGN_IDENTITY" "$PLUGIN_DIR/bin/mxkiro-bridge"
  if codesign -dv "$PLUGIN_DIR/bin/mxkiro-bridge" 2>&1 | grep -q "Signature=adhoc"; then
    echo "❌ Bridge binary is still ad-hoc signed after the Developer ID step"
    exit 1
  fi
  if [ -n "${KIROCAN_NOTARY_PROFILE:-}" ]; then
    echo "📮 Notarizing Bridge (bare Mach-O, nothing to staple)..."
    NOTARY_DIR="$(mktemp -d)"
    ditto -c -k --keepParent "$PLUGIN_DIR/bin/mxkiro-bridge" "$NOTARY_DIR/mxkiro-bridge.zip"
    notary_out="$(xcrun notarytool submit "$NOTARY_DIR/mxkiro-bridge.zip" --keychain-profile "$KIROCAN_NOTARY_PROFILE" --wait 2>&1)" || true
    rm -rf "$NOTARY_DIR"
    echo "$notary_out" | sed 's/^/   /'
    if ! echo "$notary_out" | grep -q "status: Accepted"; then
      echo "❌ Notarization was not accepted"
      exit 1
    fi
  fi
fi

bridge_archs="$(lipo -archs "$PLUGIN_DIR/bin/mxkiro-bridge")"
for arch in x86_64 arm64; do
  if [[ " $bridge_archs " != *" $arch "* ]]; then
    echo "❌ Bridge binary lacks $arch (has: $bridge_archs)"
    exit 1
  fi
  if ! codesign --verify --arch "$arch" "$PLUGIN_DIR/bin/mxkiro-bridge"; then
    echo "❌ Bridge binary $arch slice signature does not verify"
    exit 1
  fi
  slice_info="$(codesign -dv --arch "$arch" "$PLUGIN_DIR/bin/mxkiro-bridge" 2>&1)"
  if ! echo "$slice_info" | grep -q "^Identifier=$BRIDGE_ID\$"; then
    echo "❌ Bridge binary $arch slice identifier is not $BRIDGE_ID"
    echo "$slice_info" | grep "^Identifier=" | sed 's/^/   /'
    exit 1
  fi
  if [ -z "${KIROCAN_SIGN_IDENTITY:-}" ]; then
    expected_flags="flags=0x10002(adhoc,runtime)"
  else
    expected_flags="flags=0x10000(runtime)"
  fi
  if ! echo "$slice_info" | grep -qF "$expected_flags"; then
    echo "❌ Bridge binary $arch slice lacks $expected_flags"
    echo "$slice_info" | grep -o "flags=[^ ]*" | sed 's/^/   /'
    exit 1
  fi
done
echo "   ✅ Bridge signature: $BRIDGE_ID, $expected_flags on both slices"
echo "   ✅ Bridge binary: $(ls -lh "$PLUGIN_DIR/bin/mxkiro-bridge" | awk '{print $5}'), universal ($bridge_archs)"

# ─── Step 2: Build C# plugin (Release) ───
echo "🔨 Building C# plugin (Release)..."
cd "$PROJECT_DIR"
dotnet build "$PLUGIN_DIR/src/KiroMxConsolePlugin.csproj" -c Release --nologo -v q "${DOTNET_EXTRA_ARGS[@]}"

# ─── Step 3: Verify ───
echo "🔍 Verifying output..."

if ls "$PLUGIN_DIR/bin/Release/bin/" | grep -qi pluginapi; then
  echo "❌ PluginApi.dll found in output — must NOT be bundled!"
  exit 1
fi
echo "   ✅ No PluginApi.dll"

if [ ! -f "$PLUGIN_DIR/bin/Release/bin/mxkiro-bridge" ]; then
  echo "❌ mxkiro-bridge not found in Release output"
  exit 1
fi
if [ "$(lipo -archs "$PLUGIN_DIR/bin/Release/bin/mxkiro-bridge")" != "$bridge_archs" ]; then
  echo "❌ mxkiro-bridge in Release output is not the universal binary ($(lipo -archs "$PLUGIN_DIR/bin/Release/bin/mxkiro-bridge"))"
  exit 1
fi
echo "   ✅ mxkiro-bridge present ($bridge_archs)"

# The plugin refuses to start a bridge whose SHA-256 differs from the one it embeds.
release_bridge_sha="$(shasum -a 256 "$PLUGIN_DIR/bin/Release/bin/mxkiro-bridge" | awk '{print $1}')"
if [ "$release_bridge_sha" != "$(shasum -a 256 "$PLUGIN_DIR/bin/mxkiro-bridge" | awk '{print $1}')" ]; then
  echo "❌ mxkiro-bridge in Release output differs from the binary just built"
  exit 1
fi
if ! LC_ALL=C grep -a -F -q "$release_bridge_sha" "$PLUGIN_DIR/bin/Release/bin/KiroMxConsolePlugin.dll"; then
  echo "❌ KiroMxConsolePlugin.dll does not embed the bridge SHA-256 $release_bridge_sha"
  exit 1
fi
echo "   ✅ Plugin embeds the bridge SHA-256 ($release_bridge_sha)"

for set in $SPRITE_SETS; do
  count=$(find "$PLUGIN_DIR/bin/Release/sprites/tiles/$set" -maxdepth 1 -type f -name 'frame-*.png' 2>/dev/null | wc -l | tr -d ' ')
  if [ "$count" != "270" ]; then
    echo "❌ Release output sprites/tiles/$set has $count tiles (expected 270)"
    exit 1
  fi
done
expected_faces=$(find "$KEYS_DIR" -maxdepth 1 -type f -name '*.png' 2>/dev/null | wc -l | tr -d ' ')
copied_faces=$(find "$PLUGIN_DIR/bin/Release/sprites/keys/christmas" -maxdepth 1 -type f -name '*.png' 2>/dev/null | wc -l | tr -d ' ')
if [ "$copied_faces" != "$expected_faces" ]; then
  echo "❌ Release output sprites/keys/christmas has $copied_faces key faces (expected $expected_faces)"
  exit 1
fi
echo "   ✅ Sprites and key faces copied to Release output"
if [ ! -f "$PLUGIN_DIR/bin/Release/profiles/DefaultProfile70mac.lp5" ]; then
  echo "❌ Release output lacks profiles/DefaultProfile70mac.lp5"
  echo "   Regenerate: dotnet run --project scripts/default-profile -- make assets/DefaultProfile70mac.lp5 KiroMxConsolePlugin/src/package/profiles/DefaultProfile70mac.lp5"
  exit 1
fi
echo "   ✅ Default keypad profile copied to Release output"

# ─── Step 4: Pack .lplug4 ───
echo "📦 Packing .lplug4..."
logiplugintool pack "$PLUGIN_DIR/bin/Release/" "$OUTPUT"

# ─── Step 5: Verify package ───
echo "🔍 Verifying package..."
logiplugintool verify "$OUTPUT"
PACKED_BRIDGE="$(mktemp -d)"
unzip -q -o "$OUTPUT" bin/mxkiro-bridge bin/KiroMxConsolePlugin.dll -d "$PACKED_BRIDGE"
packed_archs="$(lipo -archs "$PACKED_BRIDGE/bin/mxkiro-bridge")"
packed_bridge_sha="$(shasum -a 256 "$PACKED_BRIDGE/bin/mxkiro-bridge" | awk '{print $1}')"
if LC_ALL=C grep -a -F -q "$packed_bridge_sha" "$PACKED_BRIDGE/bin/KiroMxConsolePlugin.dll"; then
  packed_hash_ok=1
else
  packed_hash_ok=0
fi
rm -rf "$PACKED_BRIDGE"
if [ "$packed_archs" != "$bridge_archs" ]; then
  echo "❌ Packaged bin/mxkiro-bridge is not universal (has: $packed_archs)"
  exit 1
fi
echo "   ✅ Packaged Bridge: $packed_archs"
if [ "$packed_hash_ok" != "1" ]; then
  echo "❌ Packaged KiroMxConsolePlugin.dll does not embed the SHA-256 of the packaged bridge ($packed_bridge_sha)"
  exit 1
fi
echo "   ✅ Packaged plugin embeds the packaged bridge SHA-256"
echo "   Sprite tiles in package:"
unzip -l "$OUTPUT" | awk '{print $4}' | grep '^sprites/tiles/.*\.png$' | cut -d/ -f3 | sort | uniq -c | sed 's/^/     /'
echo "   Christmas key faces in package:"
unzip -l "$OUTPUT" | awk '$4 ~ /^sprites\/keys\/christmas\/.*\.png$/ {print "     " $1 " bytes  " $4}'
echo "   Default keypad profile in package:"
if ! dotnet run --project "$SCRIPT_DIR/default-profile" -- check "$OUTPUT" \
  "$PLUGIN_DIR/bin/Release/bin/KiroMxConsolePlugin.dll" "$PLUGIN_DIR/src/Actions"; then
  echo "❌ The bundled default profile failed its checks"
  exit 1
fi

echo ""
echo "╔══════════════════════════════════════╗"
echo "║     ✅ Release ready!                 ║"
echo "╚══════════════════════════════════════╝"
echo ""
echo "   File: $OUTPUT"
echo "   Size: $(ls -lh "$OUTPUT" | awk '{print $5}')"
echo ""
echo "   Next: Upload to https://marketplace.logitech.com/contribute"
echo ""
