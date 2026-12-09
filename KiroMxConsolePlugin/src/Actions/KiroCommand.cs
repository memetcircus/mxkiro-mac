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
