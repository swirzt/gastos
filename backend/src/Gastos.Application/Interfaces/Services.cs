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
