using System.Globalization;
using SistemaRegistros.Models;

namespace SistemaRegistros.Services;

public sealed class ReconciliationEngine
{
    public IReadOnlyList<MatchCandidate> FindMatches(
        IReadOnlyList<SaleRecord> records,
        ReconciliationSettings settings)
    {
        settings.Normalize();

        var leftRecords = records
            .Where(r => r.Side == ColumnSide.A)
            .OrderBy(r => r.CreatedAt)
            .ToList();

        var rightRecords = records
            .Where(r => r.Side == ColumnSide.B)
            .OrderBy(r => r.CreatedAt)
            .ToList();

        if (leftRecords.Count == 0 || rightRecords.Count == 0)
        {
            return [];
        }

        var allCandidates = new List<MatchCandidate>();

        foreach (SaleRecord left in leftRecords)
        {
            foreach (SaleRecord right in rightRecords)
            {
                decimal amountDiff = Math.Abs(left.Amount - right.Amount);
                if (amountDiff > settings.AmountTolerance)
                {
                    continue;
                }

                double nameSim = NameSimilarity.Calculate(left.Name, right.Name, settings.IgnoreCaseAndAccents);
                if (nameSim < settings.NameSimilarityThreshold)
                {
                    continue;
                }

                bool isExact = nameSim >= 0.9999 && amountDiff == 0m;
                double amountScore = settings.AmountTolerance == 0m
                    ? 1.0
                    : Math.Max(0.0, 1.0 - ((double)(amountDiff / settings.AmountTolerance) * 0.15));

                double overallScore = isExact
                    ? 1.0
                    : Math.Round((nameSim * 0.85) + (amountScore * 0.15), 4);

                allCandidates.Add(new MatchCandidate
                {
                    Left = left,
                    Right = right,
                    NameSimilarity = nameSim,
                    AmountDifference = amountDiff,
                    OverallScore = overallScore,
                    IsExactMatch = isExact,
                    Reason = BuildReason(nameSim, amountDiff, settings.CurrencySymbol)
                });
            }
        }

        allCandidates.Sort((x, y) =>
        {
            int cmp = y.IsExactMatch.CompareTo(x.IsExactMatch);
            if (cmp != 0) return cmp;

            cmp = x.AmountDifference.CompareTo(y.AmountDifference);
            if (cmp != 0) return cmp;

            cmp = y.NameSimilarity.CompareTo(x.NameSimilarity);
            if (cmp != 0) return cmp;

            cmp = x.Left.CreatedAt.CompareTo(y.Left.CreatedAt);
            if (cmp != 0) return cmp;

            return x.Right.CreatedAt.CompareTo(y.Right.CreatedAt);
        });

        var usedLeft = new HashSet<string>(StringComparer.Ordinal);
        var usedRight = new HashSet<string>(StringComparer.Ordinal);
        var selected = new List<MatchCandidate>();

        foreach (MatchCandidate candidate in allCandidates)
        {
            if (usedLeft.Contains(candidate.Left.Id) || usedRight.Contains(candidate.Right.Id))
            {
                continue;
            }

            usedLeft.Add(candidate.Left.Id);
            usedRight.Add(candidate.Right.Id);
            selected.Add(candidate);
        }

        return selected;
    }

    public EliminatedPair? EliminatePair(
        ReconciliationState state,
        string leftId,
        string rightId,
        bool automatic = false)
    {
        SaleRecord? left = state.Records.FirstOrDefault(r => r.Id == leftId && r.Side == ColumnSide.A);
        SaleRecord? right = state.Records.FirstOrDefault(r => r.Id == rightId && r.Side == ColumnSide.B);

        if (left is null || right is null)
        {
            return null;
        }

        state.Records.Remove(left);
        state.Records.Remove(right);

        double similarity = NameSimilarity.Calculate(left.Name, right.Name, state.Settings.IgnoreCaseAndAccents);
        decimal amountDiff = Math.Abs(left.Amount - right.Amount);

        var eliminated = new EliminatedPair
        {
            Left = left,
            Right = right,
            NameSimilarity = similarity,
            AmountDifference = amountDiff,
            EliminatedAutomatically = automatic,
            EliminatedAt = DateTimeOffset.UtcNow
        };

        state.EliminatedPairs.Insert(0, eliminated);
        return eliminated;
    }

    public IReadOnlyList<EliminatedPair> EliminateMatches(
        ReconciliationState state,
        bool automatic = false,
        bool onlyExact = false)
    {
        IReadOnlyList<MatchCandidate> matches = FindMatches(state.Records, state.Settings);
        var eliminated = new List<EliminatedPair>();

        foreach (MatchCandidate match in matches)
        {
            if (onlyExact && !match.IsExactMatch)
            {
                continue;
            }

            EliminatedPair? pair = EliminatePair(state, match.Left.Id, match.Right.Id, automatic);
            if (pair is not null)
            {
                eliminated.Add(pair);
            }
        }

        return eliminated;
    }

    public EliminatedPair? RestorePair(ReconciliationState state, string pairId)
    {
        EliminatedPair? pair = state.EliminatedPairs.FirstOrDefault(p => p.Id == pairId);
        if (pair is null)
        {
            return null;
        }

        state.EliminatedPairs.Remove(pair);
        state.Records.Add(pair.Left);
        state.Records.Add(pair.Right);
        return pair;
    }

    private static string BuildReason(double nameSim, decimal amountDiff, string currencySymbol)
    {
        int pct = (int)Math.Round(nameSim * 100);
        if (nameSim >= 0.9999 && amountDiff == 0m)
        {
            return "Coincidencia exacta de nombre y monto";
        }

        if (amountDiff == 0m)
        {
            return $"Nombre similar ({pct}%) y monto exacto";
        }

        string diffText = amountDiff.ToString("N2", CultureInfo.InvariantCulture);
        return $"Nombre similar ({pct}%), dif. monto {currencySymbol}{diffText}";
    }
}
