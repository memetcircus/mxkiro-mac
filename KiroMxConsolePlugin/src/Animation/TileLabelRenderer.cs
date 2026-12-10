namespace Loupedeck.KiroMxConsolePlugin
{
    using System;

    /// <summary>
    /// Draws a walking-ghost tile with the key's label faintly on top, so keys (above all Stop)
    /// stay findable while the ghost covers pages 1 and 3. White text at LabelAlpha inside a
    /// soft one-pixel dark outline, no box behind it, so the 3x3 seams stay invisible. Uses PluginApi
    /// and System types only, so the offline preview harness renders the exact same tile.
    /// </summary>
    public static class TileLabelRenderer
    {
        /// <summary>Label opacity over the ghost, 0-255 (45 %).</summary>
        public const Int32 LabelAlpha = 115;

        public static BitmapImage Render(Byte[] tile, String label, PluginImageSize imageSize, Int32 alpha = LabelAlpha)
        {
            using var builder = new BitmapBuilder(imageSize);
            builder.DrawImage(tile, 0, 0, builder.Width, builder.Height);
            if (!String.IsNullOrEmpty(label))
            {
                // Soft dark outline: eight 1 px offsets at a low alpha, so the label reads on the
                // white ghost body as well as on the purple background.
                var outline = new BitmapColor(40, 20, 80, alpha / 3);
                for (var dx = -1; dx <= 1; dx++)
                {
                    for (var dy = -1; dy <= 1; dy++)
                    {
                        if (dx != 0 || dy != 0)
                        {
                            builder.DrawText(label, dx, dy, builder.Width, builder.Height, outline);
                        }
                    }
                }
                builder.DrawText(label, 0, 0, builder.Width, builder.Height, new BitmapColor(255, 255, 255, alpha));
            }
            return builder.ToImage();
        }
    }
}
