namespace Loupedeck.KiroMxConsolePlugin
{
    using System;

    /// <summary>
    /// Draws a themed key face: the face image scaled to the requested key size. The image
    /// already carries its lettering. Uses PluginApi and System types only, so the offline
    /// proof harness renders the exact same face.
    /// </summary>
    public static class KeyFaceRenderer
    {
        public static BitmapImage Render(Byte[] face, PluginImageSize imageSize)
        {
            using var builder = new BitmapBuilder(imageSize);
            builder.DrawImage(face, 0, 0, builder.Width, builder.Height);
            return builder.ToImage();
        }
    }
}
