namespace Loupedeck.KiroMxConsolePlugin
{
    using System;

    /// <summary>
    /// Seasonal look of the ghost animation, decided by the local date.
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
    }
}
