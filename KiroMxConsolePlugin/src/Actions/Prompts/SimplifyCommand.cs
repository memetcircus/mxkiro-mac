namespace Loupedeck.KiroMxConsolePlugin
{
    using System;

    public class SimplifyCommand : AnimatedPromptCommand
    {
        public SimplifyCommand() : base("Simplify", "Simplify code, remove over-engineering.", tileIndex: 8) { }

        protected override String PromptId => "simplify";

        protected override String GetKiroCommandDisplayName(String actionParameter, PluginImageSize imageSize) => "Simplify";
    }
}
