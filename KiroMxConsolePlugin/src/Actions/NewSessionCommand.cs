namespace Loupedeck.KiroMxConsolePlugin
{
    using System;

    public class NewSessionCommand : PluginDynamicCommand
    {
        private static readonly BridgeClient Bridge = new BridgeClient();

        public NewSessionCommand()
            : base("New Session", "Start a new Kiro chat session", "Kiro Controls") { }

        protected override void RunCommand(String actionParameter)
        {
            _ = Bridge.PostAsync("/session/new");
            PluginLog.Info("🆕 New session requested");
        }

        protected override String GetCommandDisplayName(String actionParameter, PluginImageSize imageSize) =>
            "New\nSession";
    }
}
