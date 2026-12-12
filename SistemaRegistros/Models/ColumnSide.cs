using System.Text.Json.Serialization;

namespace SistemaRegistros.Models;

[JsonConverter(typeof(JsonStringEnumConverter))]
public enum ColumnSide
{
    A,
    B
}
