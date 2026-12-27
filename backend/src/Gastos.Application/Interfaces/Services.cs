using Gastos.Application.Dtos;
using Gastos.Domain.Enums;

namespace Gastos.Application.Interfaces;

public interface ICurrentUserService
{
    Guid? UserId { get; }
    bool IsAuthenticated { get; }
}

public interface IExchangeRateService
{
    Task<IReadOnlyList<ExchangeRateDto>> GetAllRatesAsync(bool forceRefresh = false, CancellationToken ct = default);
    Task<ExchangeRateDto?> GetRateAsync(ExchangeRateType rateType, bool forceRefresh = false, CancellationToken ct = default);
}

public interface ISyncService
{
    Task<SyncStatusDto> GetStatusAsync(Guid userId, CancellationToken ct = default);
    Task<SyncPushResponse> PushAsync(Guid userId, SyncPushRequest request, CancellationToken ct = default);
    Task<SyncPullResponse> PullAsync(Guid userId, DateTime? sinceUtc, CancellationToken ct = default);
}

public interface ITurnstileValidator
{
    /// <summary>Verdadero si hay una secret key configurada.</summary>
    bool IsEnabled { get; }

    /// <summary>Si Turnstile está desactivado, siempre devuelve verdadero.</summary>
    Task<bool> ValidateAsync(string? token, string? remoteIp, CancellationToken cancellationToken = default);
}
