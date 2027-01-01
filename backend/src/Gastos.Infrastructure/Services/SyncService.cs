using System.Globalization;
using System.Text.Json;
using Gastos.Application.Dtos;
using Gastos.Application.Interfaces;
using Gastos.Domain.Common;
using Gastos.Domain.Entities;
using Gastos.Domain.Enums;
using Gastos.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace Gastos.Infrastructure.Services;

public sealed class SyncService(GastosDbContext db) : ISyncService
{
    private static readonly JsonSerializerOptions JsonOpts = new()
    {
        PropertyNameCaseInsensitive = true,
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase
    };

    private static readonly Dictionary<string, int> EntityOrder = new(StringComparer.OrdinalIgnoreCase)
    {
        ["origin"] = 1,
        ["category"] = 2,
        ["creditCard"] = 3,
        ["fixedGroup"] = 4,
        ["expenseGroup"] = 5,
        ["transaction"] = 6,
        ["cardPurchase"] = 7,
        ["cardInstallment"] = 8,
        ["fixedExpense"] = 9,
        ["fixedEntry"] = 10,
        ["reconciliation"] = 11,
        ["reimbursementLink"] = 12,
        ["cardStatementAdjustment"] = 13
    };

    public async Task<SyncStatusDto> GetStatusAsync(Guid userId, CancellationToken ct = default)
    {
        var txCount = await db.Transactions.IgnoreQueryFilters()
            .CountAsync(x => x.UserId == userId && x.DeletedAtUtc == null, ct);
        var originCount = await db.Origins.IgnoreQueryFilters()
            .CountAsync(x => x.UserId == userId && x.DeletedAtUtc == null, ct);
        var categoryCount = await db.Categories.IgnoreQueryFilters()
            .CountAsync(x => x.UserId == userId && x.DeletedAtUtc == null, ct);
        var lastTx = await db.Transactions.IgnoreQueryFilters()
            .Where(x => x.UserId == userId)
            .MaxAsync(x => (DateTime?)x.UpdatedAtUtc, ct);

        return new SyncStatusDto(DateTime.UtcNow, txCount, originCount, categoryCount, lastTx);
    }

    public async Task<SyncPushResponse> PushAsync(Guid userId, SyncPushRequest request, CancellationToken ct = default)
    {
        var appliedIds = new List<string>();
        var errors = new List<SyncErrorDto>();
        var appliedCount = 0;
        var skippedCount = 0;

        if (request.Mutations is null || request.Mutations.Count == 0)
        {
            return new SyncPushResponse(DateTime.UtcNow, 0, 0, appliedIds, errors);
        }

        // Pre-cargar mutaciones ya aplicadas para idempotencia rápida
        var incomingIds = request.Mutations
            .Select(m => m.ClientMutationId)
            .Where(id => !string.IsNullOrWhiteSpace(id))
            .Distinct()
            .ToList();

        var alreadyApplied = await db.SyncMutationLogs
            .Where(l => l.UserId == userId && incomingIds.Contains(l.ClientMutationId))
            .Select(l => l.ClientMutationId)
            .ToHashSetAsync(ct);

        // Orden topológico para respetar FKs de PostgreSQL (Orígenes/Categorías antes que Transacciones, etc.)
        var ordered = request.Mutations
            .OrderBy(m => EntityOrder.TryGetValue(m.EntityType, out var ord) ? ord : 99)
            .ThenBy(m => m.CreatedAtUtc)
            .ToList();

        foreach (var mutation in ordered)
        {
            if (string.IsNullOrWhiteSpace(mutation.ClientMutationId))
            {
                errors.Add(new SyncErrorDto("", mutation.EntityType, mutation.EntityId, "ClientMutationId vacío."));
                continue;
            }

            if (alreadyApplied.Contains(mutation.ClientMutationId))
            {
                skippedCount++;
                appliedIds.Add(mutation.ClientMutationId);
                continue;
            }

            try
            {
                await ApplyMutationAsync(userId, mutation, ct);

                db.SyncMutationLogs.Add(new SyncMutationLog
                {
                    Id = Guid.NewGuid(),
                    UserId = userId,
                    ClientMutationId = mutation.ClientMutationId,
                    EntityType = mutation.EntityType,
                    EntityId = mutation.EntityId,
                    AppliedAtUtc = DateTime.UtcNow
                });

                await db.SaveChangesAsync(ct);
                alreadyApplied.Add(mutation.ClientMutationId);
                appliedIds.Add(mutation.ClientMutationId);
                appliedCount++;
            }
            catch (Exception ex)
            {
                db.ChangeTracker.Clear();
                errors.Add(new SyncErrorDto(
                    mutation.ClientMutationId,
                    mutation.EntityType,
                    mutation.EntityId,
                    ex.InnerException?.Message ?? ex.Message));
            }
        }

        return new SyncPushResponse(DateTime.UtcNow, appliedCount, skippedCount, appliedIds, errors);
    }

