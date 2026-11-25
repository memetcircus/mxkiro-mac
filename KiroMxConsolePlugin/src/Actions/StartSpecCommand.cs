namespace Loupedeck.KiroMxConsolePlugin
{
    using System;

    /// <summary>
    /// Starts a spec workflow — asks Kiro to create requirements, design, and tasks
    /// without executing until the user reviews.
    /// </summary>
    public class StartSpecCommand : PluginDynamicCommand
    {
        private static readonly BridgeClient Bridge = new BridgeClient();

        public StartSpecCommand()
            : base("Start Spec", "Begin a spec workflow with requirements, design, tasks", "Kiro Controls") { }

        protected override void RunCommand(String actionParameter)
        {
            _ = Bridge.PostPromptAsync("start-spec");
            PluginLog.Info("📋 Start Spec requested");
        }

        protected override String GetCommandDisplayName(String actionParameter, PluginImageSize imageSize) =>
            "Start\nSpec";
    }
}
