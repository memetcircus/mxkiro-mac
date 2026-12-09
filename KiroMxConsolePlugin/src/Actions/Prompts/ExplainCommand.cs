namespace Loupedeck.KiroMxConsolePlugin
{
    using System;

    public class ExplainCommand : AnimatedPromptCommand
    {
        public ExplainCommand() : base("Explain", "Explain the code step by step.", tileIndex: 3) { }

        protected override String PromptId => "explain";

        protected override String GetKiroCommandDisplayName(String actionParameter, PluginImageSize imageSize) => "Explain";
    }
}
