namespace Loupedeck.KiroMxConsolePlugin
{
    using System;

    public class NoTestsSnippet : AnimatedCommand
    {
        private static readonly BridgeClient Bridge = new BridgeClient();

        public NoTestsSnippet()
            : base("No Tests", "Append: don't add tests", "Kiro Snippets", tileIndex: 7) { }

        protected override void RunCommand(String actionParameter)
        {
            _ = Bridge.PostSnippetAsync("no-tests");
            PluginLog.Info("📝 Snippet: No Tests");
        }

        protected override String GetKiroCommandDisplayName(String actionParameter, PluginImageSize imageSize) =>
            "No\nTests";
    }
}
