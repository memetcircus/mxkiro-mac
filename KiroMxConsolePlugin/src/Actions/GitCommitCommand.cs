namespace Loupedeck.KiroMxConsolePlugin
{
    using System;

    /// <summary>
    /// Asks Kiro to generate a commit message and commit the current changes.
    /// </summary>
    public class GitCommitCommand : PluginDynamicCommand
    {
        private static readonly BridgeClient Bridge = new BridgeClient();

        public GitCommitCommand()
            : base("Git Commit", "Generate commit message and commit changes", "Kiro Controls") { }

        protected override void RunCommand(String actionParameter)
        {
            _ = Bridge.PostPromptAsync("git-commit");
            PluginLog.Info("📦 Git Commit requested");
        }

        protected override String GetCommandDisplayName(String actionParameter, PluginImageSize imageSize) =>
            "Git\nCommit";
    }
}