    public async Task<SyncPullResponse> PullAsync(Guid userId, DateTime? sinceUtc, CancellationToken ct = default)
    {
        var since = sinceUtc.HasValue ? DateTime.SpecifyKind(sinceUtc.Value, DateTimeKind.Utc) : (DateTime?)null;

        IQueryable<T> Filter<T>(DbSet<T> set) where T : AuditableEntity
        {
            var q = set.IgnoreQueryFilters().AsNoTracking().Where(x => x.UserId == userId);
            if (since.HasValue) q = q.Where(x => x.UpdatedAtUtc > since.Value);
            return q;
        }

        var origins = (await Filter(db.Origins).ToListAsync(ct))
            .Select(x => new SyncOriginDto(
                x.Id, x.UserId, x.Name, ToOriginKindStr(x.Kind), x.SupportsArs, x.SupportsUsd,
                x.IncludeInReconciliation, x.Color, x.SortOrder, x.Archived,
                x.CreatedAtUtc, x.UpdatedAtUtc, x.DeletedAtUtc))
            .ToList();

        var categories = (await Filter(db.Categories).ToListAsync(ct))
            .Select(x => new SyncCategoryDto(
                x.Id, x.UserId, x.Name, ToCategoryFlowStr(x.DefaultFlow), x.Color, x.Icon,
                x.SortOrder, x.Archived, x.CreatedAtUtc, x.UpdatedAtUtc, x.DeletedAtUtc))
            .ToList();

        var creditCards = (await Filter(db.CreditCards).ToListAsync(ct))
            .Select(x => new SyncCreditCardDto(
                x.Id, x.UserId, x.Name, x.Color, x.ClosingDay, x.DueDay,
                x.SupportsArs, x.SupportsUsd, x.Archived,
                x.CreatedAtUtc, x.UpdatedAtUtc, x.DeletedAtUtc,
                DeserializeStatementOverrides(x.StatementDateOverridesJson),
                x.ArsTaxRatePct))
            .ToList();

        var transactions = (await Filter(db.Transactions).ToListAsync(ct))
            .Select(x => new SyncTransactionDto(
                x.Id, x.UserId, x.Date.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
                ToTxTypeStr(x.Type), x.Description, x.CategoryId, x.OriginId, x.DestinationOriginId,
                x.Currency.ToString(), x.AmountMinorUnits, x.DestinationCurrency?.ToString(),
                x.DestinationAmountMinorUnits, x.GroupId, x.ExpectingReimbursement, x.Notes,
                x.CreatedAtUtc, x.UpdatedAtUtc, x.DeletedAtUtc))
            .ToList();

        var reconciliations = (await Filter(db.Reconciliations).Include(r => r.Items).ToListAsync(ct))
            .Select(x => new SyncReconciliationDto(
                x.Id, x.UserId, x.Date.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
                x.ExpectedDigitalMinorUnits, x.ActualDigitalMinorUnits, x.DriftMinorUnits,
                x.IsMonthClose, x.FciTransactionId,
                x.Items.Select(i => new SyncReconciliationItemDto(i.OriginId, i.ActualAmountMinorUnits)).ToList(),
                x.CreatedAtUtc, x.UpdatedAtUtc, x.DeletedAtUtc))
            .ToList();

        var cardPurchases = (await Filter(db.CardPurchases).ToListAsync(ct))
            .Select(x => new SyncCardPurchaseDto(
                x.Id, x.UserId, x.CreditCardId, x.Description, x.CategoryId,
                x.Currency.ToString(), x.TotalAmountMinorUnits, x.InstallmentsCount,
                x.FirstStatementYear, x.FirstStatementMonth, x.IsReimbursable, x.GroupId, x.Notes,
                x.CreatedAtUtc, x.UpdatedAtUtc, x.DeletedAtUtc))
            .ToList();

        var cardInstallments = (await Filter(db.CardInstallments).ToListAsync(ct))
            .Select(x => new SyncCardInstallmentDto(
                x.Id, x.UserId, x.PurchaseId, x.StatementYear, x.StatementMonth,
                x.InstallmentNumber, x.AmountMinorUnits,
                x.Status == CardInstallmentStatus.Paid ? "paid" : "pending",
                x.PaymentTransactionId, x.CreatedAtUtc, x.UpdatedAtUtc, x.DeletedAtUtc))
            .ToList();

        var fixedGroups = (await Filter(db.FixedGroups).ToListAsync(ct))
            .Select(x => new SyncFixedGroupDto(
                x.Id, x.UserId, x.Name, x.Color, x.SortOrder,
                x.CreatedAtUtc, x.UpdatedAtUtc, x.DeletedAtUtc))
            .ToList();

        var fixedExpenses = (await Filter(db.FixedExpenses).ToListAsync(ct))
            .Select(x => new SyncFixedExpenseDto(
                x.Id, x.UserId, x.Name, x.GroupId,
                x.Frequency == FixedFrequency.Annual ? "annual" : "monthly",
                x.Currency.ToString(),
                x.PaymentMode == FixedPaymentMode.CreditCard ? "credit_card" : "direct",
                x.DefaultCategoryId, x.DefaultOriginId, x.CreditCardId, x.DueDay,
                x.DefaultAmountMinorUnits, x.Notes, x.Active,
                x.CreatedAtUtc, x.UpdatedAtUtc, x.DeletedAtUtc,
                x.StartYear, x.StartMonth, x.EndYear, x.EndMonth))
            .ToList();

        var fixedEntries = (await Filter(db.FixedEntries).ToListAsync(ct))
            .Select(x => new SyncFixedEntryDto(
                x.Id, x.UserId, x.FixedExpenseId, x.Year, x.Month,
                ToFixedEntryStatusStr(x.Status), x.AmountMinorUnits, x.LinkedTransactionId,
                x.CreatedAtUtc, x.UpdatedAtUtc, x.DeletedAtUtc))
            .ToList();

        var expenseGroups = (await Filter(db.ExpenseGroups).ToListAsync(ct))
            .Select(x => new SyncExpenseGroupDto(
                x.Id, x.UserId, x.Name, x.Date.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
                x.Status == ExpenseGroupStatus.Settled ? "settled" : "open",
                x.ExpectedReimbursementMinorUnits, x.Notes,
                x.CreatedAtUtc, x.UpdatedAtUtc, x.DeletedAtUtc))
            .ToList();

        var reimbursementLinks = (await Filter(db.ReimbursementLinks).ToListAsync(ct))
            .Select(x => new SyncReimbursementLinkDto(
                x.Id, x.UserId, x.ReimbursementTransactionId, x.TargetTransactionId,
                x.TargetCardInstallmentId, x.TargetGroupId, x.AllocatedAmountMinorUnits, x.PersonName,
                x.CreatedAtUtc, x.UpdatedAtUtc, x.DeletedAtUtc))
            .ToList();

        var cardStatementAdjustments = (await Filter(db.CardStatementAdjustments).ToListAsync(ct))
            .Select(x => new SyncCardStatementAdjustmentDto(
                x.Id, x.UserId, x.CreditCardId, x.StatementYear, x.StatementMonth,
                ToAdjustmentKindStr(x.Kind), x.Description, x.Currency.ToString(),
                x.AmountMinorUnits,
                x.Status == CardStatementAdjustmentStatus.Paid ? "paid" : "pending",
                x.PaymentTransactionId, x.SourceAdjustmentId, x.Notes,
                x.CreatedAtUtc, x.UpdatedAtUtc, x.DeletedAtUtc))
            .ToList();

        return new SyncPullResponse(
            DateTime.UtcNow,
            origins,
            categories,
            creditCards,
            transactions,
            reconciliations,
            cardPurchases,
            cardInstallments,
            fixedGroups,
            fixedExpenses,
            fixedEntries,
            expenseGroups,
            reimbursementLinks,
            cardStatementAdjustments);
    }

