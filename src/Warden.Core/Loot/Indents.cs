using System.Text.RegularExpressions;

namespace Warden.Core.Loot;

/// <summary>Puts the original indentation back on a re-rendered element.</summary>
public static class Indents
{
    private static readonly Regex Line = new(@"^([ \t]*)<(/?[\w!.:-]*)", RegexOptions.Compiled);

    /// <summary>
    /// Inner lines of <paramref name="rendered"/> take the indent of the matching original line (same tag, in order).
    /// Lines that are new (an added child, a new field) keep the default indent, so an insert does not shift
    /// the indents of the lines after it.
    /// </summary>
    public static string Keep(string rendered, string nl, IReadOnlyList<string> origIndents, IReadOnlyList<string> origKeys)
    {
        if (origIndents.Count == 0 || origIndents.Count != origKeys.Count) return rendered;
        var lines = rendered.Split(nl);
        if (lines.Length < 3) return rendered;
        var p = 0;
        for (var i = 1; i < lines.Length - 1; i++)
        {
            var m = Line.Match(lines[i]);
            if (!m.Success) continue;
            var key = m.Groups[2].Value;
            var j = p;
            while (j < origKeys.Count && origKeys[j] != key) j++;
            if (j == origKeys.Count) continue;
            lines[i] = origIndents[j] + lines[i][m.Groups[1].Length..];
            p = j + 1;
        }
        return string.Join(nl, lines);
    }
}
