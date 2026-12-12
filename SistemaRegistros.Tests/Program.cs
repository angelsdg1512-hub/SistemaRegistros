using SistemaRegistros.Models;
using SistemaRegistros.Services;

int passed = 0;
int failed = 0;

void RunTest(string name, Action test)
{
    try
    {
        test();
        Console.WriteLine($"[PASS] {name}");
        passed++;
    }
    catch (Exception ex)
    {
        Console.WriteLine($"[FAIL] {name}: {ex.Message}");
        failed++;
    }
}

void Assert(bool condition, string message)
{
    if (!condition)
    {
        throw new Exception(message);
    }
}

RunTest("Exact match ignores case, accents and extra spaces", () =>
{
    double sim = NameSimilarity.Calculate("  María   José Pérez ", "maria jose perez");
    Assert(sim == 1.0, $"Expected 1.0, got {sim}");
});

RunTest("Reordered tokens match with high score", () =>
{
    double sim = NameSimilarity.Calculate("Pérez, Juan", "Juan Perez");
    Assert(sim >= 0.95, $"Expected >= 0.95, got {sim}");
});

RunTest("Partial name matches full name", () =>
{
    double sim = NameSimilarity.Calculate("Juan Carlos Pérez", "Juan Perez");
    Assert(sim >= 0.85, $"Expected >= 0.85, got {sim}");
});

RunTest("Typo and letter transposition are detected", () =>
{
    double sim1 = NameSimilarity.Calculate("Jaun Perez", "Juan Pérez");
    double sim2 = NameSimilarity.Calculate("Sebastan", "Sebastian");
    Assert(sim1 >= 0.85, $"Expected sim1 >= 0.85, got {sim1}");
    Assert(sim2 >= 0.85, $"Expected sim2 >= 0.85, got {sim2}");
});

RunTest("Same first name with different surname is rejected", () =>
{
    double sim = NameSimilarity.Calculate("Juan Lopez", "Juan Perez");
    Assert(sim < 0.65, $"Expected < 0.65 so different people don't match, got {sim}");
});

RunTest("Completely different names have low score", () =>
{
    double sim = NameSimilarity.Calculate("Carlos Ruiz", "Ana Torres");
    Assert(sim < 0.30, $"Expected < 0.30, got {sim}");
});

RunTest("Strict mode differentiates case and accents", () =>
{
    double sim = NameSimilarity.Calculate("Juan Pérez", "juan perez", ignoreCaseAndAccents: false);
    Assert(sim < 1.0, $"Expected < 1.0 in strict mode, got {sim}");
});

RunTest("Engine performs 1-to-1 matching with duplicate amounts", () =>
{
    var engine = new ReconciliationEngine();
    var now = DateTimeOffset.UtcNow;
    var records = new List<SaleRecord>
    {
        new() { Id = "a1", Side = ColumnSide.A, Name = "Juan Pérez", Amount = 50.00m, CreatedAt = now.AddMinutes(-10) },
        new() { Id = "a2", Side = ColumnSide.A, Name = "Juan Pérez", Amount = 50.00m, CreatedAt = now.AddMinutes(-5) },
        new() { Id = "b1", Side = ColumnSide.B, Name = "juan perez", Amount = 50.00m, CreatedAt = now.AddMinutes(-2) }
    };

    var matches = engine.FindMatches(records, new ReconciliationSettings());
    Assert(matches.Count == 1, $"Expected 1 match, got {matches.Count}");
    Assert(matches[0].Left.Id == "a1" && matches[0].Right.Id == "b1", "Expected oldest matching record a1 to pair with b1");
});

RunTest("Engine prioritizes exact match over fuzzy match", () =>
{
    var engine = new ReconciliationEngine();
    var records = new List<SaleRecord>
    {
        new() { Id = "a_fuzzy", Side = ColumnSide.A, Name = "Maria Jose Lopez", Amount = 100.00m },
        new() { Id = "a_exact", Side = ColumnSide.A, Name = "Maria Lopez", Amount = 100.00m },
        new() { Id = "b1", Side = ColumnSide.B, Name = "María López", Amount = 100.00m }
    };

    var matches = engine.FindMatches(records, new ReconciliationSettings());
    Assert(matches.Count == 1, $"Expected 1 match, got {matches.Count}");
    Assert(matches[0].Left.Id == "a_exact", $"Expected exact match a_exact, got {matches[0].Left.Id}");
});

RunTest("Amount tolerance controls whether slight differences match", () =>
{
    var engine = new ReconciliationEngine();
    var records = new List<SaleRecord>
    {
        new() { Id = "a1", Side = ColumnSide.A, Name = "Ana Gómez", Amount = 100.00m },
        new() { Id = "b1", Side = ColumnSide.B, Name = "Ana Gomez", Amount = 100.50m }
    };

    var strictMatches = engine.FindMatches(records, new ReconciliationSettings { AmountTolerance = 0.00m });
    var tolerantMatches = engine.FindMatches(records, new ReconciliationSettings { AmountTolerance = 0.50m });

    Assert(strictMatches.Count == 0, "Expected 0 matches when tolerance is 0");
    Assert(tolerantMatches.Count == 1, "Expected 1 match when tolerance is 0.50");
});

RunTest("Eliminate and Restore preserve full integrity", () =>
{
    var engine = new ReconciliationEngine();
    var state = new ReconciliationState
    {
        Records =
        [
            new() { Id = "a1", Side = ColumnSide.A, Name = "Carlos Ruiz", Amount = 75.00m },
            new() { Id = "b1", Side = ColumnSide.B, Name = "carlos ruiz", Amount = 75.00m },
            new() { Id = "a2", Side = ColumnSide.A, Name = "Laura Mora", Amount = 30.00m }
        ]
    };

    var eliminated = engine.EliminateMatches(state);
    Assert(eliminated.Count == 1, $"Expected 1 eliminated pair, got {eliminated.Count}");
    Assert(state.Records.Count == 1 && state.Records[0].Id == "a2", "Only unmatched record a2 should remain");
    Assert(state.EliminatedPairs.Count == 1, "Eliminated pair should be tracked in history");

    var restored = engine.RestorePair(state, eliminated[0].Id);
    Assert(restored is not null, "Restore should return the restored pair");
    Assert(state.Records.Count == 3, "All 3 records should be back in pending");
    Assert(state.EliminatedPairs.Count == 0, "History should be empty after restore");
});

Console.WriteLine();
Console.WriteLine($"Resumen: {passed} pruebas aprobadas, {failed} fallidas.");
return failed == 0 ? 0 : 1;
