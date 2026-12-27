using Gastos.Domain.Enums;

namespace Gastos.Application.Dtos;

public sealed record ExchangeRateDto(
    ExchangeRateType RateType,
    string Label,
    decimal Buy,
    decimal Sell,
    string Source,
    DateTime FetchedAtUtc,
    DateTime ExpiresAtUtc,
    bool IsStale);

public sealed record AuthRegisterRequest(string Email, string Password, string DisplayName, string? TurnstileToken = null);
public sealed record AuthConfigResponse(string? TurnstileSiteKey);
public sealed record AuthLoginRequest(string Email, string Password);
public sealed record AuthResponse(string AccessToken, DateTime ExpiresAtUtc, Guid UserId, string Email, string DisplayName);

public sealed record SyncStatusDto(
    DateTime ServerTimeUtc,
    int TotalTransactions,
    int TotalOrigins,
    int TotalCategories,
    DateTime? LastUpdatedAtUtc);
