namespace Loupedeck.KiroMxConsolePlugin
{
    using System;

    /// <summary>
    /// Sends "yes" to Kiro chat and presses Enter — quick approval / go ahead.
    /// </summary>
    public class YesCommand : AnimatedCommand
    {
        private static readonly BridgeClient Bridge = new BridgeClient();

        public YesCommand()
            : base("Go!", "Send yes to Kiro chat", "Kiro Snippets", tileIndex: 8) { }

        protected override void RunCommand(String actionParameter)
        {
            _ = Bridge.PostPromptAsync("go");
            PluginLog.Info("✅ Go! sent");
        }

        protected override String GetKiroCommandDisplayName(String actionParameter, PluginImageSize imageSize) =>
            "Go!";
    }
}
