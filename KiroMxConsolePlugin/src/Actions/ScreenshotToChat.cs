namespace Loupedeck.KiroMxConsolePlugin
{
    using System;

    public class ScreenshotToChat : AnimatedCommand
    {
        private static readonly BridgeClient Bridge = new BridgeClient();

        public ScreenshotToChat()
            : base("Screenshot", "Capture screen area and paste into Kiro chat", "Kiro Controls", tileIndex: 0) { }

        protected override void RunCommand(String actionParameter)
        {
            _ = Bridge.PostAsync("/screenshot");
            PluginLog.Info("📸 Screenshot to chat requested");
        }

        protected override String GetKiroCommandDisplayName(String actionParameter, PluginImageSize imageSize) =>
            "Screen\nCapture";
    }
}
