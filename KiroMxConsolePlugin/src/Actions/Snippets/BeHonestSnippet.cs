namespace Loupedeck.KiroMxConsolePlugin
{
    using System;

    public class BeHonestSnippet : AnimatedCommand
    {
        private static readonly BridgeClient Bridge = new BridgeClient();

        public BeHonestSnippet()
            : base("Be Honest", "Append: be honest and critical", "Kiro Snippets", tileIndex: 1) { }

        protected override void RunCommand(String actionParameter)
        {
            _ = Bridge.PostSnippetAsync("be-honest");
            PluginLog.Info("📝 Snippet: Be Honest");
        }

        protected override String GetKiroCommandDisplayName(String actionParameter, PluginImageSize imageSize) =>
            "Be\nHonest";
    }
}
