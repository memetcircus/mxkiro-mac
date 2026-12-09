namespace Loupedeck.KiroMxConsolePlugin
{
    using System;
    using System.Collections.Generic;
    using System.IO;

    /// <summary>
    /// Idle key faces for the Christmas window: the page's background from
    /// sprites/keys/christmas/page-N.png with the key's label on top. Outside the
    /// window, or when the backgrounds are not installed, Draw returns null and Logi
    /// draws the label as before.
    /// </summary>
    internal static class ChristmasKeyFace
    {
        private static readonly Object Lock = new Object();
        private static readonly Dictionary<String, Byte[]> Backgrounds = new Dictionary<String, Byte[]>();
        private static Boolean _loaded;

        public static BitmapImage Draw(Int32 layoutPage, String label, PluginImageSize imageSize)
        {
            var file = SeasonalTheme.KeyFaceFile(layoutPage, SeasonalTheme.IsChristmasNow());
            if (file == null)
            {
                return null;
            }
            var background = GetBackground(file);
            return background == null ? null : KeyFaceRenderer.Render(background, label, imageSize);
        }

        private static Byte[] GetBackground(String file)
        {
            lock (Lock)
            {
                if (!_loaded)
                {
                    _loaded = true;
                    LoadBackgrounds();
                }
                return Backgrounds.TryGetValue(file, out var bytes) ? bytes : null;
            }
        }

        private static void LoadBackgrounds()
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
                    for (var page = 1; page <= 3; page++)
                    {
                        var file = SeasonalTheme.KeyFaceFile(page, christmas: true);
                        var path = Path.Combine(dir, file);
                        if (File.Exists(path))
                        {
                            Backgrounds[file] = File.ReadAllBytes(path);
                        }
                    }
                    PluginLog.Info($"🎄 Found Christmas key faces at: {dir} ({Backgrounds.Count} of 3)");
                    return;
                }
                catch (Exception ex)
                {
                    PluginLog.Warning($"🎄 Could not read Christmas key faces at {dir}: {ex.Message}");
                }
            }
            PluginLog.Info($"🎄 Christmas key faces not found — keys keep their normal label. Tried: {String.Join("; ", candidates)}");
        }
    }
}
