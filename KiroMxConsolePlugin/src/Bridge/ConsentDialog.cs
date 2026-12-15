namespace Loupedeck.KiroMxConsolePlugin
{
    using System;
    using System.Diagnostics;
    using System.Runtime.InteropServices;
    using System.Threading;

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
        private static volatile Boolean _cancelled;
        public const String ReplaceButton = "Replace Old Bridge";
        private const String NotNowButton = "Not Now";

        private const String GaveUp = "GAVE_UP";

        private static readonly String Dialog =
            $"display dialog msg with title \"Kirocan\" buttons {{\"{NotNowButton}\", \"{ReplaceButton}\"}} " +
            "default button 2 cancel button 1 with icon caution giving up after 120";

        // Used only when Logi Plugin Service already may control System Events (checked
        // without prompting, see SystemEventsAllowed): System Events comes to the front over
        // Kiro and Options+. The 180 s Apple-event timeout outlasts the 120 s give-up; a
        // timeout is a give-up, not a reason to show a second dialog. Only "System Events
        // cannot be used" errors fall back to the plain dialog. "Not Now" is error -128.
        private static readonly String[] SystemEventsScript =
        {
            "on run argv",
            "set msg to item 1 of argv",
            "try",
            "with timeout of 180 seconds",
            "tell application \"System Events\"",
            "activate",
            "set r to " + Dialog,
            "end tell",
            "end timeout",
            "on error errText number errNum",
            "if errNum is -128 then error number -128",
            $"if errNum is -1712 then return \"{GaveUp}\"",
            "if errNum is not in {-1743, -1744, -600, -10004} then error errText number errNum",
            "activate",
            "set r to " + Dialog,
            "end try",
            $"if gave up of r then return \"{GaveUp}\"",
            "return button returned of r",
            "end run",
        };

        // No Automation permission for System Events: osascript's own dialog, which never
        // triggers a permission prompt. It activates itself first; macOS may still keep it
        // behind the frontmost app.
        private static readonly String[] PlainScript =
        {
            "on run argv",
            "set msg to item 1 of argv",
            "activate",
            "set r to " + Dialog,
            $"if gave up of r then return \"{GaveUp}\"",
            "return button returned of r",
            "end run",
        };

        private const String CoreServices = "/System/Library/Frameworks/CoreServices.framework/CoreServices";
        private const UInt32 TypeApplicationBundleId = 0x62756E64; // 'bund'
        private const UInt32 TypeWildCard = 0x2A2A2A2A;            // '****'
        private const Int32 ProcNotFound = -600;

        // AEDataModel.h declares AEDesc under #pragma pack(push, 2).
        [StructLayout(LayoutKind.Sequential, Pack = 2)]
        private struct AEDesc
        {
            public UInt32 DescriptorType;
            public IntPtr DataHandle;
        }

        [DllImport(CoreServices)]
        private static extern Int16 AECreateDesc(UInt32 typeCode, Byte[] dataPtr, IntPtr dataSize, out AEDesc result);

        [DllImport(CoreServices)]
        private static extern Int16 AEDisposeDesc(ref AEDesc desc);

        [DllImport(CoreServices)]
        private static extern Int32 AEDeterminePermissionToAutomateTarget(
            ref AEDesc target, UInt32 eventClass, UInt32 eventId, [MarshalAs(UnmanagedType.U1)] Boolean askUserIfNeeded);

        /// <summary>
        /// macOS Automation status for this process controlling the given app, asked with
        /// askUserIfNeeded = false, so it never shows a permission prompt. 0 = allowed,
        /// -1744 = would ask, -1743 = denied, -600 = the app is not running.
        /// </summary>
        internal static Int32 AutomationStatus(String bundleId)
        {
            var bytes = System.Text.Encoding.UTF8.GetBytes(bundleId);
            if (AECreateDesc(TypeApplicationBundleId, bytes, (IntPtr)bytes.Length, out var target) != 0)
            {
                return Int32.MinValue;
            }
            try
            {
                return AEDeterminePermissionToAutomateTarget(ref target, TypeWildCard, TypeWildCard, false);
            }
            finally
            {
                AEDisposeDesc(ref target);
            }
        }

        /// <summary>
        /// True only when System Events may already be controlled. If it is not running it is
        /// started in the background first (open -g needs no permission) and asked again.
        /// </summary>
        internal static Boolean SystemEventsAllowed()
        {
            try
            {
                var status = AutomationStatus("com.apple.systemevents");
                if (status == ProcNotFound)
                {
                    LegacyBridge.RunTool("/usr/bin/open", new[] { "-g", "-b", "com.apple.systemevents" }, 5000);
                    for (var i = 0; i < 10 && status == ProcNotFound; i++)
                    {
                        Thread.Sleep(200);
                        status = AutomationStatus("com.apple.systemevents");
                    }
                }
                PluginLog.Info($"Automation permission for System Events (no prompt): {status}");
                return status == 0;
            }
            catch (Exception ex)
            {
                PluginLog.Warning($"Could not check the Automation permission: {ex.Message}");
                return false;
            }
        }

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
                foreach (var line in SystemEventsAllowed() ? SystemEventsScript : PlainScript)
                {
                    startInfo.ArgumentList.Add("-e");
                    startInfo.ArgumentList.Add(line);
                }
                startInfo.ArgumentList.Add(message);
                if (_cancelled)
                {
                    return ConsentAnswer.NoAnswer; // plugin unloaded during the permission check (review S2)
                }
                using var process = Process.Start(startInfo);
                lock (Gate)
                {
                    _open = process;
                }
                var stdout = process.StandardOutput.ReadToEndAsync();
                var stderr = process.StandardError.ReadToEndAsync();
                var exited = process.WaitForExit(200_000); // above the script's 180 s timeout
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
        /// <summary>Called from Initialize (plugin load).</summary>
        public static void Reset() => _cancelled = false;

        public static void Cancel()
        {
            _cancelled = true;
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
