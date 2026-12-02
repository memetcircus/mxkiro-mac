namespace Loupedeck.KiroMxConsolePlugin
{
    using System;
    using System.Diagnostics;
    using System.IO;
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
            // Start embedded bridge binary
            this.StartBridge();

            // Poll bridge state every 500ms to sync animation quickly
            this._statePoller = new Timer(this.PollBridgeState, null, 2000, 500);
        }

        public override void Unload()
        {
            this._statePoller?.Dispose();
            GhostAnimationManager.Instance.Stop();
            this.StopBridge();
        }

        private void StartBridge()
        {
            try
            {
                // Find the bridge binary — try multiple known locations
                String bridgePath = null;

                // Option 1: Same directory as plugin DLL (development mode via .link file)
                var assemblyDir = Path.GetDirectoryName(this.GetType().Assembly.Location);
                if (!String.IsNullOrEmpty(assemblyDir))
                {
                    var candidate = Path.Combine(assemblyDir, "mxkiro-bridge");
                    if (File.Exists(candidate)) bridgePath = candidate;
                }

                // Option 2: Logi Plugins directory (installed via .lplug4)
                if (bridgePath == null)
                {
                    var pluginsBase = Path.Combine(
                        Environment.GetFolderPath(Environment.SpecialFolder.UserProfile),
                        "Library", "Application Support", "Logi", "LogiPluginService", "Plugins",
                        "KiroMxConsole", "bin", "mxkiro-bridge");
                    if (File.Exists(pluginsBase)) bridgePath = pluginsBase;
                }

                // Option 3: Development build output
                if (bridgePath == null)
                {
                    var devPath = Path.Combine(
                        Environment.GetFolderPath(Environment.SpecialFolder.UserProfile),
                        "Projects", "mxkiro", "KiroMxConsolePlugin", "bin", "mxkiro-bridge");
                    if (File.Exists(devPath)) bridgePath = devPath;
                }

                if (bridgePath == null)
                {
                    PluginLog.Warning("Bridge binary not found in any known location");
                    return;
                }

                // Check if bridge is already running (from a previous load or external start)
                try
                {
                    // Probe without the token: a hardened Bridge answers 401,
                    // which is how we recognise one of ours.
                    using var probe = BridgeAuth.NewProbeRequest("/health");
                    using var check = Http.SendAsync(probe).Result;
                    if (check.StatusCode == HttpStatusCode.Unauthorized)
                    {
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
                        return;
                    }
                    if (check.IsSuccessStatusCode)
                    {
                        // Anything that serves /health without a token is not a
                        // 1.7 Bridge — most likely a pre-hardening helper still
                        // bound to every network interface. Do not adopt it and
                        // do not spawn a second Bridge onto a taken port.
                        PluginLog.Error(
                            "Port 9848 is held by an unauthenticated Bridge (version 1.6 or older). " +
                            "Stop it first: launchctl unload ~/Library/LaunchAgents/com.mxkiro.bridge.plist; " +
                            "pkill -f mxkiro-bridge — then reload the plugin.");
                        return;
                    }
                }
                catch
                {
                    // Not running — proceed to start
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
            }
            catch (Exception ex)
            {
                PluginLog.Error($"Failed to start bridge: {ex.Message}");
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

        private async void PollBridgeState(Object state)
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
