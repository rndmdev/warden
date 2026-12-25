using System.Text.RegularExpressions;
using Warden.Core.Config;
using Warden.Core.Server;

namespace Warden.Core.Dev;

/// <summary>
/// Checks a project mod's config.cpp before a build: the mistakes that otherwise only show up as a server that
/// won't start or scripts that silently don't load (no CfgPatches, script module paths that don't exist, a PBO name
/// another mod already uses...).
/// </summary>
public static partial class ModCheck
{
    public sealed record Issue(string Key, bool Error, string? Detail = null);

    [GeneratedRegex(@"//[^\r\n]*|/\*.*?\*/", RegexOptions.Singleline)] private static partial Regex CommentRx();
    [GeneratedRegex(@"\bclass\s+CfgPatches\s*\{", RegexOptions.IgnoreCase)] private static partial Regex PatchesRx();
    [GeneratedRegex(@"\bclass\s+CfgMods\s*\{", RegexOptions.IgnoreCase)] private static partial Regex ModsRx();
    [GeneratedRegex(@"\bclass\s+(\w+)")] private static partial Regex ClassRx();
    [GeneratedRegex(@"\brequiredAddons\s*\[\s*\]\s*(?:\+)?=\s*\{([^}]*)\}", RegexOptions.IgnoreCase)] private static partial Regex RequiredRx();
    [GeneratedRegex(@"\bfiles\s*\[\s*\]\s*=\s*\{([^}]*)\}", RegexOptions.IgnoreCase)] private static partial Regex FilesRx();
    [GeneratedRegex(@"""([^""]*)""")] private static partial Regex StrRx();

    /// <summary>The text between the braces of the block that starts at the given match (balanced).</summary>
    private static string Block(string text, int openBrace)
    {
        var depth = 0;
        for (var i = openBrace; i < text.Length; i++)
        {
            if (text[i] == '{') depth++;
            else if (text[i] == '}' && --depth == 0) return text[(openBrace + 1)..i];
        }
        return text[(openBrace + 1)..];
    }

    public static List<Issue> Check(ServerContext ctx, ModEntry m)
    {
        var list = new List<Issue>();
        var prefix = m.Name.TrimStart('@');
        var src = m.Source ?? "";
        var cfgPath = Path.Combine(src, "config.cpp");
        if (!File.Exists(cfgPath)) { list.Add(new("mcNoConfig", true, cfgPath)); return list; }
        var text = CommentRx().Replace(File.ReadAllText(cfgPath), "");

        // CfgPatches with at least one addon class
        var pm = PatchesRx().Match(text);
        if (!pm.Success) list.Add(new("mcNoPatches", true));
        else
        {
            var patches = Block(text, pm.Index + pm.Length - 1);
            if (!ClassRx().IsMatch(patches)) list.Add(new("mcEmptyPatches", true));
            var req = RequiredRx().Match(patches);
            if (!req.Success) list.Add(new("mcNoRequired", false));
            else if (ModsRx().IsMatch(text) && !StrRx().Matches(req.Groups[1].Value).Any(x => x.Groups[1].Value.Equals("DZ_Scripts", StringComparison.OrdinalIgnoreCase)
                                                                                         || x.Groups[1].Value.Equals("DZ_Data", StringComparison.OrdinalIgnoreCase)))
                list.Add(new("mcRequiredScripts", false));
        }

        // script module folders and files (imageSets, widgetStyles) named in CfgMods must exist under the mod
        var mm = ModsRx().Match(text);
        if (mm.Success)
        {
            var mods = Block(text, mm.Index + mm.Length - 1);
            foreach (Match f in FilesRx().Matches(mods))
                foreach (Match s in StrRx().Matches(f.Groups[1].Value))
                {
                    var rel = s.Groups[1].Value.Replace('\\', '/').Trim('/');
                    if (rel.Length == 0) continue;
                    if (!rel.StartsWith(prefix + "/", StringComparison.OrdinalIgnoreCase) && !rel.Equals(prefix, StringComparison.OrdinalIgnoreCase))
                    { list.Add(new("mcPathPrefix", false, rel)); continue; }
                    var inMod = rel.Length > prefix.Length ? rel[(prefix.Length + 1)..] : "";
                    var path = Path.Combine(src, inMod.Replace('/', Path.DirectorySeparatorChar));
                    if (!Directory.Exists(path) && !File.Exists(path)) list.Add(new("mcNoFolder", true, rel));
                }
        }
        else if (Directory.Exists(Path.Combine(src, "scripts"))) list.Add(new("mcNoCfgMods", true));

        // $PBOPREFIX$ that disagrees with the name the PBO is built with
        var pp = Path.Combine(src, "$PBOPREFIX$");
        if (File.Exists(pp))
        {
            var v = File.ReadAllText(pp).Trim().Replace('/', '\\').TrimEnd('\\');
            if (v.Length > 0 && !v.Equals(prefix, StringComparison.OrdinalIgnoreCase)) list.Add(new("mcPboPrefix", false, v));
        }

        // another mod that ships a PBO with the same name
        foreach (var o in ctx.Profile.Mods.Where(o => o.Enabled && !ReferenceEquals(o, m) && !string.Equals(o.Name, m.Name, StringComparison.OrdinalIgnoreCase)))
        {
            if (o.Kind == ModKind.Project && string.Equals(o.Name.TrimStart('@'), prefix, StringComparison.OrdinalIgnoreCase)) { list.Add(new("mcClash", true, o.Name)); continue; }
            var addons = Path.Combine(ctx.ModDir(o.Name), "addons");
            if (Directory.Exists(addons) && File.Exists(Path.Combine(addons, prefix + ".pbo"))) list.Add(new("mcClash", true, o.Name));
        }
        return list;
    }
}
