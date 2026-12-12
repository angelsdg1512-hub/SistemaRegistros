using System.Globalization;
using System.Text;

namespace SistemaRegistros.Services;

public static class NameSimilarity
{
    private const double MinTokenMatchScore = 0.70;

    public static string Normalize(string? input, bool ignoreCaseAndAccents)
    {
        if (string.IsNullOrWhiteSpace(input))
        {
            return string.Empty;
        }

        string trimmed = input.Trim();

        if (!ignoreCaseAndAccents)
        {
            return CollapseSpaces(trimmed);
        }

        string decomposed = trimmed.Normalize(NormalizationForm.FormD);
        var sb = new StringBuilder(decomposed.Length);

        foreach (char ch in decomposed)
        {
            UnicodeCategory category = CharUnicodeInfo.GetUnicodeCategory(ch);
            if (category == UnicodeCategory.NonSpacingMark)
            {
                continue;
            }

            if (char.IsLetterOrDigit(ch))
            {
                sb.Append(char.ToLowerInvariant(ch));
            }
            else if (char.IsWhiteSpace(ch) || ch is ',' or '.' or '-' or '_' or '/' or '\'')
            {
                sb.Append(' ');
            }
        }

        return CollapseSpaces(sb.ToString().Normalize(NormalizationForm.FormC));
    }

    public static double Calculate(string? nameA, string? nameB, bool ignoreCaseAndAccents = true)
    {
        string normA = Normalize(nameA, ignoreCaseAndAccents);
        string normB = Normalize(nameB, ignoreCaseAndAccents);

        if (normA.Length == 0 || normB.Length == 0)
        {
            return 0.0;
        }

        if (string.Equals(normA, normB, StringComparison.Ordinal))
        {
            return 1.0;
        }

        if (!ignoreCaseAndAccents)
        {
            return Math.Round(DamerauLevenshteinSimilarity(normA, normB), 4);
        }

        string compactA = normA.Replace(" ", string.Empty);
        string compactB = normB.Replace(" ", string.Empty);
        if (string.Equals(compactA, compactB, StringComparison.Ordinal))
        {
            return 0.98;
        }

        string[] tokensA = normA.Split(' ', StringSplitOptions.RemoveEmptyEntries);
        string[] tokensB = normB.Split(' ', StringSplitOptions.RemoveEmptyEntries);

        if (tokensA.Length == 1 && tokensB.Length == 1)
        {
            return Math.Round(DamerauLevenshteinSimilarity(tokensA[0], tokensB[0]), 4);
        }

        double tokenScore = CalculateTokenAlignmentScore(tokensA, tokensB);

        // If one side was written without spaces (e.g. "juanperez" vs "juan perez")
        if (tokensA.Length == 1 || tokensB.Length == 1)
        {
            double compactSim = DamerauLevenshteinSimilarity(compactA, compactB);
            return Math.Round(Math.Max(tokenScore, compactSim), 4);
        }

        return Math.Round(tokenScore, 4);
    }

    private static double CalculateTokenAlignmentScore(string[] tokensA, string[] tokensB)
    {
        string[] shorter = tokensA.Length <= tokensB.Length ? tokensA : tokensB;
        string[] longer = tokensA.Length <= tokensB.Length ? tokensB : tokensA;

        var pairs = new List<(int ShortIdx, int LongIdx, double Score)>(shorter.Length * longer.Length);

        for (int i = 0; i < shorter.Length; i++)
        {
            for (int j = 0; j < longer.Length; j++)
            {
                double sim = DamerauLevenshteinSimilarity(shorter[i], longer[j]);
                if (sim >= MinTokenMatchScore)
                {
                    pairs.Add((i, j, sim));
                }
            }
        }

        pairs.Sort((x, y) => y.Score.CompareTo(x.Score));

        bool[] usedShort = new bool[shorter.Length];
        bool[] usedLong = new bool[longer.Length];
        double totalMatchedScore = 0.0;

        foreach (var pair in pairs)
        {
            if (usedShort[pair.ShortIdx] || usedLong[pair.LongIdx])
            {
                continue;
            }

            usedShort[pair.ShortIdx] = true;
            usedLong[pair.LongIdx] = true;
            totalMatchedScore += pair.Score;
        }

        double shorterCoverage = totalMatchedScore / shorter.Length;
        double longerCoverage = totalMatchedScore / longer.Length;

        double combined = (0.60 * shorterCoverage) + (0.40 * longerCoverage);

        // Keep reordered identical tokens slightly below exact-order 1.0
        if (combined >= 0.9999)
        {
            return 0.98;
        }

        return combined;
    }

    public static double DamerauLevenshteinSimilarity(string a, string b)
    {
        if (a.Length == 0 && b.Length == 0)
        {
            return 1.0;
        }

        int maxLen = Math.Max(a.Length, b.Length);
        if (maxLen == 0)
        {
            return 1.0;
        }

        int dist = DamerauLevenshteinDistance(a, b);
        return Math.Max(0.0, 1.0 - ((double)dist / maxLen));
    }

    public static int DamerauLevenshteinDistance(string a, string b)
    {
        int n = a.Length;
        int m = b.Length;

        if (n == 0) return m;
        if (m == 0) return n;

        int[,] d = new int[n + 1, m + 1];

        for (int i = 0; i <= n; i++) d[i, 0] = i;
        for (int j = 0; j <= m; j++) d[0, j] = j;

        for (int i = 1; i <= n; i++)
        {
            for (int j = 1; j <= m; j++)
            {
                int cost = a[i - 1] == b[j - 1] ? 0 : 1;

                int deletion = d[i - 1, j] + 1;
                int insertion = d[i, j - 1] + 1;
                int substitution = d[i - 1, j - 1] + cost;

                int best = Math.Min(Math.Min(deletion, insertion), substitution);

                if (i > 1 && j > 1 && a[i - 1] == b[j - 2] && a[i - 2] == b[j - 1])
                {
                    best = Math.Min(best, d[i - 2, j - 2] + 1);
                }

                d[i, j] = best;
            }
        }

        return d[n, m];
    }

    private static string CollapseSpaces(string value)
    {
        var sb = new StringBuilder(value.Length);
        bool prevSpace = false;

        foreach (char ch in value.Trim())
        {
            if (char.IsWhiteSpace(ch))
            {
                if (!prevSpace)
                {
                    sb.Append(' ');
                    prevSpace = true;
                }
            }
            else
            {
                sb.Append(ch);
                prevSpace = false;
            }
        }

        return sb.ToString();
    }
}
