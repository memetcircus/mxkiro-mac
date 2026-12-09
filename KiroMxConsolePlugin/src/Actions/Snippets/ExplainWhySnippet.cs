namespace Loupedeck.KiroMxConsolePlugin
{
    using System;

    public class ExplainWhySnippet : AnimatedCommand
    {
        private static readonly BridgeClient Bridge = new BridgeClient();

        public ExplainWhySnippet()
            : base("Explain Why", "Append: explain your reasoning", "Kiro Snippets", tileIndex: 4) { }

        protected override void RunCommand(String actionParameter)
        {
            _ = Bridge.PostSnippetAsync("explain-why");
            PluginLog.Info("📝 Snippet: Explain Why");
        }

        protected override String GetKiroCommandDisplayName(String actionParameter, PluginImageSize imageSize) =>
            "Explain\nWhy";
    }
}
