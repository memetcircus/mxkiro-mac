namespace Loupedeck.KiroMxConsolePlugin
{
    using System;

    public class DocumentCommand : AnimatedPromptCommand
    {
        public DocumentCommand() : base("Document", "Add documentation to code.", tileIndex: 7) { }

        protected override String PromptId => "document";

        protected override String GetKiroCommandDisplayName(String actionParameter, PluginImageSize imageSize) => "Document";
    }
}
