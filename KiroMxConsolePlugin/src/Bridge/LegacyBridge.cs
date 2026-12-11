namespace Loupedeck.KiroMxConsolePlugin
{
    using System;
    using System.Collections.Generic;
    using System.Diagnostics;
    using System.IO;
    using System.Linq;
    using System.Runtime.InteropServices;
    using System.Text.Json;
    using System.Threading;

    internal enum LegacyKind
    {
        Unknown,
        /// <summary>The 1.6 standalone Bridge: node running tsx src/index.ts from packages/bridge.</summary>
        Tsx,
        /// <summary>A 1.6 embedded Bridge binary left behind by an older plugin instance.</summary>
        Embedded,
    }

    internal sealed class LegacyAgent
    {
        public String PlistPath { get; init; }
        public Boolean Exists { get; init; }
        public String WorkingDirectory { get; init; }
        /// <summary>True only when the plist is the one Kirocan's own installer wrote.</summary>
        public Boolean Matches { get; init; }
        public Boolean IsLoaded { get; init; }
        /// <summary>
        /// True when the agent's packages/bridge has no src/auth.ts: 1.6 or older source,
        /// which serves the control port without a token. 1.7 added auth.ts.
        /// </summary>
        public Boolean IsLegacySource { get; init; }
    }

    internal sealed class LegacyProcess
    {
        public Int32 Pid { get; init; }
        public LegacyKind Kind { get; init; }
        /// <summary>Working directory (Tsx) or executable path (Embedded/Unknown), for messages.</summary>
        public String Where { get; init; }
    }

    internal sealed class LegacyFinding
    {
        /// <summary>True when everything holding port 9848 (or about to) is a Kirocan 1.6 Bridge.</summary>
        public Boolean IsOurs { get; init; }
        public LegacyAgent Agent { get; init; }
        public IReadOnlyList<LegacyProcess> Processes { get; init; }
        /// <summary>Set when a listener on 9848 is not ours: "&lt;exe name&gt;, PID n".</summary>
        public String UnknownDescription { get; init; }
        /// <summary>True when a matched old Bridge listens on an address other than loopback.</summary>
        public Boolean NetworkExposed { get; init; }
    }

    /// <summary>
    /// Detects and, after user consent, replaces a Kirocan 1.6 Bridge.
    /// Only the exact launch agent ~/Library/LaunchAgents/com.mxkiro.bridge.plist and
    /// processes that listen on port 9848 and are positively identified as a Kirocan
    /// Bridge are ever touched. No name or pattern matching is used.
    /// </summary>
    internal static class LegacyBridge
    {
        public const String AgentLabel = "com.mxkiro.bridge";
        private const Int32 ControlPort = 9848;
        private const Int32 LegacyWsPort = 9847;
        private const Int32 SIGTERM = 15;

        private const String Lsof = "/usr/sbin/lsof";
        private const String Ps = "/bin/ps";
        private const String Plutil = "/usr/bin/plutil";
        private const String Launchctl = "/bin/launchctl";

        [DllImport("libc")]
        private static extern UInt32 getuid();

        [DllImport("libc", SetLastError = true)]
        private static extern Int32 kill(Int32 pid, Int32 sig);

        private static String Home => Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);

        public static String AgentPlistPath => Path.Combine(Home, "Library", "LaunchAgents", AgentLabel + ".plist");

        public static String DisabledAgentsDir => Path.Combine(Home, ".kiro-mx", "disabled-launch-agents");

        private static String AgentTarget => $"gui/{getuid()}/{AgentLabel}";

        /// <summary>
        /// Runs a system tool without a shell. Arguments are passed as argv.
        /// </summary>
        public static (Int32 Exit, String Stdout) RunTool(String file, IReadOnlyList<String> args, Int32 timeoutMs)
        {
            var startInfo = new ProcessStartInfo
            {
                FileName = file,
                UseShellExecute = false,
                CreateNoWindow = true,
                RedirectStandardOutput = true,
                RedirectStandardError = true,
            };
            foreach (var arg in args)
            {
                startInfo.ArgumentList.Add(arg);
            }

            using var process = Process.Start(startInfo);
            var stdout = process.StandardOutput.ReadToEndAsync();
            _ = process.StandardError.ReadToEndAsync();
            if (!process.WaitForExit(timeoutMs))
            {
                try
                {
                    process.Kill();
                }
                catch
                {
                    // Already gone
                }
                return (-1, "");
            }
            return (process.ExitCode, stdout.Wait(1000) ? stdout.Result : "");
        }

        /// <summary>
        /// PIDs of every process listening on TCP 9848.
        /// </summary>
        public static IReadOnlyList<Int32> ListenerPids()
        {
            var (_, output) = RunTool(Lsof, new[] { "-nP", $"-iTCP:{ControlPort}", "-sTCP:LISTEN", "-Fp" }, 5000);
            return output.Split('\n')
                .Where(line => line.StartsWith("p"))
                .Select(line => Int32.TryParse(line.Substring(1), out var pid) ? pid : 0)
                .Where(pid => pid > 0)
                .Distinct()
                .ToList();
        }

        /// <summary>
        /// PIDs listening on 9848 or 9847 on any address family, except the plugin's own
        /// Bridge, whose listen addresses show a Kirocan 1.6 shape: anything on 9847, or
        /// 9848 on an address other than 127.0.0.1. A 1.7+ Bridge listens on
        /// 127.0.0.1:9848 only, so an adopted 1.7+ Bridge (also a dev one) never matches.
        /// A 1.6 Bridge binds *:9848, so it can share the port with ours on 127.0.0.1.
        /// </summary>
        public static IReadOnlyList<Int32> LegacyShapedListenerPids(Int32? ownPid) => ShapedListeners(ownPid, out _);

        /// <summary>Same as LegacyShapedListenerPids; also returns the PIDs that listen on a
        /// non-loopback address (anything but 127.0.0.1, [::1] or localhost).</summary>
        public static IReadOnlyList<Int32> ShapedListeners(Int32? ownPid, out HashSet<Int32> nonLoopback)
        {
            nonLoopback = new HashSet<Int32>();
            var (_, output) = RunTool(Lsof, new[] { "-nP", $"-iTCP:{ControlPort}", $"-iTCP:{LegacyWsPort}", "-sTCP:LISTEN", "-Fpn" }, 5000);
            var result = new List<Int32>();
            var pid = 0;
            foreach (var line in output.Split('\n'))
            {
                if (line.StartsWith("p"))
                {
                    pid = Int32.TryParse(line.Substring(1), out var p) ? p : 0;
                    continue;
                }
                if (!line.StartsWith("n") || pid <= 0 || pid == ownPid || result.Contains(pid))
                {
                    continue;
                }
                var name = line.Substring(1);
                var colon = name.LastIndexOf(':');
                if (colon < 0)
                {
                    continue;
                }
                var host = name.Substring(0, colon);
                var port = name.Substring(colon + 1);
                if ((port == LegacyWsPort.ToString() || port == ControlPort.ToString()) &&
                    host != "127.0.0.1" && host != "[::1]" && host != "localhost")
                {
                    nonLoopback.Add(pid);
                }
                if (port == LegacyWsPort.ToString() || (port == ControlPort.ToString() && host != "127.0.0.1"))
                {
                    result.Add(pid);
                }
            }
            return result;
        }

        /// <summary>
        /// True when dir is an absolute .../packages/bridge directory whose package.json
        /// names @mxkiro/bridge.
        /// </summary>
        private static Boolean IsBridgePackageDir(String dir)
        {
            if (String.IsNullOrEmpty(dir) || !Path.IsPathRooted(dir))
            {
                return false;
            }
            var segments = dir.TrimEnd('/').Split('/');
            if (segments.Length < 2 ||
                segments[^1] != "bridge" ||
                segments[^2] != "packages")
            {
                return false;
            }
            try
            {
                var packageJson = Path.Combine(dir, "package.json");
                if (!File.Exists(packageJson))
                {
                    return false;
                }
                using var doc = JsonDocument.Parse(File.ReadAllText(packageJson));
                return doc.RootElement.TryGetProperty("name", out var name) &&
                    name.ValueKind == JsonValueKind.String &&
                    name.GetString() == "@mxkiro/bridge";
            }
            catch
            {
                return false;
            }
        }

        /// <summary>
        /// Reads the Kirocan launch agent, if present, and checks it was written by
        /// Kirocan's installer: label com.mxkiro.bridge, ProgramArguments
        /// [&lt;...&gt;/npx, tsx, src/index.ts] and a packages/bridge working directory.
        /// </summary>
        public static LegacyAgent ReadAgent()
        {
            var path = AgentPlistPath;
            var isLoaded = IsAgentLoaded();
            if (!File.Exists(path))
            {
                return new LegacyAgent { PlistPath = path, Exists = false, Matches = false, IsLoaded = isLoaded };
            }

            String workingDirectory = null;
            var matches = false;
            try
            {
                var (exit, json) = RunTool(Plutil, new[] { "-convert", "json", "-o", "-", path }, 5000);
                if (exit == 0)
                {
                    using var doc = JsonDocument.Parse(json);
                    var root = doc.RootElement;
                    var label = root.TryGetProperty("Label", out var l) && l.ValueKind == JsonValueKind.String
                        ? l.GetString() : null;
                    var args = root.TryGetProperty("ProgramArguments", out var a) && a.ValueKind == JsonValueKind.Array
                        ? a.EnumerateArray().Select(e => e.ValueKind == JsonValueKind.String ? e.GetString() : null).ToList()
                        : new List<String>();
                    workingDirectory = root.TryGetProperty("WorkingDirectory", out var w) && w.ValueKind == JsonValueKind.String
                        ? w.GetString() : null;

                    matches = label == AgentLabel &&
                        args.Count == 3 &&
                        args[0] != null && Path.GetFileName(args[0]) == "npx" &&
                        args[1] == "tsx" &&
                        args[2] == "src/index.ts" &&
                        IsBridgePackageDir(workingDirectory);
                }
            }
            catch (Exception ex)
            {
                PluginLog.Warning($"Could not read {path}: {ex.Message}");
            }

            return new LegacyAgent
            {
                PlistPath = path,
                Exists = true,
                WorkingDirectory = workingDirectory,
                Matches = matches,
                IsLoaded = isLoaded,
                IsLegacySource = matches && !File.Exists(Path.Combine(workingDirectory, "src", "auth.ts")),
            };
        }

        private static Boolean IsAgentLoaded()
        {
            // Exit 0: loaded. Exit 113: no such service.
            var (exit, _) = RunTool(Launchctl, new[] { "print", AgentTarget }, 5000);
            return exit == 0;
        }

        /// <summary>
        /// True when the Kirocan 1.6 launch agent is loaded and would restart its Bridge.
        /// </summary>
        public static Boolean IsMatchedAgentLoaded()
        {
            var agent = ReadAgent();
            return agent.Matches && agent.IsLoaded;
        }

        private static String ExecutablePath(Int32 pid)
        {
            // On macOS, comm= prints the full executable path.
            var (exit, output) = RunTool(Ps, new[] { "-p", pid.ToString(), "-o", "comm=" }, 5000);
            return exit == 0 ? output.Trim() : null;
        }

        /// <summary>
        /// Identifies a process that listens on 9848. Embedded: its executable is one of the
        /// plugin's own Bridge paths and it is not this plugin's child. Tsx: its cwd is the
        /// @mxkiro/bridge package and its command line runs tsx src/index.ts.
        /// </summary>
        public static LegacyKind Classify(Int32 pid, IReadOnlyList<String> knownBridgePaths, out String where)
        {
            where = null;
            try
            {
                var exe = ExecutablePath(pid);
                where = exe;
                if (String.IsNullOrEmpty(exe))
                {
                    return LegacyKind.Unknown;
                }

                if (knownBridgePaths.Any(p => String.Equals(p, exe, StringComparison.Ordinal)))
                {
                    var (ppidExit, ppidOut) = RunTool(Ps, new[] { "-p", pid.ToString(), "-o", "ppid=" }, 5000);
                    if (ppidExit == 0 && Int32.TryParse(ppidOut.Trim(), out var ppid) && ppid != Environment.ProcessId)
                    {
                        return LegacyKind.Embedded;
                    }
                    return LegacyKind.Unknown;
                }

                var (cwdExit, cwdOut) = RunTool(Lsof, new[] { "-a", "-p", pid.ToString(), "-d", "cwd", "-Fn" }, 5000);
                var cwd = cwdExit == 0
                    ? cwdOut.Split('\n').FirstOrDefault(line => line.StartsWith("n"))?.Substring(1)
                    : null;
                if (!IsBridgePackageDir(cwd))
                {
                    return LegacyKind.Unknown;
                }

                var (cmdExit, command) = RunTool(Ps, new[] { "-p", pid.ToString(), "-o", "command=" }, 5000);
                if (cmdExit != 0)
                {
                    return LegacyKind.Unknown;
                }
                var tokens = command.Split((Char[])null, StringSplitOptions.RemoveEmptyEntries);
                if (tokens.Contains("src/index.ts") && command.Contains("tsx"))
                {
                    where = cwd;
                    return LegacyKind.Tsx;
                }
                return LegacyKind.Unknown;
            }
            catch (Exception ex)
            {
                PluginLog.Warning($"Could not identify PID {pid}: {ex.Message}");
                return LegacyKind.Unknown;
            }
        }

        /// <summary>
        /// Looks at who holds port 9848 and at the Kirocan launch agent. With ownPid set
        /// (the plugin's own Bridge is running), only Kirocan 1.6-shaped listeners next to
        /// it are examined (LegacyShapedListenerPids), and an unidentified one is logged
        /// but left alone: it is not on Kirocan's 127.0.0.1 port.
        /// </summary>
        public static LegacyFinding Find(IReadOnlyList<String> knownBridgePaths, Boolean coexisting = false, Int32? ownPid = null)
        {
            var agent = ReadAgent();
            var processes = new List<LegacyProcess>();
            String unknown = null;

            var nonLoopback = new HashSet<Int32>();
            if (!coexisting)
            {
                ShapedListeners(null, out nonLoopback); // addresses only, for NetworkExposed
            }
            foreach (var pid in coexisting ? ShapedListeners(ownPid, out nonLoopback) : ListenerPids())
            {
                var kind = Classify(pid, knownBridgePaths, out var where);
                if (kind == LegacyKind.Unknown)
                {
                    var name = String.IsNullOrEmpty(where) ? "unknown program" : Path.GetFileName(where);
                    if (coexisting)
                    {
                        PluginLog.Warning($"Another program listens next to the Kirocan bridge ({name}, PID {pid}); left alone");
                        continue;
                    }
                    unknown ??= $"{name}, PID {pid}";
                }
                processes.Add(new LegacyProcess { Pid = pid, Kind = kind, Where = where });
            }

            var agentWillRestart = agent.Matches && agent.IsLoaded;
            // Next to our own Bridge: a 1.6-shaped Kirocan listener, or Kirocan's launch agent
            // (loaded, or its plist present for the next login) running 1.6 source. An agent
            // running 1.7+ source (dev installs) is not a finding.
            var isOurs = coexisting
                ? processes.Count > 0 || (agent.IsLegacySource && (agent.IsLoaded || agent.Exists))
                : unknown == null && (processes.Count > 0 || agentWillRestart);

            PluginLog.Info(
                $"Legacy bridge check: listeners [{String.Join(", ", processes.Select(p => $"{p.Pid}={p.Kind} ({p.Where})"))}], " +
                $"agent {agent.PlistPath} exists={agent.Exists} matches={agent.Matches} loaded={agent.IsLoaded} legacySource={agent.IsLegacySource}, " +
                $"{(coexisting ? $"next to the running bridge (own PID {ownPid?.ToString() ?? "none"})" : "port probe")}, ours={isOurs}");

            return new LegacyFinding
            {
                IsOurs = isOurs,
                Agent = agent,
                Processes = processes,
                UnknownDescription = unknown,
                NetworkExposed = processes.Any(p => p.Kind != LegacyKind.Unknown && nonLoopback.Contains(p.Pid)),
            };
        }

        private static Boolean IsAlive(Int32 pid) => kill(pid, 0) == 0;

        /// <summary>
        /// Stops the Kirocan 1.6 Bridge: boots out the launch agent, moves its plist
        /// unchanged to ~/.kiro-mx/disabled-launch-agents/, then stops each re-verified
        /// listener (SIGTERM, SIGKILL after 5 s) and waits for port 9848 to be free. With
        /// ownPid set, only 1.6-shaped Kirocan listeners are stopped, the plugin's own Bridge
        /// keeps running, and the wait ends when none of them is left.
        /// </summary>
        public static Boolean Replace(IReadOnlyList<String> knownBridgePaths, out String failureReason, Boolean coexisting = false, Int32? ownPid = null)
        {
            failureReason = null;
            var agent = ReadAgent();

            // 1. Stop the launch agent so KeepAlive no longer restarts the Bridge.
            if (agent.Matches && agent.IsLoaded)
            {
                var (exit, _) = RunTool(Launchctl, new[] { "bootout", AgentTarget }, 15000);
                PluginLog.Info($"launchctl bootout {AgentTarget} exited {exit}");

                // bootout returns before launchd has finished removing the job.
                var unloadDeadline = DateTime.UtcNow.AddSeconds(10);
                while (IsAgentLoaded() && DateTime.UtcNow < unloadDeadline)
                {
                    Thread.Sleep(250);
                }
                if (IsAgentLoaded())
                {
                    failureReason = $"the login item {AgentLabel} could not be stopped";
                    return false;
                }
            }

            // 2. Move the plist out of ~/Library/LaunchAgents so it does not load at next login.
            if (agent.Matches && File.Exists(agent.PlistPath))
            {
                try
                {
                    Directory.CreateDirectory(DisabledAgentsDir);
                    var target = Path.Combine(DisabledAgentsDir, AgentLabel + ".plist");
                    if (File.Exists(target))
                    {
                        target = Path.Combine(DisabledAgentsDir, $"{AgentLabel}.{DateTime.Now:yyyyMMdd-HHmmss}.plist");
                    }
                    File.Move(agent.PlistPath, target, overwrite: false);
                    PluginLog.Info($"Moved {agent.PlistPath} to {target}");
                }
                catch (Exception ex)
                {
                    failureReason = $"the login item file could not be moved ({ex.Message})";
                    return false;
                }
            }

            // 3. Stop every re-verified Kirocan listener still on the port.
            var signalled = new List<Int32>();
            foreach (var pid in coexisting ? LegacyShapedListenerPids(ownPid) : ListenerPids())
            {
                var kind = Classify(pid, knownBridgePaths, out var where);
                if (kind == LegacyKind.Unknown && coexisting)
                {
                    continue; // not Kirocan's, and not on Kirocan's 127.0.0.1 port
                }
                if (kind == LegacyKind.Unknown)
                {
                    failureReason = $"port 9848 is now used by another program ({Path.GetFileName(where ?? "unknown")}, PID {pid})";
                    return false;
                }
                if (kill(pid, SIGTERM) == 0)
                {
                    PluginLog.Info($"Sent SIGTERM to old bridge PID {pid} ({kind}, {where})");
                    signalled.Add(pid);
                }
            }

            // 4. Give them 5 s, then force-stop any re-verified survivor.
            var deadline = DateTime.UtcNow.AddSeconds(5);
            while (signalled.Any(IsAlive) && DateTime.UtcNow < deadline)
            {
                Thread.Sleep(250);
            }
            foreach (var pid in signalled.Where(IsAlive))
            {
                if (Classify(pid, knownBridgePaths, out var where) == LegacyKind.Unknown)
                {
                    continue;
                }
                try
                {
                    using var process = Process.GetProcessById(pid);
                    process.Kill();
                    PluginLog.Info($"Force-stopped old bridge PID {pid} ({where})");
                }
                catch (Exception ex)
                {
                    PluginLog.Warning($"Could not force-stop PID {pid}: {ex.Message}");
                }
            }

            // 5. Wait for the port to be free (or, next to our own Bridge, for the old ones to go).
            deadline = DateTime.UtcNow.AddSeconds(10);
            while (DateTime.UtcNow < deadline)
            {
                if (coexisting
                    ? !LegacyShapedListenerPids(ownPid).Any(pid => Classify(pid, knownBridgePaths, out _) != LegacyKind.Unknown)
                    : ListenerPids().Count == 0)
                {
                    return true;
                }
                Thread.Sleep(500);
            }
            failureReason = coexisting ? "the old bridge did not stop" : "port 9848 did not become free";
            return false;
        }
    }
}
