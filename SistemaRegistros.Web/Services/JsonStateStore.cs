using System.Text.Json;
using System.Text.Json.Serialization;
using SistemaRegistros.Models;
using SistemaRegistros.Services;
using SistemaRegistros.Web.Contracts;

namespace SistemaRegistros.Web.Services;

public sealed class JsonStateStore
{
    private static readonly JsonSerializerOptions JsonOptions = new()
    {
        WriteIndented = true,
        PropertyNameCaseInsensitive = true,
        Converters = { new JsonStringEnumConverter() }
    };

    private readonly string _filePath;
    private readonly ReconciliationEngine _engine;
    private readonly SemaphoreSlim _lock = new(1, 1);
    private ReconciliationState? _cache;

    public JsonStateStore(IWebHostEnvironment env, ReconciliationEngine engine)
    {
        _engine = engine;
        string dataDir = Path.Combine(env.ContentRootPath, "App_Data");
        Directory.CreateDirectory(dataDir);
        _filePath = Path.Combine(dataDir, "registros.json");
    }

    public async Task<ReconciliationSnapshot> GetSnapshotAsync(CancellationToken ct = default)
    {
        await _lock.WaitAsync(ct);
        try
        {
            ReconciliationState state = await LoadLockedAsync(ct);
            return BuildSnapshot(state);
        }
        finally
        {
            _lock.Release();
        }
    }

    public async Task<AddRecordResponse> AddRecordAsync(AddRecordRequest request, CancellationToken ct = default)
    {
        await _lock.WaitAsync(ct);
        try
        {
            ReconciliationState state = await LoadLockedAsync(ct);

            var record = new SaleRecord
            {
                Side = request.Side,
                Name = request.Name.Trim(),
                Amount = Math.Round(request.Amount, 2),
                Note = string.IsNullOrWhiteSpace(request.Note) ? null : request.Note.Trim(),
                CreatedAt = DateTimeOffset.UtcNow
            };

            state.Records.Add(record);

            IReadOnlyList<EliminatedPair> autoEliminated = [];
            if (state.Settings.AutoEliminateOnAdd)
            {
                autoEliminated = _engine.EliminateMatches(state, automatic: true, onlyExact: false);
            }

            await SaveLockedAsync(state, ct);
            return new AddRecordResponse(record, autoEliminated, BuildSnapshot(state));
        }
        finally
        {
            _lock.Release();
        }
    }

    public async Task<ReconciliationSnapshot?> UpdateRecordAsync(
        string id,
        UpdateRecordRequest request,
        CancellationToken ct = default)
    {
        await _lock.WaitAsync(ct);
        try
        {
            ReconciliationState state = await LoadLockedAsync(ct);
            SaleRecord? existing = state.Records.FirstOrDefault(r => r.Id == id);
            if (existing is null)
            {
                return null;
            }

            existing.Name = request.Name.Trim();
            existing.Amount = Math.Round(request.Amount, 2);
            existing.Note = string.IsNullOrWhiteSpace(request.Note) ? null : request.Note.Trim();

            await SaveLockedAsync(state, ct);
            return BuildSnapshot(state);
        }
        finally
        {
            _lock.Release();
        }
    }

    public async Task<ReconciliationSnapshot?> DeleteRecordAsync(string id, CancellationToken ct = default)
    {
        await _lock.WaitAsync(ct);
        try
        {
            ReconciliationState state = await LoadLockedAsync(ct);
            int removed = state.Records.RemoveAll(r => r.Id == id);
            if (removed == 0)
            {
                return null;
            }

            await SaveLockedAsync(state, ct);
            return BuildSnapshot(state);
        }
        finally
        {
            _lock.Release();
        }
    }

