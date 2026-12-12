namespace SistemaRegistros.Models;

public sealed class EliminatedPair
{
    public string Id { get; set; } = Guid.NewGuid().ToString("N")[..12];
    public required SaleRecord Left { get; set; }
    public required SaleRecord Right { get; set; }
    public double NameSimilarity { get; set; }
    public decimal AmountDifference { get; set; }
    public bool EliminatedAutomatically { get; set; }
    public DateTimeOffset EliminatedAt { get; set; } = DateTimeOffset.UtcNow;
}
