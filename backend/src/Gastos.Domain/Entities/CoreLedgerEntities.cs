using Gastos.Domain.Common;
using Gastos.Domain.Enums;

namespace Gastos.Domain.Entities;

public class Origin : AuditableEntity
{
    public required string Name { get; set; }
    public OriginKind Kind { get; set; }
    public bool SupportsArs { get; set; } = true;
    /// <summary>
    /// USD siempre es digital/banco; nunca efectivo físico.
    /// </summary>
    public bool SupportsUsd { get; set; }
    public bool IncludeInReconciliation { get; set; }
    public string Color { get; set; } = "#23437D";
    public int SortOrder { get; set; }
    public bool Archived { get; set; }
}

public class Category : AuditableEntity
{
    public required string Name { get; set; }
    public CategoryFlow DefaultFlow { get; set; } = CategoryFlow.Out;
    public string Color { get; set; } = "#4357A6";
    public string Icon { get; set; } = "tag";
    public int SortOrder { get; set; }
    public bool Archived { get; set; }
}

public class Transaction : AuditableEntity
{
    public DateOnly Date { get; set; }
    public TransactionType Type { get; set; }
    public required string Description { get; set; }
    public Guid? CategoryId { get; set; }
    public Category? Category { get; set; }
    public Guid OriginId { get; set; }
    public Origin? Origin { get; set; }
    public Guid? DestinationOriginId { get; set; }
    public Origin? DestinationOrigin { get; set; }
    public CurrencyCode Currency { get; set; } = CurrencyCode.ARS;
    /// <summary>
    /// Monto almacenado en centavos (entero) para precisión financiera exacta.
    /// </summary>
    public long AmountMinorUnits { get; set; }
    public CurrencyCode? DestinationCurrency { get; set; }
    public long? DestinationAmountMinorUnits { get; set; }
    public Guid? GroupId { get; set; }
    public ExpenseGroup? Group { get; set; }
    public bool ExpectingReimbursement { get; set; }
    public string? Notes { get; set; }
}
