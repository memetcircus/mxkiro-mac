namespace Loupedeck.KiroMxConsolePlugin
{
    using System;
    using System.Diagnostics;

    /// <summary>
    /// Asks the user, with a native macOS dialog, whether Kirocan may replace the old Bridge.
    /// The Logi Actions SDK has no documented prompt API, so this runs AppleScript's
    /// display dialog through /usr/bin/osascript. It is only ever opened from a key press.
    /// </summary>
    internal static class ConsentDialog
    {
        public const String ReplaceButton = "Replace Old Bridge";
        private const String NotNowButton = "Not Now";

        private static readonly String[] Script =
        {
            "on run argv",
            "activate",
            $"display dialog (item 1 of argv) with title \"Kirocan\" buttons {{\"{NotNowButton}\", \"{ReplaceButton}\"}} " +
                "default button 2 cancel button 1 with icon caution giving up after 120",
            "return button returned of result",
            "end run",
        };

        private static readonly Object Gate = new Object();
        private static Process _open;

        /// <summary>
        /// Shows the dialog and blocks until it closes. True only when the user clicked
        /// "Replace Old Bridge". "Not Now", closing, the 120 s timeout or any error is a no.
        /// </summary>
        public static Boolean Ask(String message)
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
                _ = process.StandardError.ReadToEndAsync();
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
                    return false;
                }

                var answer = stdout.Wait(1000) ? stdout.Result.Trim() : "";
                PluginLog.Info($"Replace-old-bridge dialog closed: exit {process.ExitCode}, answer \"{answer}\"");
                return process.ExitCode == 0 && answer == ReplaceButton;
            }
            catch (Exception ex)
            {
                PluginLog.Warning($"Could not show the replace-old-bridge dialog: {ex.Message}");
                return false;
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
