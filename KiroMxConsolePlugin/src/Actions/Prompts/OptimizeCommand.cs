namespace Loupedeck.KiroMxConsolePlugin
{
    using System;

    public class OptimizeCommand : AnimatedPromptCommand
    {
        public OptimizeCommand() : base("Optimize", "Optimize performance.", tileIndex: 5) { }

        protected override String PromptId => "optimize";

        protected override String GetKiroCommandDisplayName(String actionParameter, PluginImageSize imageSize) => "Optimize";
    }
}
