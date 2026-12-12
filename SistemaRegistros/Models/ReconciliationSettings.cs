namespace SistemaRegistros.Models;

public sealed class ReconciliationSettings
{
    public string ColumnAName { get; set; } = "Ventas";
    public string ColumnBName { get; set; } = "Pagos / Depósitos";
    public string CurrencySymbol { get; set; } = "$";
    public double NameSimilarityThreshold { get; set; } = 0.75;
    public decimal AmountTolerance { get; set; } = 0.00m;
    public bool IgnoreCaseAndAccents { get; set; } = true;
    public bool AutoEliminateOnAdd { get; set; } = false;

    public void Normalize()
    {
        ColumnAName = string.IsNullOrWhiteSpace(ColumnAName) ? "Ventas" : ColumnAName.Trim();
        ColumnBName = string.IsNullOrWhiteSpace(ColumnBName) ? "Pagos / Depósitos" : ColumnBName.Trim();
        CurrencySymbol = string.IsNullOrWhiteSpace(CurrencySymbol) ? "$" : CurrencySymbol.Trim();
        NameSimilarityThreshold = Math.Clamp(NameSimilarityThreshold, 0.50, 1.00);
        AmountTolerance = Math.Max(0.00m, Math.Round(AmountTolerance, 2));
    }
}
