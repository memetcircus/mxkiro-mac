namespace Loupedeck.KiroMxConsolePlugin
{
    using System;
    using System.Collections.Generic;
    using System.Linq;
    using System.Net;
    using System.Text.Json;
    using System.Threading;
    using System.Threading.Tasks;

    public enum BridgeState
    {
        Starting,
        Ready,
        OldBridgeDetected,
        AwaitingConsent,
        Declined,
        Replacing,
        ReplaceFailed,
        PortBusy,
        StartFailed,
    }

    /// <summary>
    /// Decides whether the plugin may talk to the Bridge on 127.0.0.1:9848.
    /// Requests are only sent in Ready. When a Kirocan 1.6 Bridge holds the port, every key
    /// shows "Old bridge / Press to fix" and Logi Options+ shows a plugin error. A key press
    /// opens the "Replace Old Bridge" dialog; only a yes there touches the old Bridge.
    /// As soon as the port is free the plugin starts its own Bridge, without a reload.
    /// When the plugin's own Bridge cannot start or stops by itself, every key shows
    /// "Bridge failed / Press to retry" and Options+ shows the reason; a key press retries,
    /// at most once every 5 s.
    /// </summary>
    public static class BridgeSupervisor
    {
        private const String SupportUrl = "https://github.com/memetcircus/mxkiro-mac#upgrading-from-16-or-older";
        private const String SupportUrlTitle = "How to fix";
        private const String TroubleshootingUrl = "https://github.com/memetcircus/mxkiro-mac#troubleshooting";
        private static readonly TimeSpan RetryInterval = TimeSpan.FromSeconds(5);
        private static readonly TimeSpan ExitProbeInterval = TimeSpan.FromSeconds(30);

        private static readonly Object Gate = new Object();
        private static BridgeState _state = BridgeState.Starting;
        private static Action<PluginStatus, String, String, String> _setStatus;
        private static Func<String> _spawnOwnBridge;
        private static Action _reprobe;
        private static Boolean _ownBridgeExited;
        private static String _ownBridgeExitReason;
        private static DateTime _lastStartAttemptUtc = DateTime.MinValue;
        private static DateTime _lastExitProbeUtc = DateTime.MinValue;
        private static Boolean _stoppedAfterReady;
        private static IReadOnlyList<String> _knownBridgePaths = Array.Empty<String>();
        private static Int32 _tickCount;
        private static Int32 _tickBusy;
        private static Func<Int32?> _ownBridgePid;
        private static Int32 _readyTickCount;
        private static Int32 _legacyCheckBusy;
        private static DateTime _lastPressCheckUtc = DateTime.MinValue;
        private static readonly TimeSpan PressCheckInterval = TimeSpan.FromSeconds(5);
        /// <summary>True when the old Bridge was found next to a running Kirocan Bridge.</summary>
        private static volatile Boolean _coexisting;
        /// <summary>The old Bridge next to ours was seen on a non-loopback address.</summary>
        private static volatile Boolean _exposed;
        private static volatile Boolean _shutdown;

        /// <summary>
        /// Raised after every state change, outside the lock. Keys redraw on it.
        /// </summary>
        public static event Action StateChanged;

        public static BridgeState State
        {
            get
            {
                lock (Gate)
                {
                    return _state;
                }
            }
        }

        public static Boolean AllowsRequests => State == BridgeState.Ready;

        /// <summary>
        /// Text drawn on every Kirocan key while requests are blocked; null otherwise.
        /// </summary>
        public static String BlockedKeyText => State switch
        {
            BridgeState.OldBridgeDetected => "Old bridge\nPress to fix",
            BridgeState.Declined => "Old bridge\nPress to fix",
            BridgeState.ReplaceFailed => "Old bridge\nPress to fix",
            BridgeState.AwaitingConsent => "Old bridge\nSee dialog",
            BridgeState.Replacing => "Replacing\nold bridge",
            BridgeState.PortBusy => "Port 9848\nin use",
            BridgeState.StartFailed => StoppedAfterReady ? "Bridge stopped\nPress to restart" : "Bridge failed\nPress to retry",
            BridgeState.Starting => "Starting\nbridge",
            _ => null,
        };

        private static Boolean StoppedAfterReady
        {
            get
            {
                lock (Gate)
                {
                    return _stoppedAfterReady;
                }
            }
        }

        private static Boolean IsBlockedIdle(BridgeState state) =>
            state == BridgeState.OldBridgeDetected ||
            state == BridgeState.Declined ||
            state == BridgeState.ReplaceFailed ||
            state == BridgeState.PortBusy;

        public static void Initialize(
            Action<PluginStatus, String, String, String> setStatus,
            Func<String> spawnOwnBridge,
            IReadOnlyList<String> knownBridgePaths,
            Action reprobe = null,
            Func<Int32?> ownBridgePid = null)
        {
            _setStatus = setStatus;
            _spawnOwnBridge = spawnOwnBridge;
            _reprobe = reprobe;
            _ownBridgePid = ownBridgePid;
            _coexisting = false;
            _exposed = false;
            _readyTickCount = 0;
            _knownBridgePaths = knownBridgePaths;
            _shutdown = false;
            ConsentDialog.Reset();
            _lastExitProbeUtc = DateTime.MinValue;
            lock (Gate)
            {
                _state = BridgeState.Starting;
            }
        }

        /// <summary>
        /// Sets the state, then updates the plugin status and redraws the keys.
        /// </summary>
        private static void Transition(BridgeState next, PluginStatus? status, String message, String url = SupportUrl)
        {
            lock (Gate)
            {
                _state = next;
            }
            PluginLog.Info($"Bridge state: {next}" + (message != null ? $" ({message})" : ""));
            if (status.HasValue)
            {
                try
                {
                    if (status == PluginStatus.Normal)
                    {
                        _setStatus?.Invoke(PluginStatus.Normal, null, null, null);
                    }
                    else
                    {
                        _setStatus?.Invoke(status.Value, message, url, SupportUrlTitle);
                    }
                }
                catch (Exception ex)
                {
                    PluginLog.Warning($"Could not update plugin status: {ex.Message}");
                }
            }
            try
            {
                StateChanged?.Invoke();
            }
            catch (Exception ex)
            {
                PluginLog.Warning($"Key redraw failed: {ex.Message}");
            }
        }

        private static void SetReady()
        {
            _coexisting = false;
            _exposed = false;
            Transition(BridgeState.Ready, PluginStatus.Normal, null);
        }

        /// <summary>Only when the old Bridge was seen on a non-loopback address (either start order).</summary>
        private static String ExposureNote => _exposed ? " It can be reached from your network without a password." : "";

        private static void SetOldBridgeDetected() => Transition(
            BridgeState.OldBridgeDetected,
            PluginStatus.Error,
            "An old Kirocan bridge (1.6 or earlier) is blocking this version." + ExposureNote + " Press any Kirocan key to replace it.");

        private static void SetDeclined() => Transition(
            BridgeState.Declined,
            PluginStatus.Error,
            "Kirocan is blocked: the old bridge (1.6 or earlier) was kept." + ExposureNote + " Press any Kirocan key to replace it.");

        private static void SetReplaceFailed(String reason) => Transition(
            BridgeState.ReplaceFailed,
            PluginStatus.Error,
            $"Could not replace the old bridge: {reason}. Press any Kirocan key to try again.");

        private static void SetPortBusy(String owner)
        {
            _coexisting = false;
            _exposed = false; // review S2: no coexisting re-probe loop against a foreign program
            SetPortBusyStatus(owner);
        }

        private static void SetPortBusyStatus(String owner) => Transition(
            BridgeState.PortBusy,
            PluginStatus.Error,
            $"Port 9848 is used by another program ({owner}). Kirocan starts its bridge as soon as the port is free.");

        /// <summary>The Bridge never got to Ready: spawn failed, or it exited before Ready.</summary>
        private static void SetStartFailed(String reason)
        {
            _coexisting = false;
            _exposed = false;
            lock (Gate)
            {
                _stoppedAfterReady = false;
            }
            Transition(
                BridgeState.StartFailed,
                PluginStatus.Error,
                $"The Kirocan bridge could not start ({reason}). Press any Kirocan key to try again.",
                TroubleshootingUrl);
        }

        /// <summary>The Bridge was Ready and then exited without being stopped.</summary>
        private static void SetStoppedUnexpectedly(String reason)
        {
            _coexisting = false;
            _exposed = false;
            lock (Gate)
            {
                _stoppedAfterReady = true;
            }
            Transition(
                BridgeState.StartFailed,
                PluginStatus.Error,
                $"The Kirocan bridge stopped unexpectedly ({reason}). Press any Kirocan key to restart it.",
                TroubleshootingUrl);
        }

        /// <summary>
        /// Starts the plugin's own Bridge. Used at load, whenever the port becomes free and
        /// on a retry, so no plugin reload is needed. Returns null on success, else the reason.
        /// </summary>
        private static String StartOwnBridge()
        {
            if (_shutdown)
            {
                return "the plugin is unloading";
            }
            lock (Gate)
            {
                _ownBridgeExited = false;
                _ownBridgeExitReason = null;
                _lastStartAttemptUtc = DateTime.UtcNow;
            }
            if (_spawnOwnBridge == null)
            {
                return "no start method";
            }
            return _spawnOwnBridge();
        }

        /// <summary>
        /// Moves to Ready after the own Bridge was started, unless it already exited. The
        /// exit check and the Ready write share one lock, so OnOwnBridgeExited either runs
        /// before (and is seen here) or after (and sees Ready).
        /// </summary>
        private static void SetReadyAfterSpawn()
        {
            String exitReason;
            lock (Gate)
            {
                exitReason = _ownBridgeExited ? _ownBridgeExitReason : null;
                if (exitReason == null)
                {
                    _state = BridgeState.Ready;
                }
            }
            if (exitReason != null)
            {
                SetStartFailed(exitReason);
                return;
            }
            SetReady();
            // An exit that landed between the lock and SetReady was overwritten by it.
            lock (Gate)
            {
                exitReason = _ownBridgeExited && _state == BridgeState.Ready ? _ownBridgeExitReason : null;
            }
            if (exitReason != null)
            {
                SetStoppedUnexpectedly(exitReason);
            }
        }

        /// <summary>
        /// Retries through the load probe, so whatever holds port 9848 by now is classified
        /// as at load: a 1.7+ Bridge is adopted, a 1.6 Bridge gets the consent flow, a
        /// foreign program shows "Port 9848 in use", and only a free port starts our own.
        /// </summary>
        private static void Reprobe()
        {
            if (_shutdown)
            {
                return;
            }
            if (_reprobe != null)
            {
                _reprobe();
            }
            else
            {
                StartOrFail();
            }
        }

        /// <summary>
        /// Called by the plugin when its own Bridge process exits without being stopped.
        /// From Ready the keys go to "Bridge failed"; before Ready, SetReadyAfterSpawn sees it.
        /// If another program now listens on 9848, the probe runs once to classify it.
        /// </summary>
        public static void OnOwnBridgeExited(String reason)
        {
            if (_shutdown)
            {
                return;
            }
            Boolean wasReady;
            lock (Gate)
            {
                _ownBridgeExited = true;
                _ownBridgeExitReason = reason;
                wasReady = _state == BridgeState.Ready;
            }
            PluginLog.Warning(wasReady
                ? $"Own bridge stopped unexpectedly: {reason}"
                : $"Own bridge exited before it was ready: {reason}");
            if (wasReady)
            {
                SetStoppedUnexpectedly(reason);
            }
            // Another program holds the port now (for example a 1.6 launch agent that won
            // it at login): classify it once through the probe. Nothing listening means
            // the Bridge itself failed; that waits for a key press. At most one such probe
            // every 30 s, so a listener the probe cannot classify cannot cause a loop.
            Boolean portTaken;
            try
            {
                portTaken = LegacyBridge.ListenerPids().Count > 0;
            }
            catch
            {
                portTaken = false;
            }
            if (portTaken)
            {
                Task.Run(() =>
                {
                    // An exit before Ready settles in SetReadyAfterSpawn; wait for it (≤ 2 s).
                    for (var i = 0; i < 40 && State == BridgeState.Starting; i++)
                    {
                        Thread.Sleep(50);
                    }
                    lock (Gate)
                    {
                        if (_shutdown || _state != BridgeState.StartFailed ||
                            DateTime.UtcNow - _lastExitProbeUtc < ExitProbeInterval)
                        {
                            return;
                        }
                        _lastExitProbeUtc = DateTime.UtcNow;
                        _state = BridgeState.Starting;
                        _lastStartAttemptUtc = DateTime.UtcNow;
                    }
                    PluginLog.Info("Port 9848 is held by another program, probing it");
                    Reprobe();
                });
            }
        }

        private static void StartOrFail()
        {
            var error = StartOwnBridge();
            if (error != null)
            {
                PluginLog.Warning($"Own bridge could not be started: {error}");
                SetStartFailed(error);
                return;
            }
            SetReadyAfterSpawn();
        }

        /// <summary>
        /// Called once by Load with the outcome of the unauthenticated /health probe:
        /// null status = nothing answered.
        /// </summary>
        public static void OnProbeResult(HttpStatusCode? status, String body)
        {
            if (status == null)
            {
                StartOrFail();
                return;
            }

            if (status == HttpStatusCode.Unauthorized)
            {
                // A hardened (1.7+) Bridge is already running: take over its token.
                if (BridgeAuth.AdoptTokenFromFile())
                {
                    PluginLog.Info("Bridge already running, adopted its token");
                }
                else
                {
                    PluginLog.Warning(
                        "Bridge already running but its token could not be read from " +
                        $"{BridgeAuth.TokenFilePath} — requests will be rejected until that Bridge is restarted");
                }
                SetReady();
                return;
            }

            if (status == HttpStatusCode.OK && IsLegacyHealth(body))
            {
                // Served /health without a token: a 1.6 or older Bridge. Never send it anything else.
                var finding = LegacyBridge.Find(_knownBridgePaths);
                if (finding.IsOurs)
                {
                    _exposed = finding.NetworkExposed;
                    SetOldBridgeDetected();
                    return;
                }
                if (finding.UnknownDescription != null)
                {
                    SetPortBusy(finding.UnknownDescription);
                    return;
                }
                // It went away between the probe and the check.
                StartOrFail();
                return;
            }

            // Something else answers on 9848.
            var owner = DescribeListeners();
            PluginLog.Warning($"Port 9848 answered /health with {(Int32)status}; not a Kirocan bridge");
            SetPortBusy(owner);
        }

        private static Boolean IsLegacyHealth(String body)
        {
            try
            {
                using var doc = JsonDocument.Parse(body ?? "");
                return doc.RootElement.ValueKind == JsonValueKind.Object &&
                    doc.RootElement.TryGetProperty("status", out var s) &&
                    s.ValueKind == JsonValueKind.String &&
                    s.GetString() == "ok";
            }
            catch
            {
                return false;
            }
        }

        private static String DescribeListeners()
        {
            var finding = LegacyBridge.Find(_knownBridgePaths);
            if (finding.UnknownDescription != null)
            {
                return finding.UnknownDescription;
            }
            var first = finding.Processes.FirstOrDefault();
            return first == null ? "unknown program" : $"{System.IO.Path.GetFileName(first.Where ?? "unknown")}, PID {first.Pid}";
        }

        /// <summary>
        /// Called every 500 ms while Ready: 5 s after Ready and then every 30 s, checks in
        /// the background (lsof, no HTTP) for a Kirocan 1.6 Bridge listening next to the
        /// running one, for example a 1.6 launch agent that started after the plugin and
        /// bound *:9848 and *:9847, reachable from the network. Found: OldBridgeDetected.
        /// </summary>
        public static void TickWhileReady()
        {
            if (_shutdown || State != BridgeState.Ready)
            {
                return;
            }
            if (Interlocked.Increment(ref _readyTickCount) % 60 != 10)
            {
                return;
            }
            Task.Run(CheckNextToRunningBridge);
        }

        /// <summary>
        /// Called for every request that is sent while Ready: the same check, at most once
        /// every 5 s, in the background. The request itself goes to 127.0.0.1, our Bridge.
        /// </summary>
        public static void OnRequestSent()
        {
            lock (Gate)
            {
                if (_shutdown || _state != BridgeState.Ready || DateTime.UtcNow - _lastPressCheckUtc < PressCheckInterval)
                {
                    return;
                }
                _lastPressCheckUtc = DateTime.UtcNow;
            }
            Task.Run(CheckNextToRunningBridge);
        }

        private static void CheckNextToRunningBridge()
        {
            if (Interlocked.Exchange(ref _legacyCheckBusy, 1) == 1)
            {
                return;
            }
            try
            {
                var ownPid = _ownBridgePid?.Invoke();
                // Cheap first pass: no 1.6-shaped listener and no agent plist, nothing to identify.
                if (LegacyBridge.LegacyShapedListenerPids(ownPid).Count == 0 && !System.IO.File.Exists(LegacyBridge.AgentPlistPath))
                {
                    return;
                }
                var finding = LegacyBridge.Find(_knownBridgePaths, coexisting: true, ownPid: ownPid);
                if (!finding.IsOurs)
                {
                    return;
                }
                lock (Gate)
                {
                    if (_shutdown || _state != BridgeState.Ready)
                    {
                        return;
                    }
                    _coexisting = true;
                    _exposed = finding.NetworkExposed;
                }
                PluginLog.Warning("A Kirocan 1.6 bridge is listening next to this one; requests are blocked until it is replaced");
                SetOldBridgeDetected();
            }
            catch (Exception ex)
            {
                PluginLog.Warning($"Old bridge check failed: {ex.Message}");
            }
            finally
            {
                Interlocked.Exchange(ref _legacyCheckBusy, 0);
            }
        }

        /// <summary>
        /// Called every 500 ms while requests are blocked. Every 4th call (2 s) checks,
        /// with lsof only and no HTTP, whether port 9848 is free and no Kirocan 1.6 launch
        /// agent is loaded; then the plugin starts its own Bridge.
        /// </summary>
        public static void Tick()
        {
            if (_shutdown || !IsBlockedIdle(State))
            {
                return;
            }
            if (Interlocked.Increment(ref _tickCount) % 4 != 0)
            {
                return;
            }
            if (Interlocked.Exchange(ref _tickBusy, 1) == 1)
            {
                return;
            }
            try
            {
                if (_coexisting)
                {
                    // Our Bridge holds 127.0.0.1:9848 itself; wait for the old one to go.
                    var ownPid = _ownBridgePid?.Invoke();
                    // Same rule as the finding, without its log line (this runs every 2 s).
                    if (LegacyBridge.LegacyShapedListenerPids(ownPid).Any(pid =>
                            LegacyBridge.Classify(pid, _knownBridgePaths, out _) != LegacyKind.Unknown))
                    {
                        return;
                    }
                    var agent = LegacyBridge.ReadAgent();
                    if (agent.IsLegacySource && (agent.IsLoaded || agent.Exists))
                    {
                        return;
                    }
                    lock (Gate)
                    {
                        if (_shutdown || !IsBlockedIdle(_state))
                        {
                            return;
                        }
                        _state = BridgeState.Starting;
                    }
                    PluginLog.Info("The old bridge next to ours is gone, probing the port again");
                    Reprobe();
                    return;
                }
                if (LegacyBridge.ListenerPids().Count > 0 || LegacyBridge.IsMatchedAgentLoaded())
                {
                    return;
                }
                lock (Gate)
                {
                    if (_shutdown || !IsBlockedIdle(_state))
                    {
                        return;
                    }
                    // Claim Starting under the lock so a key press cannot open the dialog now.
                    _state = BridgeState.Starting;
                }
                PluginLog.Info("Port 9848 is free, starting own bridge");
                // On failure the state leaves the blocked-idle set, so Tick does not retry in a loop.
                StartOrFail();
            }
            catch (Exception ex)
            {
                PluginLog.Warning($"Port check failed: {ex.Message}");
            }
            finally
            {
                Interlocked.Exchange(ref _tickBusy, 0);
            }
        }

        /// <summary>
        /// Called for every request that was not sent. From an old-bridge state this
        /// opens the consent dialog; while it is open further presses are ignored.
        /// </summary>
        public static void OnBlockedRequest(String what)
        {
            BridgeState state;
            var ask = false;
            var retry = false;
            lock (Gate)
            {
                state = _state;
                if (!_shutdown &&
                    (state == BridgeState.OldBridgeDetected ||
                     state == BridgeState.Declined ||
                     state == BridgeState.ReplaceFailed))
                {
                    _state = BridgeState.AwaitingConsent;
                    ask = true;
                }
                else if (!_shutdown &&
                    state == BridgeState.StartFailed &&
                    DateTime.UtcNow - _lastStartAttemptUtc >= RetryInterval)
                {
                    _state = BridgeState.Starting;
                    _lastStartAttemptUtc = DateTime.UtcNow;
                    retry = true;
                }
            }
            PluginLog.Info($"Request {what} not sent: bridge state is {state}");
            if (ask)
            {
                Transition(BridgeState.AwaitingConsent, null, null);
                Task.Run(ConsentAndReplace);
            }
            else if (retry)
            {
                Transition(BridgeState.Starting, PluginStatus.Warning, "Starting the Kirocan bridge…", TroubleshootingUrl);
                Task.Run(Reprobe);
            }
        }

        private static void ConsentAndReplace()
        {
            try
            {
                var finding = FindForConsent();
                if (!finding.IsOurs)
                {
                    ResolveNotOurs(finding);
                    return;
                }

                var consent = ConsentDialog.Ask(BuildConsentMessage(finding));
                if (_shutdown)
                {
                    return;
                }
                if (consent == ConsentAnswer.NotNow)
                {
                    SetDeclined();
                    return;
                }
                if (consent == ConsentAnswer.NoAnswer)
                {
                    // Not a decision (the dialog timed out unseen): ask again at the next press.
                    PluginLog.Info("Replace-old-bridge dialog got no answer; the next key press asks again");
                    SetOldBridgeDetected();
                    return;
                }

                Transition(BridgeState.Replacing, PluginStatus.Warning, "Replacing the old Kirocan bridge…");

                finding = FindForConsent();
                if (!finding.IsOurs)
                {
                    ResolveNotOurs(finding);
                    return;
                }

                var coexisting = _coexisting;
                if (!LegacyBridge.Replace(_knownBridgePaths, out var reason, coexisting, coexisting ? _ownBridgePid?.Invoke() : null))
                {
                    SetReplaceFailed(reason);
                    return;
                }
                if (_shutdown)
                {
                    return;
                }
                if (coexisting)
                {
                    // Our Bridge kept running on 127.0.0.1: the probe adopts it (401) instead
                    // of starting a second one, or starts ours if it has gone meanwhile.
                    Reprobe();
                    return;
                }
                // The old Bridge is gone; a start failure from here is a Bridge problem.
                StartOrFail();
            }
            catch (Exception ex)
            {
                PluginLog.Error($"Replacing the old bridge failed: {ex.Message}");
                if (!_shutdown)
                {
                    SetReplaceFailed(ex.Message);
                }
            }
        }

        private static LegacyFinding FindForConsent() => _coexisting
            ? LegacyBridge.Find(_knownBridgePaths, coexisting: true, ownPid: _ownBridgePid?.Invoke())
            : LegacyBridge.Find(_knownBridgePaths);

        private static void ResolveNotOurs(LegacyFinding finding)
        {
            if (_coexisting)
            {
                Reprobe();
                return;
            }
            if (finding.UnknownDescription != null)
            {
                SetPortBusy(finding.UnknownDescription);
            }
            else
            {
                StartOrFail();
            }
        }

        private static String BuildConsentMessage(LegacyFinding finding)
        {
            var processes = finding.Processes.Count == 0
                ? "the old bridge"
                : "the old bridge (" + String.Join("; ", finding.Processes.Select(p => $"PID {p.Pid}, {p.Where}")) + ")";
            var message =
                "An older Kirocan bridge (version 1.6 or earlier) is still running and blocks this version." + ExposureNote + "\n\n" +
                $"Replace it? Kirocan will stop {processes}";
            if (finding.Agent.Matches && finding.Agent.Exists)
            {
                message +=
                    $" and turn off its login item {LegacyBridge.AgentLabel} by moving " +
                    $"~/Library/LaunchAgents/{LegacyBridge.AgentLabel}.plist to ~/.kiro-mx/disabled-launch-agents/";
            }
            return message + ". Nothing else is changed.";
        }

        /// <summary>
        /// Called from Unload: ignore late dialog results and close an open dialog.
        /// </summary>
        public static void Shutdown()
        {
            _shutdown = true;
            ConsentDialog.Cancel();
        }
    }
}
