namespace Loupedeck.KiroMxConsolePlugin
{
    using System;

    public class TestWriteCommand : AnimatedPromptCommand
    {
        public TestWriteCommand() : base("Write Tests", "Write comprehensive tests.", tileIndex: 2) { }

        protected override String PromptId => "test-write";

        protected override String GetKiroCommandDisplayName(String actionParameter, PluginImageSize imageSize) => "Write Tests";
    }
}
