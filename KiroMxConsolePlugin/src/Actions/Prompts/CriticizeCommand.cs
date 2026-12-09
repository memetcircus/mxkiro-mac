namespace Loupedeck.KiroMxConsolePlugin
{
    using System;

    public class CriticizeCommand : AnimatedPromptCommand
    {
        public CriticizeCommand() : base("Criticize", "Be honest, criticize. Suggest better alternatives.", tileIndex: 0) { }

        protected override String PromptId => "criticize";

        protected override String GetKiroCommandDisplayName(String actionParameter, PluginImageSize imageSize) => "Criticize";
    }
}
