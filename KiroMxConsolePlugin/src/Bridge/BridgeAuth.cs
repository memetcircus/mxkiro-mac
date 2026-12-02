namespace Loupedeck.KiroMxConsolePlugin
{
    using System;
    using System.IO;
    using System.Net.Http;
    using System.Security.Cryptography;
    using System.Text;
    /// <summary>
    /// Owns the per-launch shared secret for the Bridge control port.
    /// The plugin generates the token, hands it to the Bridge through the
    /// process environment (KIROCAN_TOKEN) and signs every request with it.
    /// </summary>
    public static class BridgeAuth
    {
        private const String BridgeBaseUrl = "http://127.0.0.1:9848";
        private const String TokenHeader = "X-Kirocan-Token";
        private static String _token;
        /// <summary>
        /// Where a running Bridge publishes its token.
        /// </summary>
        public static String TokenFilePath => Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.UserProfile),
            ".kiro-mx", "bridge-token");
        static BridgeAuth()
        {
            _token = Convert.ToHexString(RandomNumberGenerator.GetBytes(32)).ToLowerInvariant();
        }
        /// <summary>
        /// The token this plugin uses for every Bridge request.
        /// </summary>
        public static String Token => _token;
        /// <summary>
        /// Takes over the token of a Bridge that is already running.
        /// The Bridge publishes it at ~/.kiro-mx/bridge-token (mode 0600).
        /// </summary>
        public static Boolean AdoptTokenFromFile()
        {
            try
            {
                var path = TokenFilePath;
                if (!File.Exists(path))
                {
                    return false;
                }
                var value = File.ReadAllText(path).Trim();
                if (String.IsNullOrEmpty(value))
                {
                    return false;
                }
                _token = value;
                return true;
            }
            catch (Exception ex)
            {
                PluginLog.Warning($"Could not adopt bridge token: {ex.Message}");
                return false;
            }
        }
        /// <summary>
        /// Builds a request without the token header. Used only to probe who
        /// holds the control port: a hardened Bridge answers 401, anything that
        /// answers 200 is not one of ours.
        /// </summary>
        public static HttpRequestMessage NewProbeRequest(String path)
        {
            return new HttpRequestMessage(HttpMethod.Get, BridgeBaseUrl + path);
        }
        /// <summary>
        /// Builds an authenticated request against the loopback control port.
        /// </summary>
        public static HttpRequestMessage NewRequest(HttpMethod method, String path, String jsonBody = null)
        {
            var request = new HttpRequestMessage(method, BridgeBaseUrl + path);
            request.Headers.Add(TokenHeader, Token);
            if (jsonBody != null)
            {
                request.Content = new StringContent(jsonBody, Encoding.UTF8, "application/json");
            }
            return request;
        }
    }
}
