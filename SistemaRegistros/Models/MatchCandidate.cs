namespace SistemaRegistros.Models;

public sealed class MatchCandidate
{
    public required SaleRecord Left { get; init; }
    public required SaleRecord Right { get; init; }
    public double NameSimilarity { get; init; }
    public decimal AmountDifference { get; init; }
    public double OverallScore { get; init; }
    public bool IsExactMatch { get; init; }
    public string Reason { get; init; } = string.Empty;
}
