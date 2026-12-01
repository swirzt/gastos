using Gastos.Domain.Common;
using Gastos.Domain.Enums;

namespace Gastos.Domain.Entities;

public class ExpenseGroup : AuditableEntity
{
    public required string Name { get; set; }
    public DateOnly Date { get; set; }
    public ExpenseGroupStatus Status { get; set; } = ExpenseGroupStatus.Open;
    public long? ExpectedReimbursementMinorUnits { get; set; }
    public string? Notes { get; set; }

    public ICollection<Transaction> Transactions { get; set; } = [];
    public ICollection<ReimbursementLink> ReimbursementLinks { get; set; } = [];
}

public class ReimbursementLink : AuditableEntity
{
    public Guid ReimbursementTransactionId { get; set; }
    public Transaction? ReimbursementTransaction { get; set; }

    public Guid? TargetTransactionId { get; set; }
    public Transaction? TargetTransaction { get; set; }

    public Guid? TargetCardInstallmentId { get; set; }
    public CardInstallment? TargetCardInstallment { get; set; }

    public Guid? TargetGroupId { get; set; }
    public ExpenseGroup? TargetGroup { get; set; }

    public long AllocatedAmountMinorUnits { get; set; }
    public string? PersonName { get; set; }
}

public class CreditCard : AuditableEntity
{
    public required string Name { get; set; }
    public string Color { get; set; } = "#9E4735";
    public int ClosingDay { get; set; } = 28;
    public int DueDay { get; set; } = 10;
    public string? StatementDateOverridesJson { get; set; }
    public bool SupportsArs { get; set; } = true;
    public bool SupportsUsd { get; set; } = true;
    public bool Archived { get; set; }
}

public class CardPurchase : AuditableEntity
{
    public Guid CreditCardId { get; set; }
    public CreditCard? CreditCard { get; set; }
    public required string Description { get; set; }
    public Guid? CategoryId { get; set; }
    public Category? Category { get; set; }
    public CurrencyCode Currency { get; set; } = CurrencyCode.ARS;
    public long TotalAmountMinorUnits { get; set; }
    public int InstallmentsCount { get; set; } = 1;
    public int FirstStatementYear { get; set; }
    public int FirstStatementMonth { get; set; }
    public bool IsReimbursable { get; set; }
    public Guid? GroupId { get; set; }
    public ExpenseGroup? Group { get; set; }
    public string? Notes { get; set; }

    public ICollection<CardInstallment> Installments { get; set; } = [];
}

public class CardInstallment : AuditableEntity
{
    public Guid PurchaseId { get; set; }
    public CardPurchase? Purchase { get; set; }
    public int StatementYear { get; set; }
    public int StatementMonth { get; set; }
    public int InstallmentNumber { get; set; }
    public long AmountMinorUnits { get; set; }
    public CardInstallmentStatus Status { get; set; } = CardInstallmentStatus.Pending;
    public Guid? PaymentTransactionId { get; set; }
    public Transaction? PaymentTransaction { get; set; }
}
