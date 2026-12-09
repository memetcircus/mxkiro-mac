namespace Loupedeck.KiroMxConsolePlugin
{
    using System;
    using System.Collections.Generic;
    using System.Diagnostics;
    using System.IO;
    using System.Linq;
    using System.Net;
    using System.Net.Http;
    using System.Text.Json;
    using System.Threading;

    public class KiroMxConsolePlugin : Plugin
    {
        private static readonly HttpClient Http = new HttpClient();
        private Timer _statePoller;
        private Process _bridgeProcess;

        public override Boolean UsesApplicationApiOnly => true;
        public override Boolean HasNoApplication => true;

        /// <summary>
        /// Current session health level (normal, thinking, worried, critical).
        /// Accessible by commands to adjust their display.
        /// </summary>
        public static String HealthLevel { get; private set; } = "normal";
        public static Int32 MessageCount { get; private set; } = 0;

        public KiroMxConsolePlugin()
        {
            PluginLog.Init(this.Log);
            PluginResources.Init(this.Assembly);
        }

        public override void Load()
        {
            BridgeSupervisor.Initialize(
                (status, message, url, title) =>
                {
                    if (message == null)
                    {
                        this.OnPluginStatusChanged(status, null);
                    }
                    else
                    {
                        this.OnPluginStatusChanged(status, message, url, title);
                    }
                },
                this.SpawnOwnBridge,
                KnownBridgePaths(this.GetType().Assembly.Location));
            // Start embedded bridge binary, unless an old Bridge holds the port
            this.StartBridge();
            // Poll bridge state every 500ms to sync animation quickly
            this._statePoller = new Timer(this.OnPollTimer, null, 2000, 500);
        }
        public override void Unload()
        {
            this._statePoller?.Dispose();
            BridgeSupervisor.Shutdown();
            GhostAnimationManager.Instance.Stop();
            this.StopBridge();
        }
        /// <summary>
        /// Every place the plugin's own Bridge binary can live, existing or not:
        /// next to the plugin DLL (development via .link file), the Logi Plugins
        /// directory (installed via .lplug4) and the development build output.
        /// </summary>
        private static IReadOnlyList<String> KnownBridgePaths(String assemblyLocation)
        {
            var home = Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);
            var paths = new List<String>();
            var assemblyDir = String.IsNullOrEmpty(assemblyLocation) ? null : Path.GetDirectoryName(assemblyLocation);
            if (!String.IsNullOrEmpty(assemblyDir))
            {
                paths.Add(Path.Combine(assemblyDir, "mxkiro-bridge"));
            }
            paths.Add(Path.Combine(
                home, "Library", "Application Support", "Logi", "LogiPluginService", "Plugins",
                "KiroMxConsole", "bin", "mxkiro-bridge"));
            paths.Add(Path.Combine(home, "Projects", "mxkiro", "KiroMxConsolePlugin", "bin", "mxkiro-bridge"));
            return paths;
        }
        private String ResolveBridgePath() =>
            KnownBridgePaths(this.GetType().Assembly.Location).FirstOrDefault(File.Exists);
        private void StartBridge()
        {
            if (this.ResolveBridgePath() == null)
            {
                PluginLog.Warning("Bridge binary not found in any known location");
                BridgeSupervisor.OnBinaryMissing();
                return;
            }
            // Check who holds the port. Probe without the token: a hardened Bridge
            // answers 401; a 1.6 or older Bridge answers 200. In that case nothing
            // else is ever sent to it.
            HttpStatusCode? status = null;
            String body = null;
            try
            {
                using var probe = BridgeAuth.NewProbeRequest("/health");
                using var check = Http.SendAsync(probe).Result;
                status = check.StatusCode;
                body = check.Content.ReadAsStringAsync().Result;
            }
            catch
            {
                // Not running — proceed to start
            }
            BridgeSupervisor.OnProbeResult(status, body);
        }
        /// <summary>
        /// Starts the plugin's own Bridge with the per-launch token.
        /// </summary>
        private Boolean SpawnOwnBridge()
        {
            try
            {
                var bridgePath = this.ResolveBridgePath();
                if (bridgePath == null)
                {
                    PluginLog.Warning("Bridge binary not found in any known location");
                    return false;
                }
                var startInfo = new ProcessStartInfo
                {
                    FileName = bridgePath,
                    UseShellExecute = false,
                    CreateNoWindow = true,
                    RedirectStandardOutput = true,
                    RedirectStandardError = true,
                };
                // Ensure ffmpeg and other tools are discoverable
                startInfo.Environment["PATH"] = "/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:" +
                    (Environment.GetEnvironmentVariable("PATH") ?? "");
                // Per-launch shared secret for the control port
                startInfo.Environment["KIROCAN_TOKEN"] = BridgeAuth.Token;
                this._bridgeProcess = Process.Start(startInfo);
                PluginLog.Info($"Bridge started (PID: {this._bridgeProcess?.Id})");
                return this._bridgeProcess != null;
            }
            catch (Exception ex)
            {
                PluginLog.Error($"Failed to start bridge: {ex.Message}");
                return false;
            }
        }
        private void StopBridge()
        {
            try
            {
                if (this._bridgeProcess != null && !this._bridgeProcess.HasExited)
                {
                    this._bridgeProcess.Kill();
                    this._bridgeProcess.Dispose();
                    PluginLog.Info("Bridge stopped");
                }
            }
            catch (Exception ex)
            {
                PluginLog.Warning($"Failed to stop bridge: {ex.Message}");
            }

            this._bridgeProcess = null;
        }

        private void OnPollTimer(Object state)
        {
            // Redraw every key face when the date enters or leaves the Christmas window
            SeasonalTheme.CheckForChange();

            // Only a Bridge that passed the version/auth check is ever polled.
            if (BridgeSupervisor.AllowsRequests)
            {
                this.PollBridgeState();
            }
            else
            {
                BridgeSupervisor.Tick();
            }
        }
        private async void PollBridgeState()
        {
            try
            {
                using var request = BridgeAuth.NewRequest(HttpMethod.Get, "/health");
                using var healthResponse = await Http.SendAsync(request);

                if (!healthResponse.IsSuccessStatusCode)
                {
                    // A 401 means the Bridge restarted with a fresh token: take the
                    // new one over so the next poll authenticates again.
                    if (healthResponse.StatusCode == HttpStatusCode.Unauthorized)
                    {
                        BridgeAuth.AdoptTokenFromFile();
                    }

                    // Any non-200 health answer means we do not know the state —
                    // treat it as offline instead of leaving the animation stuck.
                    if (GhostAnimationManager.Instance.IsRunning)
                    {
                        GhostAnimationManager.Instance.Stop();
                    }

                    return;
                }

                var response = await healthResponse.Content.ReadAsStringAsync();

                // Parse health data
                try
                {
                    using var doc = JsonDocument.Parse(response);
                    var root = doc.RootElement;

                    if (root.TryGetProperty("healthLevel", out var hl))
                    {
                        HealthLevel = hl.GetString() ?? "normal";
                    }
                    if (root.TryGetProperty("messageCount", out var mc))
                    {
                        MessageCount = mc.GetInt32();
                    }

                    if (root.TryGetProperty("state", out var st))
                    {
                        var stateStr = st.GetString() ?? "idle";

                        if (stateStr == "working")
                        {
                            if (!GhostAnimationManager.Instance.IsRunning)
                            {
                                GhostAnimationManager.Instance.Start();
                            }
                        }
                        else
                        {
                            if (GhostAnimationManager.Instance.IsRunning)
                            {
                                GhostAnimationManager.Instance.Stop();
                            }
                        }
                    }
                }
                catch
                {
                    // JSON parse failed — try simple string check
                    if (response.Contains("working"))
                    {
                        if (!GhostAnimationManager.Instance.IsRunning)
                            GhostAnimationManager.Instance.Start();
                    }
                    else
                    {
                        if (GhostAnimationManager.Instance.IsRunning)
                            GhostAnimationManager.Instance.Stop();
                    }
                }
            }
            catch
            {
                // Bridge offline — ignore
            }
        }
    }
}
