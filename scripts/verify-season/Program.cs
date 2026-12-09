using System;
using Loupedeck.KiroMxConsolePlugin;

// Fixed local dates around the Christmas window (1 Dec – 6 Jan inclusive).
var cases = new (DateTime Date, Boolean Christmas)[]
{
    (new DateTime(2026, 11, 30, 23, 59, 59, DateTimeKind.Local), false),
    (new DateTime(2026, 12, 1, 0, 0, 0, DateTimeKind.Local), true),
    (new DateTime(2026, 12, 31, 12, 0, 0, DateTimeKind.Local), true),
    (new DateTime(2027, 1, 1, 0, 0, 0, DateTimeKind.Local), true),
    (new DateTime(2027, 1, 6, 23, 59, 59, DateTimeKind.Local), true),
    (new DateTime(2027, 1, 7, 0, 0, 0, DateTimeKind.Local), false),
};

var levels = new[] { "normal", "thinking", "worried", "critical" };
var failures = 0;

foreach (var (date, expected) in cases)
{
    SeasonalTheme.Clock = () => date;
    var christmas = SeasonalTheme.IsChristmasNow();
    var ok = christmas == expected;
    if (!ok) failures++;

    var sets = new String[levels.Length];
    for (var i = 0; i < levels.Length; i++)
    {
        var set = SeasonalTheme.SpriteSetName(levels[i], christmas);
        var baseSet = levels[i] switch
        {
            "critical" => "ghost-walk-fire",
            "worried" => "ghost-walk-worried",
            _ => "ghost-walk",
        };
        var expectedSet = expected ? baseSet + "-christmas" : baseSet;
        if (set != expectedSet) { failures++; ok = false; }
        sets[i] = $"{levels[i]}={set}";
    }

    Console.WriteLine($"{(ok ? "PASS" : "FAIL")}  {date:yyyy-MM-dd HH:mm:ss} → christmas={christmas}  {String.Join("  ", sets)}");
}

Console.WriteLine(failures == 0 ? "All season checks passed." : $"{failures} season check(s) failed.");
return failures == 0 ? 0 : 1;