    private async Task ApplyMutationAsync(Guid userId, SyncMutationDto m, CancellationToken ct)
    {
        switch (m.EntityType)
        {
            case "origin":
                await UpsertOriginAsync(userId, Deserialize<SyncOriginDto>(m.Payload), ct);
                break;
            case "category":
                await UpsertCategoryAsync(userId, Deserialize<SyncCategoryDto>(m.Payload), ct);
                break;
            case "creditCard":
                await UpsertCreditCardAsync(userId, Deserialize<SyncCreditCardDto>(m.Payload), ct);
                break;
            case "transaction":
                await UpsertTransactionAsync(userId, Deserialize<SyncTransactionDto>(m.Payload), ct);
                break;
            case "reconciliation":
                await UpsertReconciliationAsync(userId, Deserialize<SyncReconciliationDto>(m.Payload), ct);
                break;
            case "cardPurchase":
                await UpsertCardPurchaseAsync(userId, Deserialize<SyncCardPurchaseDto>(m.Payload), ct);
                break;
            case "cardInstallment":
                await UpsertCardInstallmentAsync(userId, Deserialize<SyncCardInstallmentDto>(m.Payload), ct);
                break;
            case "fixedGroup":
                await UpsertFixedGroupAsync(userId, Deserialize<SyncFixedGroupDto>(m.Payload), ct);
                break;
            case "fixedExpense":
                await UpsertFixedExpenseAsync(userId, Deserialize<SyncFixedExpenseDto>(m.Payload), ct);
                break;
            case "fixedEntry":
                await UpsertFixedEntryAsync(userId, Deserialize<SyncFixedEntryDto>(m.Payload), ct);
                break;
            case "expenseGroup":
                await UpsertExpenseGroupAsync(userId, Deserialize<SyncExpenseGroupDto>(m.Payload), ct);
                break;
            case "reimbursementLink":
                await UpsertReimbursementLinkAsync(userId, Deserialize<SyncReimbursementLinkDto>(m.Payload), ct);
                break;
            case "cardStatementAdjustment":
                await UpsertCardStatementAdjustmentAsync(userId, Deserialize<SyncCardStatementAdjustmentDto>(m.Payload), ct);
                break;
            default:
                throw new InvalidOperationException($"Tipo de entidad no soportado: {m.EntityType}");
        }
    }

