namespace Loupedeck.KiroMxConsolePlugin
{
    using System;

    public class FixBugCommand : AnimatedPromptCommand
    {
        public FixBugCommand() : base("Fix Bug", "Find and fix the bug.", tileIndex: 4) { }

        protected override String PromptId => "fix-bug";

        protected override String GetKiroCommandDisplayName(String actionParameter, PluginImageSize imageSize) => "Fix Bug";
    }
}