    public async Task<(EliminatedPair? Pair, ReconciliationSnapshot Snapshot)> EliminatePairAsync(
        string leftId,
        string rightId,
        CancellationToken ct = default)
    {
        await _lock.WaitAsync(ct);
        try
        {
            ReconciliationState state = await LoadLockedAsync(ct);
            EliminatedPair? pair = _engine.EliminatePair(state, leftId, rightId, automatic: false);
            if (pair is not null)
            {
                await SaveLockedAsync(state, ct);
            }

            return (pair, BuildSnapshot(state));
        }
        finally
        {
            _lock.Release();
        }
    }

    public async Task<EliminateAllResponse> EliminateAllMatchesAsync(bool onlyExact, CancellationToken ct = default)
    {
        await _lock.WaitAsync(ct);
        try
        {
            ReconciliationState state = await LoadLockedAsync(ct);
            IReadOnlyList<EliminatedPair> eliminated = _engine.EliminateMatches(state, automatic: false, onlyExact: onlyExact);
            if (eliminated.Count > 0)
            {
                await SaveLockedAsync(state, ct);
            }

            return new EliminateAllResponse(eliminated, BuildSnapshot(state));
        }
        finally
        {
            _lock.Release();
        }
    }

    public async Task<(EliminatedPair? Pair, ReconciliationSnapshot Snapshot)> RestorePairAsync(
        string pairId,
        CancellationToken ct = default)
    {
        await _lock.WaitAsync(ct);
        try
        {
            ReconciliationState state = await LoadLockedAsync(ct);
            EliminatedPair? restored = _engine.RestorePair(state, pairId);
            if (restored is not null)
            {
                await SaveLockedAsync(state, ct);
            }

            return (restored, BuildSnapshot(state));
        }
        finally
        {
            _lock.Release();
        }
    }

    public async Task<ReconciliationSnapshot> UpdateSettingsAsync(
        ReconciliationSettings settings,
        CancellationToken ct = default)
    {
        await _lock.WaitAsync(ct);
        try
        {
            ReconciliationState state = await LoadLockedAsync(ct);
            settings.Normalize();
            state.Settings = settings;

            if (state.Settings.AutoEliminateOnAdd)
            {
                _engine.EliminateMatches(state, automatic: true, onlyExact: false);
            }

            await SaveLockedAsync(state, ct);
            return BuildSnapshot(state);
        }
        finally
        {
            _lock.Release();
        }
    }

    public async Task<ReconciliationSnapshot> LoadDemoDataAsync(CancellationToken ct = default)
    {
        await _lock.WaitAsync(ct);
        try
        {
            ReconciliationState state = await LoadLockedAsync(ct);
            DateTimeOffset now = DateTimeOffset.UtcNow;

            var demo = new List<SaleRecord>
            {
                new() { Side = ColumnSide.A, Name = "María José López", Amount = 125.00m, Note = "Pedido #101", CreatedAt = now.AddMinutes(-45) },
                new() { Side = ColumnSide.A, Name = "Juan Carlos Pérez", Amount = 48.50m, Note = "Efectivo / Transfer", CreatedAt = now.AddMinutes(-40) },
                new() { Side = ColumnSide.A, Name = "Ana Sofía Núñez", Amount = 80.00m, Note = "Pedido #103", CreatedAt = now.AddMinutes(-35) },
                new() { Side = ColumnSide.A, Name = "Carlos Mendoza", Amount = 210.00m, Note = "Factura #14", CreatedAt = now.AddMinutes(-30) },
                new() { Side = ColumnSide.A, Name = "Laura Gómez", Amount = 35.00m, Note = "Pendiente de pago", CreatedAt = now.AddMinutes(-20) },

                new() { Side = ColumnSide.B, Name = "Maria Lopez", Amount = 125.00m, Note = "Transferencia bancaria", CreatedAt = now.AddMinutes(-38) },
                new() { Side = ColumnSide.B, Name = "Juan Perez", Amount = 48.50m, Note = "SINPE / Depósito", CreatedAt = now.AddMinutes(-32) },
                new() { Side = ColumnSide.B, Name = "Ana Sofia Nunez", Amount = 80.00m, Note = "Depósito exacto", CreatedAt = now.AddMinutes(-25) },
                new() { Side = ColumnSide.B, Name = "Pedro Ramírez", Amount = 60.00m, Note = "Pago sin venta registrada", CreatedAt = now.AddMinutes(-10) }
            };

            state.Records.AddRange(demo);
            await SaveLockedAsync(state, ct);
            return BuildSnapshot(state);
        }
        finally
        {
            _lock.Release();
        }
    }

