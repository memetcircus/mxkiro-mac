#!/bin/bash
# Build release .lplug4 package for Logitech Marketplace
# Usage: ./scripts/build-release.sh

set -e

PROJECT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
BUN="$HOME/.bun/bin/bun"
PLUGIN_DIR="$PROJECT_DIR/KiroMxConsolePlugin"
BRIDGE_DIR="$PROJECT_DIR/packages/bridge"
OUTPUT="$HOME/Desktop/Kirocan-for-Mac.lplug4"
TILES_DIR="$PROJECT_DIR/assets/sprites/tiles"
CHRISTMAS_DIR="$PROJECT_DIR/assets/christmas"
# Sprite sets the plugin loads; each must hold 30 frames x 9 tiles = 270 PNGs
SPRITE_SETS="ghost-walk ghost-walk-worried ghost-walk-fire ghost-walk-christmas ghost-walk-worried-christmas ghost-walk-fire-christmas"
# Christmas set → user-supplied input under assets/christmas/
CHRISTMAS_INPUTS="ghost-walk-christmas:ghost_icon_new_new.png ghost-walk-worried-christmas:ghost_icon_worried.png ghost-walk-fire-christmas:ghost_icon_onfire_new.png"
# Christmas key faces: generated assets/sprites/keys/christmas/<page>.png from user-supplied assets/christmas/keys/<page>.png
KEYS_DIR="$PROJECT_DIR/assets/sprites/keys/christmas"
KEY_PAGES="page-1 page-2 page-3"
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
for page in $KEY_PAGES; do
  if [ ! -f "$KEYS_DIR/$page.png" ]; then
    echo "❌ Christmas key face missing: assets/sprites/keys/christmas/$page.png"
    echo "$SPRITE_HINT"
    exit 1
  fi
  if [ ! -f "$CHRISTMAS_DIR/keys/$page.png" ]; then
    echo "❌ Christmas key art missing: assets/christmas/keys/$page.png"
    echo "   The release never ships the placeholder key face. Add the real art, then:"
    echo "$SPRITE_HINT"
    exit 1
  fi
  hash=$(shasum -a 256 "$CHRISTMAS_DIR/keys/$page.png" | awk '{print $1}')
  if ! result=$(node -e '
    const fs = require("fs");
    const [manifestPath, page, hash] = process.argv.slice(1);
    let m;
    try { m = JSON.parse(fs.readFileSync(manifestPath, "utf8")); } catch { console.log("manifest missing or unreadable"); process.exit(1); }
    const e = m.keys && m.keys[page];
    if (!e) { console.log("no manifest entry"); process.exit(1); }
    if (e.placeholder !== false) { console.log("face was generated from the placeholder"); process.exit(1); }
    if (e.sha256 !== hash) { console.log("face was generated from a different version of the art"); process.exit(1); }
  ' "$TILES_DIR/christmas-manifest.json" "$page" "$hash"); then
    echo "❌ key face $page: $result (assets/sprites/tiles/christmas-manifest.json)"
    echo "$SPRITE_HINT"
    exit 1
  fi
done
echo "   ✅ Christmas key faces generated from the current real art"

# ─── Step 1: Compile Bridge binary ───
echo "🔨 Compiling Bridge binary with bun..."
cd "$BRIDGE_DIR"
"$BUN" build --compile src/index.ts --outfile "$PLUGIN_DIR/bin/mxkiro-bridge"
echo "   ✅ Bridge binary: $(ls -lh "$PLUGIN_DIR/bin/mxkiro-bridge" | awk '{print $5}')"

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
echo "   ✅ mxkiro-bridge present"

for set in $SPRITE_SETS; do
  count=$(find "$PLUGIN_DIR/bin/Release/sprites/tiles/$set" -maxdepth 1 -type f -name 'frame-*.png' 2>/dev/null | wc -l | tr -d ' ')
  if [ "$count" != "270" ]; then
    echo "❌ Release output sprites/tiles/$set has $count tiles (expected 270)"
    exit 1
  fi
done
for page in $KEY_PAGES; do
  if [ ! -f "$PLUGIN_DIR/bin/Release/sprites/keys/christmas/$page.png" ]; then
    echo "❌ Release output sprites/keys/christmas/$page.png missing"
    exit 1
  fi
done
echo "   ✅ Sprites and key faces copied to Release output"

# ─── Step 4: Pack .lplug4 ───
echo "📦 Packing .lplug4..."
logiplugintool pack "$PLUGIN_DIR/bin/Release/" "$OUTPUT"

# ─── Step 5: Verify package ───
echo "🔍 Verifying package..."
logiplugintool verify "$OUTPUT"
echo "   Sprite tiles in package:"
unzip -l "$OUTPUT" | awk '{print $4}' | grep '^sprites/tiles/.*\.png$' | cut -d/ -f3 | sort | uniq -c | sed 's/^/     /'
echo "   Christmas key faces in package:"
unzip -l "$OUTPUT" | awk '{print $4}' | grep '^sprites/keys/christmas/.*\.png$' | sed 's/^/     /'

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
