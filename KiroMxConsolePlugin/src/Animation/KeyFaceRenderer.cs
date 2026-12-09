namespace Loupedeck.KiroMxConsolePlugin
{
    using System;

    /// <summary>
    /// Draws a themed key face: a background image scaled to the key, with the key's
    /// label in white on the flat centre. Uses PluginApi and System types only, so the
    /// offline preview harness can render the exact same face.
    /// </summary>
    public static class KeyFaceRenderer
    {
        /// <summary>
        /// Share of the key, on each side, taken by the decorated border of the
        /// background art. The label stays inside the flat centre (the inner 70 %).
        /// </summary>
        public const Double BorderShare = 0.15;

        public static BitmapImage Render(Byte[] background, String label, PluginImageSize imageSize)
        {
            using var builder = new BitmapBuilder(imageSize);
            builder.DrawImage(background, 0, 0, builder.Width, builder.Height);
            if (!String.IsNullOrEmpty(label))
            {
                // Default font metrics, the same ones Logi uses for its own label;
                // DrawText shrinks the text when it does not fit the centre.
                var inset = (Int32)Math.Round(builder.Width * BorderShare);
                builder.DrawText(label, inset, inset, builder.Width - 2 * inset, builder.Height - 2 * inset, BitmapColor.White);
            }
            return builder.ToImage();
        }
    }
}
