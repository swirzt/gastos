using Gastos.Application.Dtos;
using Gastos.Application.Interfaces;
using Gastos.Domain.Enums;
using Microsoft.AspNetCore.Mvc;

namespace Gastos.Api.Controllers;

[ApiController]
[Route("api/exchange-rates")]
public sealed class ExchangeRatesController(IExchangeRateService exchangeRates) : ControllerBase
{
    [HttpGet]
    public async Task<ActionResult<IReadOnlyList<ExchangeRateDto>>> GetAll(
        [FromQuery] bool forceRefresh = false,
        CancellationToken ct = default)
    {
        var rates = await exchangeRates.GetAllRatesAsync(forceRefresh, ct);
        return Ok(rates);
    }

    [HttpGet("{rateType}")]
    public async Task<ActionResult<ExchangeRateDto>> GetByType(
        ExchangeRateType rateType,
        [FromQuery] bool forceRefresh = false,
        CancellationToken ct = default)
    {
        var rate = await exchangeRates.GetRateAsync(rateType, forceRefresh, ct);
        return rate is null ? NotFound() : Ok(rate);
    }
}