    public async Task<ReconciliationSnapshot> ClearAsync(string scope, CancellationToken ct = default)
    {
        await _lock.WaitAsync(ct);
        try
        {
            ReconciliationState state = await LoadLockedAsync(ct);
            string normalized = (scope ?? "all").Trim().ToLowerInvariant();

            switch (normalized)
            {
                case "pending":
                    state.Records.Clear();
                    break;
                case "eliminated":
                    state.EliminatedPairs.Clear();
                    break;
                default:
                    state.Records.Clear();
                    state.EliminatedPairs.Clear();
                    break;
            }

            await SaveLockedAsync(state, ct);
            return BuildSnapshot(state);
        }
        finally
        {
            _lock.Release();
        }
    }

    private async Task<ReconciliationState> LoadLockedAsync(CancellationToken ct)
    {
        if (_cache is not null)
        {
            return _cache;
        }

        if (!File.Exists(_filePath))
        {
            _cache = new ReconciliationState();
            return _cache;
        }

        try
        {
            await using FileStream stream = File.OpenRead(_filePath);
            ReconciliationState? loaded = await JsonSerializer.DeserializeAsync<ReconciliationState>(stream, JsonOptions, ct);
            _cache = loaded ?? new ReconciliationState();
            _cache.Settings ??= new ReconciliationSettings();
            _cache.Settings.Normalize();
            _cache.Records ??= [];
            _cache.EliminatedPairs ??= [];
        }
        catch
        {
            _cache = new ReconciliationState();
        }

        return _cache;
    }

    private async Task SaveLockedAsync(ReconciliationState state, CancellationToken ct)
    {
        _cache = state;
        string tempPath = $"{_filePath}.tmp";
        await using (FileStream stream = File.Create(tempPath))
        {
            await JsonSerializer.SerializeAsync(stream, state, JsonOptions, ct);
        }

        File.Move(tempPath, _filePath, overwrite: true);
    }

    private ReconciliationSnapshot BuildSnapshot(ReconciliationState state)
    {
        var colA = state.Records
            .Where(r => r.Side == ColumnSide.A)
            .OrderByDescending(r => r.CreatedAt)
            .ToList();

        var colB = state.Records
            .Where(r => r.Side == ColumnSide.B)
            .OrderByDescending(r => r.CreatedAt)
            .ToList();

        IReadOnlyList<MatchCandidate> matches = _engine.FindMatches(state.Records, state.Settings);

        decimal totalA = colA.Sum(r => r.Amount);
        decimal totalB = colB.Sum(r => r.Amount);
        decimal eliminatedTotalA = state.EliminatedPairs.Sum(p => p.Left.Amount);
        decimal eliminatedTotalB = state.EliminatedPairs.Sum(p => p.Right.Amount);

        var summary = new ReconciliationSummary(
            CountA: colA.Count,
            CountB: colB.Count,
            TotalA: totalA,
            TotalB: totalB,
            Difference: totalA - totalB,
            PendingMatchCount: matches.Count,
            ExactMatchCount: matches.Count(m => m.IsExactMatch),
            EliminatedCount: state.EliminatedPairs.Count,
            EliminatedTotalA: eliminatedTotalA,
            EliminatedTotalB: eliminatedTotalB);

        return new ReconciliationSnapshot(
            Settings: state.Settings,
            ColumnA: colA,
            ColumnB: colB,
            Matches: matches,
            EliminatedPairs: state.EliminatedPairs,
            Summary: summary);
    }
}
