namespace Loupedeck.KiroMxConsolePlugin
{
    using System;
    using System.Net;
    using System.Net.Http;
    using System.Threading.Tasks;

    /// <summary>
    /// Communicates with the MX Kiro Bridge Service via HTTP.
    /// Bridge handles Kiro ACP connection and state management.
    /// Every call is a POST to 127.0.0.1 carrying the per-launch token;
    /// prompts and snippets are identified by catalog id, never by free text.
    /// </summary>
    public class BridgeClient
    {
        private static readonly HttpClient Http = new HttpClient();

        private String _currentState = "idle";

        public String CurrentState => this._currentState;

        public event Action<String> StateChanged;

        /// <summary>
        /// Sends an authenticated request and reports whether the Bridge accepted it.
        /// A 401 means the Bridge restarted with a fresh token, so the token is
        /// re-read from the token file and the request is retried once.
        /// </summary>
        private static async Task<Boolean> SendAsync(HttpMethod method, String path, String jsonBody, String what)
        {
            // Nothing is sent to a Bridge that failed the version/auth check.
            // A press while blocked starts the replace-old-bridge flow instead.
            if (!BridgeSupervisor.AllowsRequests)
            {
                BridgeSupervisor.OnBlockedRequest(what);
                return false;
            }
            // A key press also checks (throttled, in the background) for a 1.6 Bridge next to ours.
            BridgeSupervisor.OnRequestSent();
            using var request = BridgeAuth.NewRequest(method, path, jsonBody);
            using var response = await Http.SendAsync(request);

            if (response.StatusCode == HttpStatusCode.Unauthorized && BridgeAuth.AdoptTokenFromFile())
            {
                using var retry = BridgeAuth.NewRequest(method, path, jsonBody);
                using var retryResponse = await Http.SendAsync(retry);
                if (retryResponse.IsSuccessStatusCode)
                {
                    PluginLog.Info($"Bridge token refreshed, {what} accepted");
                    return true;
                }

                PluginLog.Warning($"Bridge rejected {what} after token refresh: {(Int32)retryResponse.StatusCode}");
                return false;
            }

            if (!response.IsSuccessStatusCode)
            {
                PluginLog.Warning($"Bridge rejected {what}: {(Int32)response.StatusCode}");
                return false;
            }

            return true;
        }

        /// <summary>
        /// Asks Bridge to send the prompt with this catalog id to Kiro.
        /// </summary>
        public async Task PostPromptAsync(String id)
        {
            try
            {
                if (!await SendAsync(HttpMethod.Post, "/prompt", $"{{\"id\":\"{id}\"}}", $"prompt {id}"))
                {
                    return;
                }

                this._currentState = "working";
                this.StateChanged?.Invoke(this._currentState);
                PluginLog.Info($"Sent prompt: {id}");
            }
            catch (Exception ex)
            {
                PluginLog.Warning($"Bridge not available: {ex.Message}");
            }
        }

        /// <summary>
        /// Asks Bridge to append the snippet with this catalog id to the chat input.
        /// </summary>
        public async Task PostSnippetAsync(String id)
        {
            try
            {
                if (await SendAsync(HttpMethod.Post, "/snippet", $"{{\"id\":\"{id}\"}}", $"snippet {id}"))
                {
                    PluginLog.Info($"Sent snippet: {id}");
                }
            }
            catch (Exception ex)
            {
                PluginLog.Warning($"Bridge not available: {ex.Message}");
            }
        }

        /// <summary>
        /// Triggers a Bridge route that takes no arguments.
        /// </summary>
        public async Task PostAsync(String path)
        {
            try
            {
                await SendAsync(HttpMethod.Post, path, null, path);
            }
            catch (Exception ex)
            {
                PluginLog.Warning($"Bridge not available: {ex.Message}");
            }
        }

        /// <summary>
        /// Sends a session navigation command.
        /// </summary>
        public async Task SendSessionNavigateAsync(Int32 ticks)
        {
            try
            {
                if (await SendAsync(HttpMethod.Post, $"/session/navigate?ticks={ticks}", null, "session navigate"))
                {
                    PluginLog.Info($"Session navigate: {ticks}");
                }
            }
            catch (Exception ex)
            {
                PluginLog.Warning($"Bridge not available: {ex.Message}");
            }
        }

        /// <summary>
        /// Sends a model switch command.
        /// </summary>
        public async Task SendModelSwitchAsync(Int32 ticks)
        {
            try
            {
                if (await SendAsync(HttpMethod.Post, $"/model/switch?ticks={ticks}", null, "model switch"))
                {
                    PluginLog.Info($"Model switch: {ticks}");
                }
            }
            catch (Exception ex)
            {
                PluginLog.Warning($"Bridge not available: {ex.Message}");
            }
        }

        /// <summary>
        /// Polls the bridge for current state.
        /// </summary>
        public async Task<String> GetHealthAsync()
        {
            if (!BridgeSupervisor.AllowsRequests)
            {
                return "offline";
            }
            try
            {
                using var request = BridgeAuth.NewRequest(HttpMethod.Get, "/health");
                using var response = await Http.SendAsync(request);
                if (!response.IsSuccessStatusCode)
                {
                    if (response.StatusCode == HttpStatusCode.Unauthorized)
                    {
                        BridgeAuth.AdoptTokenFromFile();
                    }

                    return "offline";
                }

                return await response.Content.ReadAsStringAsync();
            }
            catch
            {
                return "offline";
            }
        }
    }
}
