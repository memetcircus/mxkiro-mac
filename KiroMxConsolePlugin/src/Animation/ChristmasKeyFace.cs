namespace Loupedeck.KiroMxConsolePlugin
{
    using System;
    using System.Collections.Generic;
    using System.IO;

    /// <summary>
    /// Idle key faces for the Christmas window: one complete image per action, artwork and
    /// lettering included, at sprites/keys/christmas/&lt;ActionClassName&gt;.png, shown as-is.
    /// Outside the window, or for an action without an image, Draw returns null and Logi
    /// draws the label as before.
    /// </summary>
    internal static class ChristmasKeyFace
    {
        private static readonly Object Lock = new Object();
        private static readonly Dictionary<String, Byte[]> Faces = new Dictionary<String, Byte[]>(StringComparer.Ordinal);
        private static Boolean _loaded;

        public static BitmapImage Draw(String actionName, PluginImageSize imageSize)
        {
            var file = SeasonalTheme.KeyFaceFile(actionName, SeasonalTheme.IsChristmasNow());
            if (file == null)
            {
                return null;
            }
            var face = GetFace(file);
            return face == null ? null : KeyFaceRenderer.Render(face, imageSize);
        }

        private static Byte[] GetFace(String file)
        {
            lock (Lock)
            {
                if (!_loaded)
                {
                    _loaded = true;
                    LoadFaces();
                }
                return Faces.TryGetValue(file, out var bytes) ? bytes : null;
            }
        }

        private static void LoadFaces()
        {
            var candidates = new List<String>();
            foreach (var root in GhostAnimationManager.PackageRoots())
            {
                candidates.Add(Path.Combine(root, "sprites", "keys", "christmas"));
            }
            foreach (var dir in candidates)
            {
                try
                {
                    if (!Directory.Exists(dir))
                    {
                        continue;
                    }
                    foreach (var path in Directory.GetFiles(dir, "*.png"))
                    {
                        Faces[Path.GetFileName(path)] = File.ReadAllBytes(path);
                    }
                    PluginLog.Info($"🎄 Found Christmas key faces at: {dir} ({Faces.Count})");
                    return;
                }
                catch (Exception ex)
                {
                    PluginLog.Warning($"🎄 Could not read Christmas key faces at {dir}: {ex.Message}");
                }
            }
            PluginLog.Info($"🎄 No Christmas key faces installed — keys keep their normal label. Tried: {String.Join("; ", candidates)}");
        }
    }
}
