namespace Loupedeck.KiroMxConsolePlugin
{
    using System;

    /// <summary>
    /// Records screen for up to 20 seconds, extracts frames, and sends to Kiro chat.
    /// First press starts recording, second press stops early.
    /// </summary>
    public class ScreenRecordCommand : PluginDynamicCommand
    {
        private static readonly BridgeClient Bridge = new BridgeClient();

        public ScreenRecordCommand()
            : base("Screen Record", "Record screen and send frames to Kiro", "Kiro Controls") { }

        protected override void RunCommand(String actionParameter)
        {
            _ = Bridge.PostAsync("/screen-record");
            PluginLog.Info("🎬 Screen record requested");
        }

        protected override String GetCommandDisplayName(String actionParameter, PluginImageSize imageSize) =>
            "Screen\nRecord";
    }
}
