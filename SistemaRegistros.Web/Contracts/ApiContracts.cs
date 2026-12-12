using SistemaRegistros.Models;

namespace SistemaRegistros.Web.Contracts;

public sealed record AddRecordRequest(
    ColumnSide Side,
    string Name,
    decimal Amount,
    string? Note);

public sealed record UpdateRecordRequest(
    string Name,
    decimal Amount,
    string? Note);

public sealed record EliminatePairRequest(
    string LeftId,
    string RightId);

public sealed record EliminateAllRequest(
    bool OnlyExact = false);

public sealed record ClearRequest(
    string Scope = "all");

public sealed record ReconciliationSummary(
    int CountA,
    int CountB,
    decimal TotalA,
    decimal TotalB,
    decimal Difference,
    int PendingMatchCount,
    int ExactMatchCount,
    int EliminatedCount,
    decimal EliminatedTotalA,
    decimal EliminatedTotalB);

public sealed record ReconciliationSnapshot(
    ReconciliationSettings Settings,
    IReadOnlyList<SaleRecord> ColumnA,
    IReadOnlyList<SaleRecord> ColumnB,
    IReadOnlyList<MatchCandidate> Matches,
    IReadOnlyList<EliminatedPair> EliminatedPairs,
    ReconciliationSummary Summary);

public sealed record AddRecordResponse(
    SaleRecord Record,
    IReadOnlyList<EliminatedPair> AutoEliminated,
    ReconciliationSnapshot Snapshot);

public sealed record EliminateAllResponse(
    IReadOnlyList<EliminatedPair> Eliminated,
    ReconciliationSnapshot Snapshot);
