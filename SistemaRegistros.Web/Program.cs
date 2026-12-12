using System.Globalization;
using System.Net;
using System.Net.NetworkInformation;
using System.Net.Sockets;
using System.Text;
using System.Text.Json.Serialization;
using Microsoft.AspNetCore.StaticFiles;
using SistemaRegistros.Models;
using SistemaRegistros.Services;
using SistemaRegistros.Web.Contracts;
using SistemaRegistros.Web.Services;

WebApplicationBuilder builder = WebApplication.CreateBuilder(args);

if (string.IsNullOrWhiteSpace(Environment.GetEnvironmentVariable("ASPNETCORE_URLS"))
    && !args.Any(a => a.StartsWith("--urls", StringComparison.OrdinalIgnoreCase)))
{
    builder.WebHost.UseUrls("http://0.0.0.0:5000");
}

builder.Services.ConfigureHttpJsonOptions(options =>
{
    options.SerializerOptions.Converters.Add(new JsonStringEnumConverter());
});

builder.Services.AddSingleton<ReconciliationEngine>();
builder.Services.AddSingleton<JsonStateStore>();

WebApplication app = builder.Build();

var contentTypeProvider = new FileExtensionContentTypeProvider();
contentTypeProvider.Mappings[".webmanifest"] = "application/manifest+json";

app.UseDefaultFiles();
app.UseStaticFiles(new StaticFileOptions
{
    ContentTypeProvider = contentTypeProvider
});

RouteGroupBuilder api = app.MapGroup("/api");

api.MapGet("/state", async (JsonStateStore store, CancellationToken ct) =>
{
    ReconciliationSnapshot snapshot = await store.GetSnapshotAsync(ct);
    return Results.Ok(snapshot);
});

api.MapPost("/records", async (AddRecordRequest request, JsonStateStore store, CancellationToken ct) =>
{
    if (string.IsNullOrWhiteSpace(request.Name))
    {
        return Results.BadRequest(new { error = "El nombre es obligatorio." });
    }

    if (request.Amount <= 0m)
    {
        return Results.BadRequest(new { error = "El monto debe ser mayor que 0." });
    }

    AddRecordResponse response = await store.AddRecordAsync(request, ct);
    return Results.Ok(response);
});

api.MapPut("/records/{id}", async (string id, UpdateRecordRequest request, JsonStateStore store, CancellationToken ct) =>
{
    if (string.IsNullOrWhiteSpace(request.Name))
    {
        return Results.BadRequest(new { error = "El nombre es obligatorio." });
    }

    if (request.Amount <= 0m)
    {
        return Results.BadRequest(new { error = "El monto debe ser mayor que 0." });
    }

    ReconciliationSnapshot? snapshot = await store.UpdateRecordAsync(id, request, ct);
    return snapshot is null
        ? Results.NotFound(new { error = "Registro no encontrado." })
        : Results.Ok(snapshot);
});

api.MapDelete("/records/{id}", async (string id, JsonStateStore store, CancellationToken ct) =>
{
    ReconciliationSnapshot? snapshot = await store.DeleteRecordAsync(id, ct);
    return snapshot is null
        ? Results.NotFound(new { error = "Registro no encontrado." })
        : Results.Ok(snapshot);
});

api.MapPost("/matches/eliminate", async (EliminatePairRequest request, JsonStateStore store, CancellationToken ct) =>
{
    if (string.IsNullOrWhiteSpace(request.LeftId) || string.IsNullOrWhiteSpace(request.RightId))
    {
        return Results.BadRequest(new { error = "Se requieren ambos registros para eliminar la coincidencia." });
    }

    var (pair, snapshot) = await store.EliminatePairAsync(request.LeftId, request.RightId, ct);
    if (pair is null)
    {
        return Results.NotFound(new { error = "No se encontró el par de registros indicado." });
    }

    return Results.Ok(new { eliminated = pair, snapshot });
});

api.MapPost("/matches/eliminate-all", async (EliminateAllRequest? request, JsonStateStore store, CancellationToken ct) =>
{
    EliminateAllResponse result = await store.EliminateAllMatchesAsync(request?.OnlyExact ?? false, ct);
    return Results.Ok(result);
});

api.MapPost("/eliminated/{pairId}/restore", async (string pairId, JsonStateStore store, CancellationToken ct) =>
{
    var (pair, snapshot) = await store.RestorePairAsync(pairId, ct);
    if (pair is null)
    {
        return Results.NotFound(new { error = "No se encontró el registro eliminado." });
    }

    return Results.Ok(new { restored = pair, snapshot });
});

api.MapPut("/settings", async (ReconciliationSettings settings, JsonStateStore store, CancellationToken ct) =>
{
    ReconciliationSnapshot snapshot = await store.UpdateSettingsAsync(settings, ct);
    return Results.Ok(snapshot);
});

api.MapPost("/demo", async (JsonStateStore store, CancellationToken ct) =>
{
    ReconciliationSnapshot snapshot = await store.LoadDemoDataAsync(ct);
    return Results.Ok(snapshot);
});

api.MapPost("/clear", async (ClearRequest? request, JsonStateStore store, CancellationToken ct) =>
{
    ReconciliationSnapshot snapshot = await store.ClearAsync(request?.Scope ?? "all", ct);
    return Results.Ok(snapshot);
});

