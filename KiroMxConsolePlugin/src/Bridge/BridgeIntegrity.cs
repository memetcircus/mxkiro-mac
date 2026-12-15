namespace Loupedeck.KiroMxConsolePlugin
{
    using System;
    using System.IO;
    using System.Linq;
    using System.Reflection;
    using System.Security.Cryptography;

    /// <summary>
    /// Checks, right before the plugin starts it, that the bridge program is the exact
    /// file this plugin was built with. The build embeds the bridge's SHA-256 as
    /// assembly metadata "BridgeSha256" (see EmbedBridgeSha256 in the csproj).
    /// </summary>
    internal static class BridgeIntegrity
    {
        private static readonly String Expected =
            typeof(BridgeIntegrity).Assembly
                .GetCustomAttributes<AssemblyMetadataAttribute>()
                .FirstOrDefault(a => a.Key == "BridgeSha256")?.Value?.Trim().ToLowerInvariant() ?? "";

        /// <summary>
        /// Returns null when the file matches, otherwise a short reason for the StartFailed state.
        /// </summary>
        internal static String Check(String path)
        {
            if (Expected.Length == 0)
            {
#if DEBUG
                PluginLog.Warning("This Debug build has no bridge fingerprint; starting the bridge without the SHA-256 check");
                return null;
#else
                return "this plugin build has no bridge fingerprint";
#endif
            }

            String actual;
            try
            {
                using var stream = File.OpenRead(path);
                actual = Convert.ToHexString(SHA256.HashData(stream)).ToLowerInvariant();
            }
            catch (Exception ex)
            {
                PluginLog.Warning($"Could not read the bridge program for the SHA-256 check: {ex.Message}");
                return "the bridge program could not be read";
            }

            if (actual != Expected)
            {
                PluginLog.Warning($"Bridge SHA-256 mismatch at {path}: expected {Expected}, found {actual}");
                return "the bridge program does not match this plugin build";
            }

            return null;
        }
    }
}
