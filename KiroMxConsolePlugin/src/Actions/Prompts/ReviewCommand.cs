namespace Loupedeck.KiroMxConsolePlugin
{
    using System;

    public class ReviewCommand : AnimatedPromptCommand
    {
        public ReviewCommand() : base("Review", "Comprehensive code review.", tileIndex: 6) { }

        protected override String PromptId => "review";

        protected override String GetKiroCommandDisplayName(String actionParameter, PluginImageSize imageSize) => "Review";
    }
}