    private static T Deserialize<T>(JsonElement payload) =>
        payload.Deserialize<T>(JsonOpts) ?? throw new InvalidOperationException($"Payload inválido para {typeof(T).Name}");

    private static Dictionary<string, SyncCreditCardStatementDatesDto>? DeserializeStatementOverrides(string? json)
    {
        if (string.IsNullOrWhiteSpace(json)) return null;
        try
        {
            var dict = JsonSerializer.Deserialize<Dictionary<string, SyncCreditCardStatementDatesDto>>(json, JsonOpts);
            return dict is { Count: > 0 } ? dict : null;
        }
        catch
        {
            return null;
        }
    }

    private static bool ShouldSkipLww(AuditableEntity? existing, DateTime incomingUpdatedUtc) =>
        existing is not null && existing.UpdatedAtUtc > EnsureUtc(incomingUpdatedUtc);

    private static DateTime EnsureUtc(DateTime dt) =>
        dt.Kind == DateTimeKind.Utc ? dt : DateTime.SpecifyKind(dt, DateTimeKind.Utc);

    private static DateOnly ParseDate(string iso) =>
        DateOnly.ParseExact(iso[..10], "yyyy-MM-dd", CultureInfo.InvariantCulture);

    private async Task UpsertOriginAsync(Guid userId, SyncOriginDto dto, CancellationToken ct)
    {
        var existing = await db.Origins.IgnoreQueryFilters().FirstOrDefaultAsync(x => x.Id == dto.Id, ct);
        if (existing is not null && existing.UserId != userId) throw new UnauthorizedAccessException();
        if (ShouldSkipLww(existing, dto.UpdatedAtUtc)) return;

        var entity = existing ?? new Origin { Id = dto.Id, UserId = userId, Name = dto.Name };
        entity.Name = dto.Name;
        entity.Kind = ParseOriginKind(dto.Kind);
        entity.SupportsArs = dto.SupportsArs;
        entity.SupportsUsd = entity.Kind == OriginKind.Cash ? false : dto.SupportsUsd;
        entity.IncludeInReconciliation = entity.Kind == OriginKind.Cash ? false : dto.IncludeInReconciliation;
        entity.Color = dto.Color;
        entity.SortOrder = dto.SortOrder;
        entity.Archived = dto.Archived;
        entity.CreatedAtUtc = EnsureUtc(dto.CreatedAtUtc);
        entity.UpdatedAtUtc = EnsureUtc(dto.UpdatedAtUtc);
        entity.DeletedAtUtc = dto.DeletedAtUtc.HasValue ? EnsureUtc(dto.DeletedAtUtc.Value) : null;
        if (existing is null) db.Origins.Add(entity);
    }

    private async Task UpsertCategoryAsync(Guid userId, SyncCategoryDto dto, CancellationToken ct)
    {
        var existing = await db.Categories.IgnoreQueryFilters().FirstOrDefaultAsync(x => x.Id == dto.Id, ct);
        if (existing is not null && existing.UserId != userId) throw new UnauthorizedAccessException();
        if (ShouldSkipLww(existing, dto.UpdatedAtUtc)) return;

        var entity = existing ?? new Category { Id = dto.Id, UserId = userId, Name = dto.Name };
        entity.Name = dto.Name;
        entity.DefaultFlow = ParseCategoryFlow(dto.DefaultFlow);
        entity.Color = dto.Color;
        entity.Icon = dto.Icon;
        entity.SortOrder = dto.SortOrder;
        entity.Archived = dto.Archived;
        entity.CreatedAtUtc = EnsureUtc(dto.CreatedAtUtc);
        entity.UpdatedAtUtc = EnsureUtc(dto.UpdatedAtUtc);
        entity.DeletedAtUtc = dto.DeletedAtUtc.HasValue ? EnsureUtc(dto.DeletedAtUtc.Value) : null;
        if (existing is null) db.Categories.Add(entity);
    }

    private async Task UpsertCreditCardAsync(Guid userId, SyncCreditCardDto dto, CancellationToken ct)
    {
        var existing = await db.CreditCards.IgnoreQueryFilters().FirstOrDefaultAsync(x => x.Id == dto.Id, ct);
        if (existing is not null && existing.UserId != userId) throw new UnauthorizedAccessException();
        if (ShouldSkipLww(existing, dto.UpdatedAtUtc)) return;

        var entity = existing ?? new CreditCard { Id = dto.Id, UserId = userId, Name = dto.Name };
        entity.Name = dto.Name;
        entity.Color = dto.Color;
        entity.ClosingDay = dto.ClosingDay;
        entity.DueDay = dto.DueDay;
        entity.StatementDateOverridesJson = dto.StatementDateOverrides is { Count: > 0 }
            ? JsonSerializer.Serialize(dto.StatementDateOverrides, JsonOpts)
            : null;
        if (dto.ArsTaxRatePct.HasValue)
        {
            entity.ArsTaxRatePct = Math.Clamp(dto.ArsTaxRatePct.Value, 0m, 100m);
        }
        entity.SupportsArs = dto.SupportsArs;
        entity.SupportsUsd = dto.SupportsUsd;
        entity.Archived = dto.Archived;
        entity.CreatedAtUtc = EnsureUtc(dto.CreatedAtUtc);
        entity.UpdatedAtUtc = EnsureUtc(dto.UpdatedAtUtc);
        entity.DeletedAtUtc = dto.DeletedAtUtc.HasValue ? EnsureUtc(dto.DeletedAtUtc.Value) : null;
        if (existing is null) db.CreditCards.Add(entity);
    }

