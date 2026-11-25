namespace Loupedeck.KiroMxConsolePlugin
{
    using System;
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
        /// Asks Bridge to send the prompt with this catalog id to Kiro.
        /// </summary>
        public async Task PostPromptAsync(String id)
        {
            try
            {
                using var request = BridgeAuth.NewRequest(HttpMethod.Post, "/prompt", $"{{\"id\":\"{id}\"}}");
                using var response = await Http.SendAsync(request);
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
                using var request = BridgeAuth.NewRequest(HttpMethod.Post, "/snippet", $"{{\"id\":\"{id}\"}}");
                using var response = await Http.SendAsync(request);
                PluginLog.Info($"Sent snippet: {id}");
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
                using var request = BridgeAuth.NewRequest(HttpMethod.Post, path);
                using var response = await Http.SendAsync(request);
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
                using var request = BridgeAuth.NewRequest(HttpMethod.Post, $"/session/navigate?ticks={ticks}");
                using var response = await Http.SendAsync(request);
                PluginLog.Info($"Session navigate: {ticks}");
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
                using var request = BridgeAuth.NewRequest(HttpMethod.Post, $"/model/switch?ticks={ticks}");
                using var response = await Http.SendAsync(request);
                PluginLog.Info($"Model switch: {ticks}");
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
            try
            {
                using var request = BridgeAuth.NewRequest(HttpMethod.Get, "/health");
                using var response = await Http.SendAsync(request);
                return await response.Content.ReadAsStringAsync();
            }
            catch
            {
                return "offline";
            }
        }
    }
}
