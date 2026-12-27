using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace Gastos.Api.Controllers;

[ApiController]
[Route("api/[controller]")]
public sealed class ConfigController(IConfiguration configuration) : ControllerBase
{
    /// <summary>Configuración pública que la PWA necesita en tiempo de ejecución.</summary>
    [HttpGet]
    [AllowAnonymous]
    public IActionResult Get()
    {
        var token = configuration["Analytics:CloudflareToken"]?.Trim();
        return Ok(new { cloudflareAnalyticsToken = string.IsNullOrEmpty(token) ? null : token });
    }
}
