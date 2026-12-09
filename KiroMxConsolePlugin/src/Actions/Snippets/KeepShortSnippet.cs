namespace Loupedeck.KiroMxConsolePlugin
{
    using System;

    public class KeepShortSnippet : AnimatedCommand
    {
        private static readonly BridgeClient Bridge = new BridgeClient();

        public KeepShortSnippet()
            : base("Keep Short", "Append: be concise", "Kiro Snippets", tileIndex: 6) { }

        protected override void RunCommand(String actionParameter)
        {
            _ = Bridge.PostSnippetAsync("keep-short");
            PluginLog.Info("📝 Snippet: Keep Short");
        }

        protected override String GetKiroCommandDisplayName(String actionParameter, PluginImageSize imageSize) =>
            "Keep\nShort";
    }
}