api.MapGet("/network-info", (HttpContext ctx) =>
{
    int port = ctx.Request.Host.Port ?? 5000;
    string scheme = ctx.Request.Scheme;
    List<string> urls = GetLocalNetworkUrls(scheme, port);
    return Results.Ok(new { urls });
});

api.MapGet("/export/csv", async (JsonStateStore store, CancellationToken ct) =>
{
    ReconciliationSnapshot snap = await store.GetSnapshotAsync(ct);
    var sb = new StringBuilder();
    sb.AppendLine("Estado,Columna,Nombre,Monto,Nota,Fecha,Similitud");

    foreach (SaleRecord r in snap.ColumnA)
    {
        sb.AppendLine(CsvRow("Pendiente", snap.Settings.ColumnAName, r.Name, r.Amount, r.Note, r.CreatedAt, ""));
    }

    foreach (SaleRecord r in snap.ColumnB)
    {
        sb.AppendLine(CsvRow("Pendiente", snap.Settings.ColumnBName, r.Name, r.Amount, r.Note, r.CreatedAt, ""));
    }

    foreach (EliminatedPair p in snap.EliminatedPairs)
    {
        string simPct = $"{Math.Round(p.NameSimilarity * 100)}%";
        sb.AppendLine(CsvRow("Eliminado (Cuadrado)", snap.Settings.ColumnAName, p.Left.Name, p.Left.Amount, p.Left.Note, p.EliminatedAt, simPct));
        sb.AppendLine(CsvRow("Eliminado (Cuadrado)", snap.Settings.ColumnBName, p.Right.Name, p.Right.Amount, p.Right.Note, p.EliminatedAt, simPct));
    }

    byte[] bom = Encoding.UTF8.GetPreamble();
    byte[] body = Encoding.UTF8.GetBytes(sb.ToString());
    byte[] bytes = new byte[bom.Length + body.Length];
    Buffer.BlockCopy(bom, 0, bytes, 0, bom.Length);
    Buffer.BlockCopy(body, 0, bytes, bom.Length, body.Length);

    string fileName = $"registros-ventas-{DateTime.Now:yyyyMMdd-HHmm}.csv";
    return Results.File(bytes, "text/csv; charset=utf-8", fileName);
});

app.Lifetime.ApplicationStarted.Register(() =>
{
    int port = 5000;
    string? firstUrl = app.Urls.FirstOrDefault();
    if (firstUrl is not null && Uri.TryCreate(firstUrl.Replace("0.0.0.0", "localhost"), UriKind.Absolute, out Uri? uri))
    {
        port = uri.Port;
    }

    Console.WriteLine();
    Console.WriteLine("============================================================");
    Console.WriteLine("  CuadraVentas - Sistema de Registros de Ventas (PWA)");
    Console.WriteLine("============================================================");
    Console.WriteLine($"  En esta PC:      http://localhost:{port}");

    foreach (string lanUrl in GetLocalNetworkUrls("http", port))
    {
        Console.WriteLine($"  En tu celular:   {lanUrl}");
    }

    Console.WriteLine("  (Asegurate de que tu celular este en el mismo Wi-Fi)");
    Console.WriteLine("============================================================");
    Console.WriteLine();
});

app.Run();

static string CsvRow(string status, string column, string name, decimal amount, string? note, DateTimeOffset date, string sim)
{
    return string.Join(',',
        EscapeCsv(status),
        EscapeCsv(column),
        EscapeCsv(name),
        amount.ToString("0.00", CultureInfo.InvariantCulture),
        EscapeCsv(note ?? string.Empty),
        EscapeCsv(date.ToLocalTime().ToString("yyyy-MM-dd HH:mm", CultureInfo.InvariantCulture)),
        EscapeCsv(sim));
}

static string EscapeCsv(string value)
{
    if (value.Contains(',') || value.Contains('"') || value.Contains('\n') || value.Contains('\r'))
    {
        return $"\"{value.Replace("\"", "\"\"")}\"";
    }
    return value;
}

static List<string> GetLocalNetworkUrls(string scheme, int port)
{
    var urls = new List<string>();
    try
    {
        foreach (NetworkInterface ni in NetworkInterface.GetAllNetworkInterfaces())
        {
            if (ni.OperationalStatus != OperationalStatus.Up
                || ni.NetworkInterfaceType == NetworkInterfaceType.Loopback
                || ni.NetworkInterfaceType == NetworkInterfaceType.Tunnel)
            {
                continue;
            }

            foreach (UnicastIPAddressInformation ip in ni.GetIPProperties().UnicastAddresses)
            {
                if (ip.Address.AddressFamily == AddressFamily.InterNetwork && !IPAddress.IsLoopback(ip.Address))
                {
                    string addr = ip.Address.ToString();
                    if (!addr.StartsWith("169.254.", StringComparison.Ordinal))
                    {
                        urls.Add($"{scheme}://{addr}:{port}");
                    }
                }
            }
        }
    }
    catch
    {
        // Ignore network inspection errors in restricted environments
    }

    return urls.Distinct().ToList();
}
