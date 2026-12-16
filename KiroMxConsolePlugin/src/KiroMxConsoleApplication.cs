namespace Loupedeck.KiroMxConsolePlugin
{
    using System;
    using System.IO;

    // Binds the plugin to Kiro IDE. Logi Plugin Service creates the "Kirocan for Mac"
    // application entry from it and seeds its keypad profile from
    // package/profiles/DefaultProfile70mac.lp5.
    public class KiroMxConsoleApplication : ClientApplication
    {
        public KiroMxConsoleApplication()
        {
        }

        // Windows is not supported.
        protected override String GetProcessName() => "";

        // Kiro IDE's macOS bundle identifier.
        protected override String GetBundleName() => "dev.kiro.desktop";

        // Installed when Kiro.app is in /Applications or ~/Applications; otherwise unknown,
        // as before 1.9.
        public override ClientApplicationStatus GetApplicationStatus()
        {
            var home = Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);
            return Directory.Exists("/Applications/Kiro.app") ||
                Directory.Exists(Path.Combine(home, "Applications", "Kiro.app"))
                ? ClientApplicationStatus.Installed
                : ClientApplicationStatus.Unknown;
        }
    }
}
