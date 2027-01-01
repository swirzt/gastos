using System.Text.Json;

namespace Gastos.Application.Dtos;

public sealed record SyncMutationDto(
    string ClientMutationId,
    string EntityType,
    Guid EntityId,
    string Operation,
    JsonElement Payload,
    DateTime CreatedAtUtc);

public sealed record SyncPushRequest(List<SyncMutationDto> Mutations);

public sealed record SyncErrorDto(string ClientMutationId, string EntityType, Guid EntityId, string Error);

public sealed record SyncPushResponse(
    DateTime ServerTimeUtc,
    int AppliedCount,
    int SkippedCount,
    List<string> AppliedMutationIds,
    List<SyncErrorDto> Errors);

public sealed record SyncOriginDto(
    Guid Id,
    Guid UserId,
    string Name,
    string Kind,
    bool SupportsArs,
    bool SupportsUsd,
    bool IncludeInReconciliation,
    string Color,
    int SortOrder,
    bool Archived,
    DateTime CreatedAtUtc,
    DateTime UpdatedAtUtc,
    DateTime? DeletedAtUtc);

public sealed record SyncCategoryDto(
    Guid Id,
    Guid UserId,
    string Name,
    string DefaultFlow,
    string Color,
    string Icon,
    int SortOrder,
    bool Archived,
    DateTime CreatedAtUtc,
    DateTime UpdatedAtUtc,
    DateTime? DeletedAtUtc);

public sealed record SyncCreditCardStatementDatesDto(int ClosingDay, int DueDay);

public sealed record SyncCreditCardDto(
    Guid Id,
    Guid UserId,
    string Name,
    string Color,
    int ClosingDay,
    int DueDay,
    bool SupportsArs,
    bool SupportsUsd,
    bool Archived,
    DateTime CreatedAtUtc,
    DateTime UpdatedAtUtc,
    DateTime? DeletedAtUtc,
    Dictionary<string, SyncCreditCardStatementDatesDto>? StatementDateOverrides = null,
    decimal? ArsTaxRatePct = null);

public sealed record SyncTransactionDto(
    Guid Id,
    Guid UserId,
    string Date,
    string Type,
    string Description,
    Guid? CategoryId,
    Guid OriginId,
    Guid? DestinationOriginId,
    string Currency,
    long AmountMinorUnits,
    string? DestinationCurrency,
    long? DestinationAmountMinorUnits,
    Guid? GroupId,
    bool ExpectingReimbursement,
    string? Notes,
    DateTime CreatedAtUtc,
    DateTime UpdatedAtUtc,
    DateTime? DeletedAtUtc);

public sealed record SyncReconciliationItemDto(Guid OriginId, long ActualAmountMinorUnits);

public sealed record SyncReconciliationDto(
    Guid Id,
    Guid UserId,
    string Date,
    long ExpectedDigitalMinorUnits,
    long ActualDigitalMinorUnits,
    long DriftMinorUnits,
    bool IsMonthClose,
    Guid? FciTransactionId,
    List<SyncReconciliationItemDto> Items,
    DateTime CreatedAtUtc,
    DateTime UpdatedAtUtc,
    DateTime? DeletedAtUtc);

public sealed record SyncCardPurchaseDto(
    Guid Id,
    Guid UserId,
    Guid CreditCardId,
    string Description,
    Guid? CategoryId,
    string Currency,
    long TotalAmountMinorUnits,
    int InstallmentsCount,
    int FirstStatementYear,
    int FirstStatementMonth,
    bool IsReimbursable,
    Guid? GroupId,
    string? Notes,
    DateTime CreatedAtUtc,
    DateTime UpdatedAtUtc,
    DateTime? DeletedAtUtc);

public sealed record SyncCardInstallmentDto(
    Guid Id,
    Guid UserId,
    Guid PurchaseId,
    int StatementYear,
    int StatementMonth,
    int InstallmentNumber,
    long AmountMinorUnits,
    string Status,
    Guid? PaymentTransactionId,
    DateTime CreatedAtUtc,
    DateTime UpdatedAtUtc,
    DateTime? DeletedAtUtc);

public sealed record SyncCardStatementAdjustmentDto(
    Guid Id,
    Guid UserId,
    Guid CreditCardId,
    int StatementYear,
    int StatementMonth,
    string Kind,
    string Description,
    string Currency,
    long AmountMinorUnits,
    string Status,
    Guid? PaymentTransactionId,
    Guid? SourceAdjustmentId,
    string? Notes,
    DateTime CreatedAtUtc,
    DateTime UpdatedAtUtc,
    DateTime? DeletedAtUtc);

public sealed record SyncFixedGroupDto(
    Guid Id,
    Guid UserId,
    string Name,
    string Color,
    int SortOrder,
    DateTime CreatedAtUtc,
    DateTime UpdatedAtUtc,
    DateTime? DeletedAtUtc);

public sealed record SyncFixedExpenseDto(
    Guid Id,
    Guid UserId,
    string Name,
    Guid? GroupId,
    string Frequency,
    string Currency,
    string PaymentMode,
    Guid? DefaultCategoryId,
    Guid? DefaultOriginId,
    Guid? CreditCardId,
    int? DueDay,
    long? DefaultAmountMinorUnits,
    string? Notes,
    bool Active,
    DateTime CreatedAtUtc,
    DateTime UpdatedAtUtc,
    DateTime? DeletedAtUtc,
    int? StartYear = null,
    int? StartMonth = null,
    int? EndYear = null,
    int? EndMonth = null);

public sealed record SyncFixedEntryDto(
    Guid Id,
    Guid UserId,
    Guid FixedExpenseId,
    int Year,
    int Month,
    string Status,
    long? AmountMinorUnits,
    Guid? LinkedTransactionId,
    DateTime CreatedAtUtc,
    DateTime UpdatedAtUtc,
    DateTime? DeletedAtUtc);

public sealed record SyncExpenseGroupDto(
    Guid Id,
    Guid UserId,
    string Name,
    string Date,
    string Status,
    long? ExpectedReimbursementMinorUnits,
    string? Notes,
    DateTime CreatedAtUtc,
    DateTime UpdatedAtUtc,
    DateTime? DeletedAtUtc);

public sealed record SyncReimbursementLinkDto(
    Guid Id,
    Guid UserId,
    Guid ReimbursementTransactionId,
    Guid? TargetTransactionId,
    Guid? TargetCardInstallmentId,
    Guid? TargetGroupId,
    long AllocatedAmountMinorUnits,
    string? PersonName,
    DateTime CreatedAtUtc,
    DateTime UpdatedAtUtc,
    DateTime? DeletedAtUtc);

public sealed record SyncPullResponse(
    DateTime ServerTimeUtc,
    List<SyncOriginDto> Origins,
    List<SyncCategoryDto> Categories,
    List<SyncCreditCardDto> CreditCards,
    List<SyncTransactionDto> Transactions,
    List<SyncReconciliationDto> Reconciliations,
    List<SyncCardPurchaseDto> CardPurchases,
    List<SyncCardInstallmentDto> CardInstallments,
    List<SyncFixedGroupDto> FixedGroups,
    List<SyncFixedExpenseDto> FixedExpenses,
    List<SyncFixedEntryDto> FixedEntries,
    List<SyncExpenseGroupDto> ExpenseGroups,
    List<SyncReimbursementLinkDto> ReimbursementLinks,
    List<SyncCardStatementAdjustmentDto>? CardStatementAdjustments = null);
