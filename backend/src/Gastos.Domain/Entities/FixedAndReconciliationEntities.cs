using Gastos.Domain.Common;
using Gastos.Domain.Enums;

namespace Gastos.Domain.Entities;

public class FixedGroup : AuditableEntity
{
    public required string Name { get; set; }
    public string Color { get; set; } = "#4357A6";
    public int SortOrder { get; set; }
}

public class FixedExpense : AuditableEntity
{
    public required string Name { get; set; }
    public Guid? GroupId { get; set; }
    public FixedGroup? Group { get; set; }
    public FixedFrequency Frequency { get; set; } = FixedFrequency.Monthly;
    public CurrencyCode Currency { get; set; } = CurrencyCode.ARS;
    public FixedPaymentMode PaymentMode { get; set; } = FixedPaymentMode.Direct;
    public Guid? DefaultCategoryId { get; set; }
    public Category? DefaultCategory { get; set; }
    public Guid? DefaultOriginId { get; set; }
    public Origin? DefaultOrigin { get; set; }
    public Guid? CreditCardId { get; set; }
    public CreditCard? CreditCard { get; set; }
    public int? DueDay { get; set; }
    public long? DefaultAmountMinorUnits { get; set; }
    public int? StartYear { get; set; }
    /// <summary>1..12 para mensuales, null para anuales o sin límite inicial.</summary>
    public int? StartMonth { get; set; }
    public int? EndYear { get; set; }
    /// <summary>1..12 para mensuales, null para anuales o sin fecha de fin.</summary>
    public int? EndMonth { get; set; }
    public string? Notes { get; set; }
    public bool Active { get; set; } = true;

    public ICollection<FixedEntry> Entries { get; set; } = [];
}

public class FixedEntry : AuditableEntity
{
    public Guid FixedExpenseId { get; set; }
    public FixedExpense? FixedExpense { get; set; }
    public int Year { get; set; }
    /// <summary>1..12 para mensuales, 0 para gastos anuales.</summary>
    public int Month { get; set; }
    public FixedEntryStatus Status { get; set; } = FixedEntryStatus.Pending;
    public long? AmountMinorUnits { get; set; }
    public Guid? LinkedTransactionId { get; set; }
    public Transaction? LinkedTransaction { get; set; }
}

public class Reconciliation : AuditableEntity
{
    public DateOnly Date { get; set; }
    public long ExpectedDigitalMinorUnits { get; set; }
    public long ActualDigitalMinorUnits { get; set; }
    public long DriftMinorUnits { get; set; }
    public bool IsMonthClose { get; set; }
    public Guid? FciTransactionId { get; set; }
    public Transaction? FciTransaction { get; set; }

    public ICollection<ReconciliationItem> Items { get; set; } = [];
}

public class ReconciliationItem
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid ReconciliationId { get; set; }
    public Reconciliation? Reconciliation { get; set; }
    public Guid OriginId { get; set; }
    public Origin? Origin { get; set; }
    public long ActualAmountMinorUnits { get; set; }
}

public class ExchangeRateCache
{
    public ExchangeRateType RateType { get; set; }
    public decimal Buy { get; set; }
    public decimal Sell { get; set; }
    public string Source { get; set; } = "dolarapi.com";
    public DateTime FetchedAtUtc { get; set; }
    public DateTime ExpiresAtUtc { get; set; }
}
