namespace Loupedeck.KiroMxConsolePlugin
{
    using System;

    /// <summary>
    /// Base class for every Kirocan key. While the Bridge is blocked (for example by an
    /// old 1.6 Bridge) the key shows the blocked text, such as "Old bridge / Press to fix",
    /// instead of its normal face. Subclasses draw their normal face in GetKiroCommandImage.
    /// When that face is empty, the Christmas window (1 Dec – 6 Jan) draws the page's
    /// Christmas background with the key's label; otherwise Logi draws the label.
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
        /// Page of the README "LCD Button Layout" this key belongs to; picks its Christmas
        /// background. Utility keys (page 2, and Ask Kiro on the default profile) use the default.
        /// </summary>
        protected virtual Int32 LayoutPage => 2;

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
                return ChristmasKeyFace.Draw(this.LayoutPage, this.GetCommandDisplayName(actionParameter, imageSize), imageSize);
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