    private async Task UpsertTransactionAsync(Guid userId, SyncTransactionDto dto, CancellationToken ct)
    {
        var existing = await db.Transactions.IgnoreQueryFilters().FirstOrDefaultAsync(x => x.Id == dto.Id, ct);
        if (existing is not null && existing.UserId != userId) throw new UnauthorizedAccessException();
        if (ShouldSkipLww(existing, dto.UpdatedAtUtc)) return;

        var entity = existing ?? new Transaction { Id = dto.Id, UserId = userId, Description = dto.Description };
        entity.Date = ParseDate(dto.Date);
        entity.Type = ParseTxType(dto.Type);
        entity.Description = dto.Description;
        entity.CategoryId = dto.CategoryId;
        entity.OriginId = dto.OriginId;
        entity.DestinationOriginId = dto.DestinationOriginId;
        entity.Currency = ParseCurrency(dto.Currency);
        entity.AmountMinorUnits = dto.AmountMinorUnits;
        entity.DestinationCurrency = dto.DestinationCurrency is not null ? ParseCurrency(dto.DestinationCurrency) : null;
        entity.DestinationAmountMinorUnits = dto.DestinationAmountMinorUnits;
        entity.GroupId = dto.GroupId;
        entity.ExpectingReimbursement = dto.ExpectingReimbursement;
        entity.Notes = dto.Notes;
        entity.CreatedAtUtc = EnsureUtc(dto.CreatedAtUtc);
        entity.UpdatedAtUtc = EnsureUtc(dto.UpdatedAtUtc);
        entity.DeletedAtUtc = dto.DeletedAtUtc.HasValue ? EnsureUtc(dto.DeletedAtUtc.Value) : null;
        if (existing is null) db.Transactions.Add(entity);
    }

    private async Task UpsertReconciliationAsync(Guid userId, SyncReconciliationDto dto, CancellationToken ct)
    {
        var existing = await db.Reconciliations.IgnoreQueryFilters()
            .Include(r => r.Items)
            .FirstOrDefaultAsync(x => x.Id == dto.Id, ct);
        if (existing is not null && existing.UserId != userId) throw new UnauthorizedAccessException();
        if (ShouldSkipLww(existing, dto.UpdatedAtUtc)) return;

        var entity = existing ?? new Reconciliation { Id = dto.Id, UserId = userId };
        entity.Date = ParseDate(dto.Date);
        entity.ExpectedDigitalMinorUnits = dto.ExpectedDigitalMinorUnits;
        entity.ActualDigitalMinorUnits = dto.ActualDigitalMinorUnits;
        entity.DriftMinorUnits = dto.DriftMinorUnits;
        entity.IsMonthClose = dto.IsMonthClose;
        entity.FciTransactionId = dto.FciTransactionId;
        entity.CreatedAtUtc = EnsureUtc(dto.CreatedAtUtc);
        entity.UpdatedAtUtc = EnsureUtc(dto.UpdatedAtUtc);
        entity.DeletedAtUtc = dto.DeletedAtUtc.HasValue ? EnsureUtc(dto.DeletedAtUtc.Value) : null;

        if (existing is not null && existing.Items.Count > 0)
        {
            db.ReconciliationItems.RemoveRange(existing.Items);
        }
        entity.Items = (dto.Items ?? []).Select(i => new ReconciliationItem
        {
            Id = Guid.NewGuid(),
            ReconciliationId = entity.Id,
            OriginId = i.OriginId,
            ActualAmountMinorUnits = i.ActualAmountMinorUnits
        }).ToList();

        if (existing is null) db.Reconciliations.Add(entity);
    }

    private async Task UpsertCardPurchaseAsync(Guid userId, SyncCardPurchaseDto dto, CancellationToken ct)
    {
        var existing = await db.CardPurchases.IgnoreQueryFilters().FirstOrDefaultAsync(x => x.Id == dto.Id, ct);
        if (existing is not null && existing.UserId != userId) throw new UnauthorizedAccessException();
        if (ShouldSkipLww(existing, dto.UpdatedAtUtc)) return;

        var entity = existing ?? new CardPurchase { Id = dto.Id, UserId = userId, Description = dto.Description };
        entity.CreditCardId = dto.CreditCardId;
        entity.Description = dto.Description;
        entity.CategoryId = dto.CategoryId;
        entity.Currency = ParseCurrency(dto.Currency);
        entity.TotalAmountMinorUnits = dto.TotalAmountMinorUnits;
        entity.InstallmentsCount = dto.InstallmentsCount;
        entity.FirstStatementYear = dto.FirstStatementYear;
        entity.FirstStatementMonth = dto.FirstStatementMonth;
        entity.IsReimbursable = dto.IsReimbursable;
        entity.GroupId = dto.GroupId;
        entity.Notes = dto.Notes;
        entity.CreatedAtUtc = EnsureUtc(dto.CreatedAtUtc);
        entity.UpdatedAtUtc = EnsureUtc(dto.UpdatedAtUtc);
        entity.DeletedAtUtc = dto.DeletedAtUtc.HasValue ? EnsureUtc(dto.DeletedAtUtc.Value) : null;
        if (existing is null) db.CardPurchases.Add(entity);
    }

