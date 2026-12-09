namespace Loupedeck.KiroMxConsolePlugin
{
    using System;

    public class ShowOptionsSnippet : AnimatedCommand
    {
        private static readonly BridgeClient Bridge = new BridgeClient();

        public ShowOptionsSnippet()
            : base("Show Options", "Append: give me alternatives", "Kiro Snippets", tileIndex: 3) { }

        protected override void RunCommand(String actionParameter)
        {
            _ = Bridge.PostSnippetAsync("show-options");
            PluginLog.Info("📝 Snippet: Show Options");
        }

        protected override String GetKiroCommandDisplayName(String actionParameter, PluginImageSize imageSize) =>
            "Show\nOptions";
    }
}
