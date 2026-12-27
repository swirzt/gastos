using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using System.Text.Json.Serialization;
using Gastos.Application.Interfaces;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging;

namespace Gastos.Infrastructure.Services;

public sealed class TurnstileValidator(
    HttpClient httpClient,
    IConfiguration configuration,
    ILogger<TurnstileValidator> logger) : ITurnstileValidator
{
    private const string VerifyUrl = "https://challenges.cloudflare.com/turnstile/v0/siteverify";

    private string? SecretKey => configuration["Turnstile:SecretKey"]?.Trim();

    public bool IsEnabled => !string.IsNullOrEmpty(SecretKey);

    public async Task<bool> ValidateAsync(string? token, string? remoteIp, CancellationToken cancellationToken = default)
    {
        if (!IsEnabled)
        {
            return true;
        }

        if (string.IsNullOrWhiteSpace(token))
        {
            return false;
        }

        var form = new Dictionary<string, string>
        {
            ["secret"] = SecretKey!,
            ["response"] = token
        };
        if (IPAddress.TryParse(remoteIp, out var ip))
        {
            form["remoteip"] = ip.ToString();
        }

        try
        {
            using var response = await httpClient.PostAsync(VerifyUrl, new FormUrlEncodedContent(form), cancellationToken);
            response.EnsureSuccessStatusCode();
            var result = await response.Content.ReadFromJsonAsync<SiteVerifyResponse>(cancellationToken);
            if (result?.Success == true)
            {
                return true;
            }

            logger.LogWarning("Turnstile rechazó el token: {ErrorCodes}", string.Join(", ", result?.ErrorCodes ?? []));
            return false;
        }
        catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException or JsonException)
        {
            // Ante un fallo de Cloudflare se rechaza el registro (fail closed).
            logger.LogWarning(ex, "No se pudo verificar el token de Turnstile.");
            return false;
        }
    }

    private sealed record SiteVerifyResponse(
        [property: JsonPropertyName("success")] bool Success,
        [property: JsonPropertyName("error-codes")] string[]? ErrorCodes);
}