    private async Task UpsertCardInstallmentAsync(Guid userId, SyncCardInstallmentDto dto, CancellationToken ct)
    {
        var existing = await db.CardInstallments.IgnoreQueryFilters().FirstOrDefaultAsync(x => x.Id == dto.Id, ct);
        if (existing is not null && existing.UserId != userId) throw new UnauthorizedAccessException();
        if (ShouldSkipLww(existing, dto.UpdatedAtUtc)) return;

        var entity = existing ?? new CardInstallment { Id = dto.Id, UserId = userId };
        entity.PurchaseId = dto.PurchaseId;
        entity.StatementYear = dto.StatementYear;
        entity.StatementMonth = dto.StatementMonth;
        entity.InstallmentNumber = dto.InstallmentNumber;
        entity.AmountMinorUnits = dto.AmountMinorUnits;
        entity.Status = string.Equals(dto.Status, "paid", StringComparison.OrdinalIgnoreCase)
            ? CardInstallmentStatus.Paid
            : CardInstallmentStatus.Pending;
        entity.PaymentTransactionId = dto.PaymentTransactionId;
        entity.CreatedAtUtc = EnsureUtc(dto.CreatedAtUtc);
        entity.UpdatedAtUtc = EnsureUtc(dto.UpdatedAtUtc);
        entity.DeletedAtUtc = dto.DeletedAtUtc.HasValue ? EnsureUtc(dto.DeletedAtUtc.Value) : null;
        if (existing is null) db.CardInstallments.Add(entity);
    }

    private async Task UpsertFixedGroupAsync(Guid userId, SyncFixedGroupDto dto, CancellationToken ct)
    {
        var existing = await db.FixedGroups.IgnoreQueryFilters().FirstOrDefaultAsync(x => x.Id == dto.Id, ct);
        if (existing is not null && existing.UserId != userId) throw new UnauthorizedAccessException();
        if (ShouldSkipLww(existing, dto.UpdatedAtUtc)) return;

        var entity = existing ?? new FixedGroup { Id = dto.Id, UserId = userId, Name = dto.Name };
        entity.Name = dto.Name;
        entity.Color = dto.Color;
        entity.SortOrder = dto.SortOrder;
        entity.CreatedAtUtc = EnsureUtc(dto.CreatedAtUtc);
        entity.UpdatedAtUtc = EnsureUtc(dto.UpdatedAtUtc);
        entity.DeletedAtUtc = dto.DeletedAtUtc.HasValue ? EnsureUtc(dto.DeletedAtUtc.Value) : null;
        if (existing is null) db.FixedGroups.Add(entity);
    }

    private async Task UpsertFixedExpenseAsync(Guid userId, SyncFixedExpenseDto dto, CancellationToken ct)
    {
        var existing = await db.FixedExpenses.IgnoreQueryFilters().FirstOrDefaultAsync(x => x.Id == dto.Id, ct);
        if (existing is not null && existing.UserId != userId) throw new UnauthorizedAccessException();
        if (ShouldSkipLww(existing, dto.UpdatedAtUtc)) return;

        var entity = existing ?? new FixedExpense { Id = dto.Id, UserId = userId, Name = dto.Name };
        entity.Name = dto.Name;
        entity.GroupId = dto.GroupId;
        entity.Frequency = string.Equals(dto.Frequency, "annual", StringComparison.OrdinalIgnoreCase)
            ? FixedFrequency.Annual
            : FixedFrequency.Monthly;
        entity.Currency = ParseCurrency(dto.Currency);
        entity.PaymentMode = string.Equals(dto.PaymentMode, "credit_card", StringComparison.OrdinalIgnoreCase)
            ? FixedPaymentMode.CreditCard
            : FixedPaymentMode.Direct;
        entity.DefaultCategoryId = dto.DefaultCategoryId;
        entity.DefaultOriginId = dto.DefaultOriginId;
        entity.CreditCardId = dto.CreditCardId;
        entity.DueDay = dto.DueDay;
        entity.DefaultAmountMinorUnits = dto.DefaultAmountMinorUnits;
        var isAnnual = entity.Frequency == FixedFrequency.Annual;
        entity.StartYear = dto.StartYear is >= 1900 and <= 2200 ? dto.StartYear : null;
        entity.StartMonth = !isAnnual && entity.StartYear.HasValue && dto.StartMonth is >= 1 and <= 12
            ? dto.StartMonth
            : null;
        entity.EndYear = dto.EndYear is >= 1900 and <= 2200 ? dto.EndYear : null;
        entity.EndMonth = !isAnnual && entity.EndYear.HasValue && dto.EndMonth is >= 1 and <= 12
            ? dto.EndMonth
            : null;
        entity.Notes = dto.Notes;
        entity.Active = dto.Active;
        entity.CreatedAtUtc = EnsureUtc(dto.CreatedAtUtc);
        entity.UpdatedAtUtc = EnsureUtc(dto.UpdatedAtUtc);
        entity.DeletedAtUtc = dto.DeletedAtUtc.HasValue ? EnsureUtc(dto.DeletedAtUtc.Value) : null;
        if (existing is null) db.FixedExpenses.Add(entity);
    }

