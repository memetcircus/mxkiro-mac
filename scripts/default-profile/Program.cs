using System;
using System.Collections.Generic;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Reflection;
using System.Reflection.Metadata;
using System.Reflection.PortableExecutable;
using System.Text;
using System.Text.Encodings.Web;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;

// make  <export.lp5> <out.lp5>
//   Turns an Options+ "Export profile" archive of the hand-added Kiro application
//   (dev.kiro.desktop) into the plugin's own application profile (@_kiromxconsole).
//   Logi Plugin Service extracts a bundled profile under the application named in it,
//   so the export as-is would land in the user's manual Kiro folder.
// check <package.lplug4> <KiroMxConsolePlugin.dll> <Actions source dir>
//   Fails unless the package carries a valid profiles/DefaultProfile70mac.lp5.

const String ProfileEntry = "profiles/DefaultProfile70mac.lp5";
const String PluginName = "KiroMxConsole";
const String PluginApplication = "@_kiromxconsole";
const String PluginDisplayName = "Kirocan for Mac";
const String CustomBundleId = "dev.kiro.desktop";
const String ActionPrefix = "$" + PluginName + "___";

var jsonOut = new JsonSerializerOptions
{
    WriteIndented = true,
    IndentSize = 4,
    Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping,
};

if (args.Length == 3 && args[0] == "make")
{
    return Make(args[1], args[2]);
}
if (args.Length == 4 && args[0] == "check")
{
    return Check(args[1], args[2], args[3]);
}
Console.Error.WriteLine("usage: make <export.lp5> <out.lp5> | check <package.lplug4> <plugin.dll> <actions-dir>");
return 2;

Int32 Make(String exportPath, String outPath)
{
    var entries = new List<(String Name, DateTimeOffset Time, Byte[] Data)>();
    using (var export = ZipFile.OpenRead(exportPath))
    {
        foreach (var e in export.Entries)
        {
            entries.Add((e.FullName, e.LastWriteTime, ReadAll(e)));
        }
    }

    var edited = new HashSet<String>();
    for (var i = 0; i < entries.Count; i++)
    {
        var (name, time, data) = entries[i];
        JsonNode node;
        if (name == "ApplicationInfo.json")
        {
            node = JsonNode.Parse(data);
            node["name"] = PluginApplication;
            node["displayName"] = PluginDisplayName;
            node["nativePluginName"] = PluginName;
            node["hasNativePlugin"] = true;
            node["processOrBundleName"] = null;
            node["defaultProfileName"] = null;
        }
        else if (name == "ProfileInfo.json")
        {
            node = JsonNode.Parse(data);
            node["applicationName"] = PluginApplication;
            node["nativePluginName"] = PluginName;
            node["hasNativePlugin"] = true;
            var additional = node["additionalNativePluginNames"].AsArray();
            foreach (var item in additional.Where(n => (String)n == PluginName).ToList())
            {
                additional.Remove(item);
            }
        }
        else
        {
            continue;
        }
        entries[i] = (name, time, new UTF8Encoding(false).GetBytes(node.ToJsonString(jsonOut)));
        edited.Add(name);
    }
    if (!edited.Contains("ApplicationInfo.json") || !edited.Contains("ProfileInfo.json"))
    {
        Console.Error.WriteLine("❌ export lacks ApplicationInfo.json or ProfileInfo.json");
        return 1;
    }

    Directory.CreateDirectory(Path.GetDirectoryName(Path.GetFullPath(outPath)));
    File.Delete(outPath);
    using (var output = ZipFile.Open(outPath, ZipArchiveMode.Create))
    {
        foreach (var (name, time, data) in entries)
        {
            var entry = output.CreateEntry(name, CompressionLevel.Optimal);
            entry.LastWriteTime = time;
            using var stream = entry.Open();
            stream.Write(data);
        }
    }
    Console.WriteLine($"✅ wrote {outPath} ({entries.Count} entries, application {PluginApplication})");
    return 0;
}

