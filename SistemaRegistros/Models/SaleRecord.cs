namespace SistemaRegistros.Models;

public sealed class SaleRecord
{
    public string Id { get; set; } = Guid.NewGuid().ToString("N")[..12];
    public ColumnSide Side { get; set; }
    public string Name { get; set; } = string.Empty;
    public decimal Amount { get; set; }
    public string? Note { get; set; }
    public DateTimeOffset CreatedAt { get; set; } = DateTimeOffset.UtcNow;
}
