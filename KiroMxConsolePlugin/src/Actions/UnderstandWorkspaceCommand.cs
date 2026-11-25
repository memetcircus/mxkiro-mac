namespace Loupedeck.KiroMxConsolePlugin
{
    using System;

    /// <summary>
    /// Sends "understand this workspace" prompt to Kiro.
    /// Best used as the first action when opening a new project.
    /// </summary>
    public class UnderstandWorkspaceCommand : PluginDynamicCommand
    {
        private static readonly BridgeClient Bridge = new BridgeClient();

        public UnderstandWorkspaceCommand()
            : base("Understand Workspace", "Ask Kiro to analyze and summarize the project", "Kiro Controls") { }

        protected override void RunCommand(String actionParameter)
        {
            _ = Bridge.PostPromptAsync("understand-workspace");
            PluginLog.Info("🔍 Understand workspace requested");
        }

        protected override String GetCommandDisplayName(String actionParameter, PluginImageSize imageSize) =>
            "Understand\nWorkspace";
    }
}
