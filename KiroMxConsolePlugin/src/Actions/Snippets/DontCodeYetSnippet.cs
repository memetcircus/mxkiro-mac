namespace Loupedeck.KiroMxConsolePlugin
{
    using System;

    public class DontCodeYetSnippet : AnimatedCommand
    {
        private static readonly BridgeClient Bridge = new BridgeClient();

        public DontCodeYetSnippet()
            : base("Don't Code Yet", "Append: discuss first, code later", "Kiro Snippets", tileIndex: 2) { }

        protected override void RunCommand(String actionParameter)
        {
            _ = Bridge.PostSnippetAsync("dont-code-yet");
            PluginLog.Info("📝 Snippet: Don't Code Yet");
        }

        protected override String GetKiroCommandDisplayName(String actionParameter, PluginImageSize imageSize) =>
            "Don't\nCode Yet";
    }
}
