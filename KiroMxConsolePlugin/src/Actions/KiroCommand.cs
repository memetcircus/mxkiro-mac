namespace Loupedeck.KiroMxConsolePlugin
{
    using System;

    /// <summary>
    /// Base class for every Kirocan key. While the Bridge is blocked (for example by an
    /// old 1.6 Bridge) the key shows the blocked text, such as "Old bridge / Press to fix",
    /// instead of its normal face. Subclasses draw their normal face in GetKiroCommandImage.
    /// </summary>
    public abstract class KiroCommand : PluginDynamicCommand
    {
        protected KiroCommand(String displayName, String description, String groupName)
            : base(displayName, description, groupName)
        {
            BridgeSupervisor.StateChanged += this.OnBridgeStateChanged;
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
            return this.GetKiroCommandImage(actionParameter, imageSize);
        }

        /// <summary>
        /// The key's normal face; null lets Logi draw the display name.
        /// </summary>
        protected virtual BitmapImage GetKiroCommandImage(String actionParameter, PluginImageSize imageSize) => null;

        private void OnBridgeStateChanged()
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