    private async Task UpsertFixedEntryAsync(Guid userId, SyncFixedEntryDto dto, CancellationToken ct)
    {
        var existing = await db.FixedEntries.IgnoreQueryFilters()
            .FirstOrDefaultAsync(x =>
                x.Id == dto.Id ||
                (x.UserId == userId && x.FixedExpenseId == dto.FixedExpenseId && x.Year == dto.Year && x.Month == dto.Month),
                ct);
        if (existing is not null && existing.UserId != userId) throw new UnauthorizedAccessException();
        if (ShouldSkipLww(existing, dto.UpdatedAtUtc)) return;

        var entity = existing ?? new FixedEntry { Id = dto.Id, UserId = userId };
        entity.FixedExpenseId = dto.FixedExpenseId;
        entity.Year = dto.Year;
        entity.Month = dto.Month;
        entity.Status = ParseFixedEntryStatus(dto.Status);
        entity.AmountMinorUnits = dto.AmountMinorUnits;
        entity.LinkedTransactionId = dto.LinkedTransactionId;
        entity.CreatedAtUtc = EnsureUtc(dto.CreatedAtUtc);
        entity.UpdatedAtUtc = EnsureUtc(dto.UpdatedAtUtc);
        entity.DeletedAtUtc = dto.DeletedAtUtc.HasValue ? EnsureUtc(dto.DeletedAtUtc.Value) : null;
        if (existing is null) db.FixedEntries.Add(entity);
    }

    private async Task UpsertExpenseGroupAsync(Guid userId, SyncExpenseGroupDto dto, CancellationToken ct)
    {
        var existing = await db.ExpenseGroups.IgnoreQueryFilters().FirstOrDefaultAsync(x => x.Id == dto.Id, ct);
        if (existing is not null && existing.UserId != userId) throw new UnauthorizedAccessException();
        if (ShouldSkipLww(existing, dto.UpdatedAtUtc)) return;

        var entity = existing ?? new ExpenseGroup { Id = dto.Id, UserId = userId, Name = dto.Name };
        entity.Name = dto.Name;
        entity.Date = ParseDate(dto.Date);
        entity.Status = string.Equals(dto.Status, "settled", StringComparison.OrdinalIgnoreCase)
            ? ExpenseGroupStatus.Settled
            : ExpenseGroupStatus.Open;
        entity.ExpectedReimbursementMinorUnits = dto.ExpectedReimbursementMinorUnits;
        entity.Notes = dto.Notes;
        entity.CreatedAtUtc = EnsureUtc(dto.CreatedAtUtc);
        entity.UpdatedAtUtc = EnsureUtc(dto.UpdatedAtUtc);
        entity.DeletedAtUtc = dto.DeletedAtUtc.HasValue ? EnsureUtc(dto.DeletedAtUtc.Value) : null;
        if (existing is null) db.ExpenseGroups.Add(entity);
    }

    private async Task UpsertReimbursementLinkAsync(Guid userId, SyncReimbursementLinkDto dto, CancellationToken ct)
    {
        var existing = await db.ReimbursementLinks.IgnoreQueryFilters().FirstOrDefaultAsync(x => x.Id == dto.Id, ct);
        if (existing is not null && existing.UserId != userId) throw new UnauthorizedAccessException();
        if (ShouldSkipLww(existing, dto.UpdatedAtUtc)) return;

        var entity = existing ?? new ReimbursementLink { Id = dto.Id, UserId = userId };
        entity.ReimbursementTransactionId = dto.ReimbursementTransactionId;
        entity.TargetTransactionId = dto.TargetTransactionId;
        entity.TargetCardInstallmentId = dto.TargetCardInstallmentId;
        entity.TargetGroupId = dto.TargetGroupId;
        entity.AllocatedAmountMinorUnits = dto.AllocatedAmountMinorUnits;
        entity.PersonName = dto.PersonName;
        entity.CreatedAtUtc = EnsureUtc(dto.CreatedAtUtc);
        entity.UpdatedAtUtc = EnsureUtc(dto.UpdatedAtUtc);
        entity.DeletedAtUtc = dto.DeletedAtUtc.HasValue ? EnsureUtc(dto.DeletedAtUtc.Value) : null;
        if (existing is null) db.ReimbursementLinks.Add(entity);
    }

