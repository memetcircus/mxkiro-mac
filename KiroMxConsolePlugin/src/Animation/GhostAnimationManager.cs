namespace Loupedeck.KiroMxConsolePlugin
{
    using System;
    using System.Collections.Generic;
    using System.IO;
    using System.Threading;

    /// <summary>
    /// Manages ghost walk animation across 9 LCD buttons.
    /// Loads tile sprites from disk and cycles frames via timer.
    /// </summary>
    public class GhostAnimationManager
    {
        private const Int32 FrameCount = 30;
        private const Int32 TileCount = 9;

        // Animation speed — constant across all health levels
        private const Int32 AnimationSpeed = 100; // ~10 fps

        private static GhostAnimationManager _instance;
        private static readonly Object Lock = new Object();

        private Timer _timer;
        private Int32 _currentFrame;
        private Boolean _isRunning;

        // Sprite sets the plugin loads. The Christmas sets are optional; without them
        // the normal set for the same health level plays.
        private static readonly String[] NormalSets = { "ghost-walk", "ghost-walk-worried", "ghost-walk-fire" };
        private static readonly String[] ChristmasSets = { "ghost-walk-christmas", "ghost-walk-worried-christmas", "ghost-walk-fire-christmas" };

        // Cached sprite data per set name: [frame * TileCount + tile] = byte[]
        private readonly Dictionary<String, Byte[][]> _sets = new Dictionary<String, Byte[][]>();
        private Boolean _spritesLoaded;

        // Subscribers that need to redraw when frame changes
        private readonly List<Action> _subscribers = new List<Action>();

        public static GhostAnimationManager Instance
        {
            get
            {
                if (_instance == null)
                {
                    lock (Lock)
                    {
                        _instance ??= new GhostAnimationManager();
                    }
                }
                return _instance;
            }
        }

        public Int32 CurrentFrame => this._currentFrame;
        public Boolean IsRunning => this._isRunning;

        private GhostAnimationManager()
        {
            try
            {
                foreach (var set in NormalSets)
                {
                    this.TryLoadSet(set);
                }

                this._spritesLoaded = this._sets.ContainsKey("ghost-walk");
                if (!this._spritesLoaded)
                {
                    PluginLog.Warning("👻 Normal sprites not found — animation disabled");
                }

                var christmasMissing = new List<String>();
                foreach (var set in ChristmasSets)
                {
                    if (!this.TryLoadSet(set))
                    {
                        christmasMissing.Add(set);
                    }
                }

                if (christmasMissing.Count > 0)
                {
                    PluginLog.Info($"👻 Christmas sprites missing ({String.Join(", ", christmasMissing)}) — normal sprites play in the Christmas window");
                }
            }
            catch (Exception ex)
            {
                PluginLog.Warning($"👻 Animation init failed: {ex.Message}");
                this._spritesLoaded = false;
            }
        }

        /// <summary>
        /// Subscribe a button command to get notified on frame changes.
        /// </summary>
        public void Subscribe(Action onFrameChanged)
        {
            lock (this._subscribers)
            {
                this._subscribers.Add(onFrameChanged);
            }
        }

        /// <summary>
        /// Unsubscribe a button command.
        /// </summary>
        public void Unsubscribe(Action onFrameChanged)
        {
            lock (this._subscribers)
            {
                this._subscribers.Remove(onFrameChanged);
            }
        }

        /// <summary>
        /// Start the ghost walk animation.
        /// </summary>
        public void Start()
        {
            if (this._isRunning) return;
            if (!this._spritesLoaded) return;

            this._isRunning = true;
            this._currentFrame = 0;
            this._timer = new Timer(this.OnTick, null, 0, AnimationSpeed);
            PluginLog.Info("👻 Ghost animation started");
        }

        /// <summary>
        /// Stop the animation and reset to idle state.
        /// </summary>
        public void Stop()
        {
            if (!this._isRunning) return;

            this._isRunning = false;
            this._timer?.Dispose();
            this._timer = null;
            this._currentFrame = 0;

            // Notify twice with a small delay to ensure Logi SDK clears the cached image
            this.NotifySubscribers();

            var resetTimer = new Timer((_) =>
            {
                this.NotifySubscribers();
            }, null, 200, Timeout.Infinite);

            PluginLog.Info("👻 Ghost animation stopped");
        }

        /// <summary>
        /// Get the sprite data for a specific tile at the current frame.
        /// Selects sprite set based on current health level.
        /// Sprite set transitions only happen at frame 0 to avoid mid-animation jumps.
        /// </summary>
        private String _activeHealthLevel = "normal";
        private Boolean _activeChristmas;

        public Byte[] GetTileData(Int32 tileIndex)
        {
            if (!this._spritesLoaded || !this._isRunning) return null;
            if (tileIndex < 0 || tileIndex >= TileCount) return null;

            // Only switch sprite set at frame 0 (start of animation cycle)
            if (this._currentFrame == 0)
            {
                this._activeHealthLevel = KiroMxConsolePlugin.HealthLevel;
                this._activeChristmas = SeasonalTheme.IsChristmasNow();
            }

            var dataIndex = this._currentFrame * TileCount + tileIndex;

            // Select sprite set from the locked health level and season, falling back
            // to the normal-season set for that level, then to the normal ghost
            if (!this._sets.TryGetValue(SeasonalTheme.SpriteSetName(this._activeHealthLevel, this._activeChristmas), out var activeSet)
                && !this._sets.TryGetValue(SeasonalTheme.SpriteSetName(this._activeHealthLevel, false), out activeSet))
            {
                activeSet = this._sets["ghost-walk"];
            }

            if (dataIndex >= activeSet.Length) return null;
            return activeSet[dataIndex];
        }

        private void OnTick(Object state)
        {
            this._currentFrame = (this._currentFrame + 1) % FrameCount;
            this.NotifySubscribers();
        }

        private void NotifySubscribers()
        {
            List<Action> subs;
            lock (this._subscribers)
            {
                subs = new List<Action>(this._subscribers);
            }

            foreach (var sub in subs)
            {
                try { sub(); }
                catch { /* Ignore subscriber errors */ }
            }
        }

        private Boolean TryLoadSet(String set)
        {
            var path = this.FindSpritesPath(set);
            if (String.IsNullOrEmpty(path)) return false;

            var data = this.LoadSpriteSet(path);
            if (data == null) return false;

            this._sets[set] = data;
            return true;
        }

        private Byte[][] LoadSpriteSet(String spritesPath)
        {
            try
            {
                var data = new Byte[FrameCount * TileCount][];

                for (var frame = 0; frame < FrameCount; frame++)
                {
                    for (var tile = 0; tile < TileCount; tile++)
                    {
                        var fileName = $"frame-{frame:D2}-tile-{tile}.png";
                        var filePath = Path.Combine(spritesPath, fileName);

                        if (File.Exists(filePath))
                        {
                            data[frame * TileCount + tile] = File.ReadAllBytes(filePath);
                        }
                    }
                }

                PluginLog.Info($"👻 Loaded {FrameCount * TileCount} tiles from {spritesPath}");
                return data;
            }
            catch (Exception ex)
            {
                PluginLog.Warning($"👻 Failed to load sprites from {spritesPath}: {ex.Message}");
                return null;
            }
        }

        private String FindSpritesPath(String subdir)
        {
            var candidates = new List<String>();
            foreach (var root in PackageRoots())
            {
                candidates.Add(Path.Combine(root, "sprites", "tiles", subdir));
            }
            var home = Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);
            if (!String.IsNullOrEmpty(home))
            {
                candidates.Add(Path.Combine(home, ".kiro-mx", "sprites", subdir));
            }
            foreach (var path in candidates)
            {
                try
                {
                    if (Directory.Exists(path))
                    {
                        PluginLog.Info($"👻 Found sprites at: {path}");
                        return path;
                    }
                }
                catch
                {
                    // Skip invalid paths
                }
            }

            PluginLog.Warning($"👻 Sprites '{subdir}' not found. Tried: {String.Join("; ", candidates)}");
            return null;
        }

        /// <summary>
        /// Folders that can hold the plugin's packaged assets (sprites/...), in search order:
        /// next to the assembly, the installed package folder, and the build output a
        /// development .link file points at.
        /// </summary>
        internal static List<String> PackageRoots()
        {
            var roots = new List<String>();
            try
            {
                var assemblyLocation = typeof(GhostAnimationManager).Assembly.Location;
                if (!String.IsNullOrEmpty(assemblyLocation))
                {
                    var assemblyDir = Path.GetDirectoryName(assemblyLocation);
                    if (!String.IsNullOrEmpty(assemblyDir))
                    {
                        roots.Add(Path.Combine(assemblyDir, ".."));
                        roots.Add(assemblyDir);
                    }
                }
            }
            catch
            {
                // Assembly location not available
            }

            // Assembly.Location can be null inside Logi Plugin Service, so also name the
            // installed package folder explicitly (same guard as KnownBridgePaths), and
            // the build output a development .link file points at. There is deliberately
            // no fallback into a source checkout: assets come from the package or the
            // build output, the same way on every Mac.
            var home = Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);
            if (!String.IsNullOrEmpty(home))
            {
                var pluginsDir = Path.Combine(home, "Library", "Application Support", "Logi", "LogiPluginService", "Plugins");
                roots.Add(Path.Combine(pluginsDir, "KiroMxConsole"));
                var linkTarget = ReadPluginLinkTarget(Path.Combine(pluginsDir, "KiroMxConsolePlugin.link"));
                if (!String.IsNullOrEmpty(linkTarget))
                {
                    roots.Add(linkTarget);
                }
            }
            return roots;
        }

        /// <summary>
        /// Build output directory named by a development .link file (written by the
        /// csproj PostBuild target), or null when there is no link.
        /// </summary>
        private static String ReadPluginLinkTarget(String linkFile)
        {
            try
            {
                if (!File.Exists(linkFile)) return null;
                var target = File.ReadAllText(linkFile).Trim().TrimEnd('\\', '/');
                return String.IsNullOrEmpty(target) ? null : target;
            }
            catch
            {
                return null;
            }
        }
    }
}
