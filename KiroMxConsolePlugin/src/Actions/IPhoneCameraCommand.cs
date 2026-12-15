namespace Loupedeck.KiroMxConsolePlugin
{
    using System;
    using System.Threading.Tasks;

    /// <summary>
    /// MX Console button that triggers iPhone camera → Kiro chat flow.
    /// When pressed, Bridge opens a photo receiver and waits for iPhone Shortcut to POST an image.
    /// No ghost animation — this button stays static with its label.
    /// </summary>
    public class IPhoneCameraCommand : KiroCommand
    {
        private static readonly BridgeClient Bridge = new BridgeClient();

        public IPhoneCameraCommand()
            : base("iPhone Camera", "Capture photo with iPhone and paste into Kiro chat", "Kiro Controls") { }

        protected override void RunCommand(String actionParameter)
        {
            // The no-prompt Automation check decides how the Bridge brings its upload
            // confirmation to the front; it may start System Events, so keep it off the key thread.
            _ = Task.Run(async () =>
            {
                var front = ConsentDialog.SystemEventsAllowed();
                await Bridge.PostAsync(front ? "/iphone-camera?frontmost=1" : "/iphone-camera");
            });
            PluginLog.Info("📱 iPhone camera to chat requested");
        }

        protected override String GetCommandDisplayName(String actionParameter, PluginImageSize imageSize) =>
            "iPhone\nRecord";
    }
}
