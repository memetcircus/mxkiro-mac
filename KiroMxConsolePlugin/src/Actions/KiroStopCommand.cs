namespace Loupedeck.KiroMxConsolePlugin
{
    using System;

    public class KiroStopCommand : AnimatedCommand
    {
        private static readonly BridgeClient Bridge = new BridgeClient();

        public KiroStopCommand()
            : base("Stop Kiro", "Cancel current Kiro operation", "Kiro Controls", tileIndex: 5) { }

        protected override async void RunCommand(String actionParameter)
        {
            try
            {
                await Bridge.PostAsync("/cancel");
                PluginLog.Info("🛑 Cancel sent to bridge");
            }
            catch (Exception ex)
            {
                PluginLog.Warning($"Failed to cancel: {ex.Message}");
            }
        }

        protected override String GetKiroCommandDisplayName(String actionParameter, PluginImageSize imageSize) =>
            "Stop";
    }
}