    private async Task UpsertCardStatementAdjustmentAsync(Guid userId, SyncCardStatementAdjustmentDto dto, CancellationToken ct)
    {
        var existing = await db.CardStatementAdjustments.IgnoreQueryFilters().FirstOrDefaultAsync(x => x.Id == dto.Id, ct);
        if (existing is not null && existing.UserId != userId) throw new UnauthorizedAccessException();
        if (ShouldSkipLww(existing, dto.UpdatedAtUtc)) return;

        var entity = existing ?? new CardStatementAdjustment { Id = dto.Id, UserId = userId, Description = dto.Description };
        entity.CreditCardId = dto.CreditCardId;
        entity.StatementYear = dto.StatementYear;
        entity.StatementMonth = dto.StatementMonth;
        entity.Kind = ParseAdjustmentKind(dto.Kind);
        entity.Description = dto.Description;
        entity.Currency = ParseCurrency(dto.Currency);
        entity.AmountMinorUnits = dto.AmountMinorUnits;
        entity.Status = string.Equals(dto.Status, "paid", StringComparison.OrdinalIgnoreCase)
            ? CardStatementAdjustmentStatus.Paid
            : CardStatementAdjustmentStatus.Pending;
        entity.PaymentTransactionId = dto.PaymentTransactionId;
        entity.SourceAdjustmentId = dto.SourceAdjustmentId;
        entity.Notes = dto.Notes;
        entity.CreatedAtUtc = EnsureUtc(dto.CreatedAtUtc);
        entity.UpdatedAtUtc = EnsureUtc(dto.UpdatedAtUtc);
        entity.DeletedAtUtc = dto.DeletedAtUtc.HasValue ? EnsureUtc(dto.DeletedAtUtc.Value) : null;
        if (existing is null) db.CardStatementAdjustments.Add(entity);
    }

    private static OriginKind ParseOriginKind(string val) => val.ToLowerInvariant() switch
    {
        "cash" => OriginKind.Cash,
        "bank" => OriginKind.Bank,
        _ => OriginKind.Digital
    };

    private static string ToOriginKindStr(OriginKind kind) => kind switch
    {
        OriginKind.Cash => "cash",
        OriginKind.Bank => "bank",
        _ => "digital"
    };

    private static CategoryFlow ParseCategoryFlow(string val) => val.ToLowerInvariant() switch
    {
        "in" => CategoryFlow.In,
        "both" => CategoryFlow.Both,
        _ => CategoryFlow.Out
    };

    private static string ToCategoryFlowStr(CategoryFlow flow) => flow switch
    {
        CategoryFlow.In => "in",
        CategoryFlow.Both => "both",
        _ => "out"
    };

    private static TransactionType ParseTxType(string val) => val.ToLowerInvariant() switch
    {
        "in" => TransactionType.In,
        "transfer" => TransactionType.Transfer,
        "exchange" => TransactionType.Exchange,
        _ => TransactionType.Out
    };

    private static string ToTxTypeStr(TransactionType type) => type switch
    {
        TransactionType.In => "in",
        TransactionType.Transfer => "transfer",
        TransactionType.Exchange => "exchange",
        _ => "out"
    };

    private static CurrencyCode ParseCurrency(string val) =>
        string.Equals(val, "USD", StringComparison.OrdinalIgnoreCase) ? CurrencyCode.USD : CurrencyCode.ARS;

    private static FixedEntryStatus ParseFixedEntryStatus(string val) => val.ToLowerInvariant() switch
    {
        "paid" => FixedEntryStatus.Paid,
        "na" or "notapplicable" => FixedEntryStatus.NotApplicable,
        "deferred" => FixedEntryStatus.Deferred,
        _ => FixedEntryStatus.Pending
    };

    private static string ToFixedEntryStatusStr(FixedEntryStatus status) => status switch
    {
        FixedEntryStatus.Paid => "paid",
        FixedEntryStatus.NotApplicable => "na",
        FixedEntryStatus.Deferred => "deferred",
        _ => "pending"
    };

    private static CardStatementAdjustmentKind ParseAdjustmentKind(string val) => val.ToLowerInvariant() switch
    {
        "usd_tax_refundable" or "usdtaxrefundable" => CardStatementAdjustmentKind.UsdTaxRefundable,
        "credit" => CardStatementAdjustmentKind.Credit,
        "minor_untracked" or "minoruntracked" => CardStatementAdjustmentKind.MinorUntracked,
        _ => CardStatementAdjustmentKind.Tax
    };

    private static string ToAdjustmentKindStr(CardStatementAdjustmentKind kind) => kind switch
    {
        CardStatementAdjustmentKind.UsdTaxRefundable => "usd_tax_refundable",
        CardStatementAdjustmentKind.Credit => "credit",
        CardStatementAdjustmentKind.MinorUntracked => "minor_untracked",
        _ => "tax"
    };
}
