namespace SistemaRegistros.Models;

public sealed class ReconciliationState
{
    public ReconciliationSettings Settings { get; set; } = new();
    public List<SaleRecord> Records { get; set; } = [];
    public List<EliminatedPair> EliminatedPairs { get; set; } = [];
}
