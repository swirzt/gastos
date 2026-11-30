using System.Net.Http.Json;
using System.Text.Json.Serialization;
using Gastos.Application.Dtos;
using Gastos.Application.Interfaces;
using Gastos.Domain.Entities;
using Gastos.Domain.Enums;
using Gastos.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging;

namespace Gastos.Infrastructure.Services;

/// <summary>
/// Consulta la API pública dolarapi.com y mantiene un caché compartido en PostgreSQL de 1 hora.
/// Si la API externa falla, devuelve el último valor persistido marcado como stale.
/// </summary>
public sealed class DolarApiExchangeRateService : IExchangeRateService
{
    private static readonly TimeSpan CacheTtl = TimeSpan.FromHours(1);
    private const string Endpoint = "https://dolarapi.com/v1/dolares";

    private readonly HttpClient _http;
    private readonly GastosDbContext _db;
    private readonly ILogger<DolarApiExchangeRateService> _logger;

    public DolarApiExchangeRateService(
        HttpClient http,
        GastosDbContext db,
        ILogger<DolarApiExchangeRateService> logger)
    {
        _http = http;
        _db = db;
        _logger = logger;
    }

    public async Task<IReadOnlyList<ExchangeRateDto>> GetAllRatesAsync(bool forceRefresh = false, CancellationToken ct = default)
    {
        var now = DateTime.UtcNow;
        var cached = await _db.ExchangeRateCaches.AsNoTracking().ToListAsync(ct);

        var cacheValid = !forceRefresh
            && cached.Count > 0
            && cached.All(c => c.ExpiresAtUtc > now);

        if (cacheValid)
        {
            return cached.Select(c => ToDto(c, isStale: false)).OrderBy(x => x.RateType).ToList();
        }

        try
        {
            var payload = await _http.GetFromJsonAsync<List<DolarApiResponseItem>>(Endpoint, ct);
            if (payload is { Count: > 0 })
            {
                var updated = new List<ExchangeRateCache>();
                foreach (var item in payload)
                {
                    if (!TryMapCasa(item.Casa, out var rateType)) continue;

                    var existing = await _db.ExchangeRateCaches.FindAsync([rateType], ct);
                    if (existing is null)
                    {
                        existing = new ExchangeRateCache { RateType = rateType };
                        _db.ExchangeRateCaches.Add(existing);
                    }

                    existing.Buy = item.Compra ?? 0m;
                    existing.Sell = item.Venta ?? 0m;
                    existing.Source = "dolarapi.com";
                    existing.FetchedAtUtc = now;
                    existing.ExpiresAtUtc = now.Add(CacheTtl);
                    updated.Add(existing);
                }

                await _db.SaveChangesAsync(ct);
                return updated.Select(c => ToDto(c, isStale: false)).OrderBy(x => x.RateType).ToList();
            }
        }
        catch (Exception ex)
        {
            _logger.LogWarning(ex, "No se pudo actualizar cotización USD desde dolarapi.com; usando caché local.");
        }

        return cached.Select(c => ToDto(c, isStale: true)).OrderBy(x => x.RateType).ToList();
    }

    public async Task<ExchangeRateDto?> GetRateAsync(ExchangeRateType rateType, bool forceRefresh = false, CancellationToken ct = default)
    {
        var all = await GetAllRatesAsync(forceRefresh, ct);
        return all.FirstOrDefault(r => r.RateType == rateType);
    }

    private static bool TryMapCasa(string? casa, out ExchangeRateType rateType)
    {
        switch (casa?.ToLowerInvariant())
        {
            case "oficial": rateType = ExchangeRateType.Oficial; return true;
            case "bolsa": rateType = ExchangeRateType.Bolsa; return true;
            case "tarjeta": rateType = ExchangeRateType.Tarjeta; return true;
            case "blue": rateType = ExchangeRateType.Blue; return true;
            case "cripto": rateType = ExchangeRateType.Cripto; return true;
            default: rateType = default; return false;
        }
    }

    private static ExchangeRateDto ToDto(ExchangeRateCache c, bool isStale) => new(
        c.RateType,
        c.RateType switch
        {
            ExchangeRateType.Oficial => "Dólar Oficial",
            ExchangeRateType.Bolsa => "Dólar MEP / Bolsa",
            ExchangeRateType.Tarjeta => "Dólar Tarjeta",
            ExchangeRateType.Blue => "Dólar Blue",
            ExchangeRateType.Cripto => "Dólar Cripto",
            _ => c.RateType.ToString()
        },
        c.Buy,
        c.Sell,
        c.Source,
        c.FetchedAtUtc,
        c.ExpiresAtUtc,
        isStale);

    private sealed class DolarApiResponseItem
    {
        [JsonPropertyName("casa")]
        public string? Casa { get; set; }

        [JsonPropertyName("compra")]
        public decimal? Compra { get; set; }

        [JsonPropertyName("venta")]
        public decimal? Venta { get; set; }
    }
}
