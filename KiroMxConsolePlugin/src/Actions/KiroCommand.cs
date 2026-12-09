namespace Loupedeck.KiroMxConsolePlugin
{
    using System;

    /// <summary>
    /// Base class for every Kirocan key. While the Bridge is blocked (for example by an
    /// old 1.6 Bridge) the key shows the blocked text, such as "Old bridge / Press to fix",
    /// instead of its normal face. Subclasses draw their normal face in GetKiroCommandImage.
    /// When that face is empty, the Christmas window (1 Dec – 6 Jan) shows the action's
    /// Christmas face image if one is installed; otherwise Logi draws the label.
    /// </summary>
    public abstract class KiroCommand : PluginDynamicCommand
    {
        protected KiroCommand(String displayName, String description, String groupName)
            : base(displayName, description, groupName)
        {
            BridgeSupervisor.StateChanged += this.OnFaceChanged;
            SeasonalTheme.Changed += this.OnFaceChanged;
        }

        /// <summary>
        /// Logi Plugin Service draws a non-empty display name as a text strip under a plugin
        /// image on the MX Creative Console and shrinks the image to the upper ~70 % of the key
        /// (the global icon template); only the Loupedeck CT family hides the text. So while
        /// this key supplies its own image (blocked face, ghost tile, Christmas face) the key
        /// name is empty and the image fills the key. ImageSize None is the non-key request
        /// (action list, reset name), which keeps the real name.
        /// </summary>
        protected sealed override String GetCommandDisplayName(String actionParameter, PluginImageSize imageSize)
        {
            if (imageSize != PluginImageSize.None && this.GetCommandImage(actionParameter, imageSize) != null)
            {
                return String.Empty;
            }
            return this.GetKiroCommandDisplayName(actionParameter, imageSize);
        }

        /// <summary>
        /// The key's label text, drawn by Logi when the key has no image of its own.
        /// </summary>
        protected virtual String GetKiroCommandDisplayName(String actionParameter, PluginImageSize imageSize) =>
            base.GetCommandDisplayName(actionParameter, imageSize);

        protected sealed override BitmapImage GetCommandImage(String actionParameter, PluginImageSize imageSize)
        {
            var blockedText = BridgeSupervisor.BlockedKeyText;
            if (blockedText != null)
            {
                try
                {
                    using var builder = new BitmapBuilder(imageSize);
                    builder.DrawText(blockedText);
                    return builder.ToImage();
                }
                catch
                {
                    // Fall through to the normal face
                }
            }
            var face = this.GetKiroCommandImage(actionParameter, imageSize);
            if (face != null)
            {
                return face;
            }

            try
            {
                return ChristmasKeyFace.Draw(this.GetType().Name, imageSize);
            }
            catch
            {
                // Fall back to Logi's own label
                return null;
            }
        }

        /// <summary>
        /// The key's normal face; null means the idle face (Christmas face or Logi's label).
        /// </summary>
        protected virtual BitmapImage GetKiroCommandImage(String actionParameter, PluginImageSize imageSize) => null;

        private void OnFaceChanged()
        {
            try
            {
                this.ActionImageChanged();
            }
            catch
            {
                // Ignore
            }
        }
    }
}
