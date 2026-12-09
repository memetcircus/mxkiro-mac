namespace Loupedeck.KiroMxConsolePlugin
{
    using System;

    /// <summary>
    /// Seasonal look of the ghost animation and the idle key faces, decided by the local date.
    /// Christmas runs from 1 December through 6 January inclusive.
    /// Uses System types only so scripts/verify-season can compile it without PluginApi.
    /// </summary>
    public static class SeasonalTheme
    {
        /// <summary>
        /// Local clock. Replaceable so the window edges can be checked without changing the system time.
        /// </summary>
        public static Func<DateTime> Clock { get; set; } = () => DateTime.Now;

        public static Boolean IsChristmas(DateTime localDate) =>
            localDate.Month == 12 || (localDate.Month == 1 && localDate.Day <= 6);

        public static Boolean IsChristmasNow() => IsChristmas(Clock());

        /// <summary>
        /// Sprite set for a health level: critical → fire, worried → worried, anything else → normal.
        /// </summary>
        public static String SpriteSetName(String healthLevel, Boolean christmas)
        {
            var baseName = healthLevel switch
            {
                "critical" => "ghost-walk-fire",
                "worried" => "ghost-walk-worried",
                _ => "ghost-walk",
            };
            return christmas ? baseName + "-christmas" : baseName;
        }

        /// <summary>
        /// Christmas key-face background for a key on README layout page 1, 2 or 3
        /// (sprites/keys/christmas/page-N.png), or null outside the window, which
        /// leaves the key to Logi's own label.
        /// </summary>
        public static String KeyFaceFile(Int32 layoutPage, Boolean christmas) =>
            christmas && layoutPage >= 1 && layoutPage <= 3 ? $"page-{layoutPage}.png" : null;

        /// <summary>
        /// Raised once when the local date enters or leaves the Christmas window,
        /// so every key redraws its idle face.
        /// </summary>
        public static event Action Changed;

        private static readonly Object ChangeLock = new Object();
        private static Boolean? _lastChristmas;

        /// <summary>
        /// Compares the window state with the previous call and raises Changed on a flip.
        /// The first call only records the state. Called from the plugin's 500 ms poll timer.
        /// </summary>
        public static void CheckForChange()
        {
            var now = IsChristmasNow();
            lock (ChangeLock)
            {
                var flipped = _lastChristmas.HasValue && _lastChristmas.Value != now;
                _lastChristmas = now;
                if (!flipped)
                {
                    return;
                }
            }
            Changed?.Invoke();
        }
    }
}
