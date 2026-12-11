namespace Loupedeck.KiroMxConsolePlugin
{
    using System;
    using System.Diagnostics;

    /// <summary>
    /// Asks the user, with a native macOS dialog, whether Kirocan may replace the old Bridge.
    /// The Logi Actions SDK has no documented prompt API, so this runs AppleScript's
    /// display dialog through /usr/bin/osascript. It is only ever opened from a key press.
    /// </summary>
    internal enum ConsentAnswer
    {
        /// <summary>The user clicked "Replace Old Bridge".</summary>
        Replace,
        /// <summary>The user clicked "Not Now" or closed the dialog.</summary>
        NotNow,
        /// <summary>No decision: the dialog timed out unseen, or could not be shown.</summary>
        NoAnswer,
    }

    internal static class ConsentDialog
    {
        public const String ReplaceButton = "Replace Old Bridge";
        private const String NotNowButton = "Not Now";

        private const String GaveUp = "GAVE_UP";

        private static readonly String Dialog =
            $"display dialog msg with title \"Kirocan\" buttons {{\"{NotNowButton}\", \"{ReplaceButton}\"}} " +
            "default button 2 cancel button 1 with icon caution giving up after 120";

        // Shown by System Events, which comes to the front over Kiro and Options+; osascript's
        // own activate can be refused on current macOS, which left the dialog behind other
        // windows. System Events is the app Kirocan already uses to type into Kiro; if it
        // cannot be used, the dialog falls back to osascript itself. "Not Now" is error -128.
        private static readonly String[] Script =
        {
            "on run argv",
            "set msg to item 1 of argv",
            "try",
            "tell application \"System Events\"",
            "activate",
            "set r to " + Dialog,
            "end tell",
            "on error errText number errNum",
            "if errNum is -128 then error number -128",
            "activate",
            "set r to " + Dialog,
            "end try",
            $"if gave up of r then return \"{GaveUp}\"",
            "return button returned of r",
            "end run",
        };

        private static readonly Object Gate = new Object();
        private static Process _open;

        /// <summary>
        /// Shows the dialog and blocks until it closes. Replace only when the user clicked
        /// "Replace Old Bridge"; NotNow for "Not Now"; NoAnswer for the 120 s timeout or an error.
        /// </summary>
        public static ConsentAnswer Ask(String message)
        {
            try
            {
                var startInfo = new ProcessStartInfo
                {
                    FileName = "/usr/bin/osascript",
                    UseShellExecute = false,
                    CreateNoWindow = true,
                    RedirectStandardOutput = true,
                    RedirectStandardError = true,
                };
                foreach (var line in Script)
                {
                    startInfo.ArgumentList.Add("-e");
                    startInfo.ArgumentList.Add(line);
                }
                startInfo.ArgumentList.Add(message);

                using var process = Process.Start(startInfo);
                lock (Gate)
                {
                    _open = process;
                }
                var stdout = process.StandardOutput.ReadToEndAsync();
                var stderr = process.StandardError.ReadToEndAsync();
                var exited = process.WaitForExit(130_000);
                lock (Gate)
                {
                    _open = null;
                }
                if (!exited)
                {
                    try
                    {
                        process.Kill();
                    }
                    catch
                    {
                        // Already gone
                    }
                    return ConsentAnswer.NoAnswer;
                }

                var answer = stdout.Wait(1000) ? stdout.Result.Trim() : "";
                PluginLog.Info($"Replace-old-bridge dialog closed: exit {process.ExitCode}, answer \"{answer}\"");
                if (process.ExitCode == 0 && answer == ReplaceButton)
                {
                    return ConsentAnswer.Replace;
                }
                // "Not Now" is error -128 (user canceled): osascript exits 1 and names it on stderr.
                var error = stderr.Wait(1000) ? stderr.Result : "";
                if (process.ExitCode != 0 && error.Contains("(-128)"))
                {
                    return ConsentAnswer.NotNow;
                }
                if (error.Length > 0)
                {
                    PluginLog.Warning($"Replace-old-bridge dialog error: {error.Trim()}");
                }
                return ConsentAnswer.NoAnswer;
            }
            catch (Exception ex)
            {
                PluginLog.Warning($"Could not show the replace-old-bridge dialog: {ex.Message}");
                return ConsentAnswer.NoAnswer;
            }
        }

        /// <summary>
        /// Closes a dialog that is still open (used on plugin unload).
        /// </summary>
        public static void Cancel()
        {
            lock (Gate)
            {
                try
                {
                    if (_open != null && !_open.HasExited)
                    {
                        _open.Kill();
                    }
                }
                catch
                {
                    // Already gone
                }
            }
        }
    }
}