Int32 Check(String packagePath, String dllPath, String actionsDir)
{
    var failures = new List<String>();
    void Fail(String message) => failures.Add(message);

    var files = new Dictionary<String, Byte[]>();
    try
    {
        using var package = ZipFile.OpenRead(packagePath);
        var profile = package.Entries.FirstOrDefault(e => e.FullName.Replace('\\', '/') == ProfileEntry);
        if (profile == null)
        {
            Console.WriteLine($"❌ {ProfileEntry} is missing from the package");
            return 1;
        }
        using var archive = new ZipArchive(new MemoryStream(ReadAll(profile)), ZipArchiveMode.Read);
        foreach (var e in archive.Entries)
        {
            files[e.FullName.Replace('\\', '/')] = ReadAll(e);
        }
    }
    catch (Exception ex) when (ex is InvalidDataException || ex is IOException)
    {
        Console.WriteLine($"❌ {ProfileEntry} does not open as a zip archive: {ex.Message}");
        return 1;
    }

    // Per-key icon overrides freeze the key image: no walking ghost, no seasonal faces.
    foreach (var name in files.Keys.Where(n =>
        n.Contains("ActionIcons", StringComparison.OrdinalIgnoreCase) ||
        n.EndsWith(".ict", StringComparison.OrdinalIgnoreCase)))
    {
        Fail($"icon override in the profile: {name}");
    }
    foreach (var (name, data) in files)
    {
        if (Encoding.UTF8.GetString(data).Contains(CustomBundleId, StringComparison.OrdinalIgnoreCase))
        {
            Fail($"{name} still names the manual Kiro application ({CustomBundleId})");
        }
    }

    var json = new Dictionary<String, JsonNode>();
    foreach (var name in files.Keys.Where(n => n.EndsWith(".json", StringComparison.OrdinalIgnoreCase)))
    {
        try
        {
            json[name] = JsonNode.Parse(files[name]);
        }
        catch (JsonException ex)
        {
            Fail($"{name} does not parse: {ex.Message}");
        }
    }
    json.TryGetValue("ApplicationInfo.json", out var app);
    json.TryGetValue("ProfileInfo.json", out var info);
    if (app == null || info == null)
    {
        Fail("ApplicationInfo.json or ProfileInfo.json is missing or unreadable");
    }
    else
    {
        ExpectValue(app, "name", PluginApplication, "ApplicationInfo.json", Fail);
        ExpectValue(app, "nativePluginName", PluginName, "ApplicationInfo.json", Fail);
        ExpectValue(info, "applicationName", PluginApplication, "ProfileInfo.json", Fail);
        ExpectValue(info, "nativePluginName", PluginName, "ProfileInfo.json", Fail);
    }

    // Every referenced action must be a public, non-abstract class in the built plugin.
    var types = new HashSet<String>();
    try
    {
        using var pe = new PEReader(File.OpenRead(dllPath));
        var md = pe.GetMetadataReader();
        foreach (var handle in md.TypeDefinitions)
        {
            var t = md.GetTypeDefinition(handle);
            var visibility = t.Attributes & TypeAttributes.VisibilityMask;
            if (visibility == TypeAttributes.Public && (t.Attributes & TypeAttributes.Abstract) == 0)
            {
                types.Add(md.GetString(t.Namespace) + "." + md.GetString(t.Name));
            }
        }
    }
    catch (Exception ex)
    {
        Console.WriteLine($"❌ cannot read types from {dllPath}: {ex.Message}");
        return 1;
    }
    var referenced = new SortedSet<String>();
    foreach (var name in new[] { "ProfileInfo.json", "metadata/ProfilePreview.json" })
    {
        if (!files.TryGetValue(name, out var data))
        {
            continue;
        }
        foreach (Match m in Regex.Matches(Encoding.UTF8.GetString(data), Regex.Escape(ActionPrefix) + @"([A-Za-z0-9_.]+)"))
        {
            referenced.Add(m.Groups[1].Value);
        }
    }
    foreach (var type in referenced.Where(t => !types.Contains(t)))
    {
        Fail($"action {type} is not a public class in {Path.GetFileName(dllPath)}");
    }
    if (referenced.Count == 0)
    {
        Fail("the profile references no Kirocan action");
    }

    // Animated keys draw tile N of the ghost; they must sit on key N.
    var tiles = new Dictionary<String, Int32>();
    foreach (var file in Directory.EnumerateFiles(actionsDir, "*.cs", SearchOption.AllDirectories))
    {
        var source = File.ReadAllText(file);
        var cls = Regex.Match(source, @"public\s+class\s+(\w+)");
        var tile = Regex.Match(source, @"tileIndex:\s*(\d+)");
        if (cls.Success && tile.Success)
        {
            tiles[cls.Groups[1].Value] = Int32.Parse(tile.Groups[1].Value);
        }
    }
    var pages = new List<String>();
    if (info != null)
    {
        foreach (var mode in info["layout"]?["layoutModes"]?.AsArray() ?? new JsonArray())
        {
            foreach (var workspace in mode?["workspaces"]?.AsArray() ?? new JsonArray())
            {
                foreach (var page in workspace?["pressPages"]?.AsArray() ?? new JsonArray())
                {
                    var keys = new SortedDictionary<Int32, String>();
                    foreach (var control in page?["controls"]?.AsArray() ?? new JsonArray())
                    {
                        var id = (Int32)control["controlId"];
                        var action = (String)control["pressAction"] ?? "";
                        var cls = action.StartsWith(ActionPrefix) ? action.Substring(action.LastIndexOf('.') + 1) : action;
                        keys[id] = cls;
                        if (tiles.TryGetValue(cls, out var tile) && tile != id)
                        {
                            Fail($"{(String)page["displayName"]}: {cls} draws ghost tile {tile} but sits on key {id}");
                        }
                    }
                    pages.Add($"{(String)page["displayName"]}: {String.Join(", ", keys.Select(k => $"{k.Key}={k.Value}"))}");
                }
            }
        }
    }
    if (pages.Count == 0)
    {
        Fail("ProfileInfo.json has no press pages");
    }

    if (failures.Count > 0)
    {
        foreach (var f in failures)
        {
            Console.WriteLine($"❌ {f}");
        }
        return 1;
    }
    foreach (var p in pages)
    {
        Console.WriteLine($"   {p}");
    }
    Console.WriteLine($"   ✅ {ProfileEntry} present and parses ({files.Count} entries)");
    Console.WriteLine("   ✅ No ActionIcons / .ict overrides");
    Console.WriteLine($"   ✅ Application {PluginApplication}, plugin {PluginName}, no {CustomBundleId}");
    Console.WriteLine($"   ✅ All {referenced.Count} referenced actions exist in {Path.GetFileName(dllPath)}");
    Console.WriteLine("   ✅ Animated keys sit on their ghost tile");
    return 0;
}

static void ExpectValue(JsonNode node, String key, String expected, String file, Action<String> fail)
{
    var value = node[key]?.GetValueKind() == JsonValueKind.String ? (String)node[key] : null;
    if (value != expected)
    {
        fail($"{file} {key} is {value ?? "null"}, expected {expected}");
    }
}

static Byte[] ReadAll(ZipArchiveEntry entry)
{
    using var stream = entry.Open();
    using var buffer = new MemoryStream();
    stream.CopyTo(buffer);
    return buffer.ToArray();
}
