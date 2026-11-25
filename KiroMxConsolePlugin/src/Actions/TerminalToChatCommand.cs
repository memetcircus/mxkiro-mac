namespace Loupedeck.KiroMxConsolePlugin
{
    using System;

    /// <summary>
    /// Sends terminal output to Kiro chat (Cmd+Shift+R).
    /// Useful for quickly sharing build errors or command output with Kiro.
    /// </summary>
    public class TerminalToChatCommand : PluginDynamicCommand
    {
        private static readonly BridgeClient Bridge = new BridgeClient();

        public TerminalToChatCommand()
            : base("Terminal to Chat", "Send terminal output to Kiro chat", "Kiro Controls") { }

        protected override void RunCommand(String actionParameter)
        {
            _ = Bridge.PostAsync("/terminal-to-chat");
            PluginLog.Info("⌨️ Terminal to chat requested");
        }

        protected override String GetCommandDisplayName(String actionParameter, PluginImageSize imageSize) =>
            "Terminal\n→ Chat";
    }
}
