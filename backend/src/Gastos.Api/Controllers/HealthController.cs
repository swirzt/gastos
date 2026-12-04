using Microsoft.AspNetCore.Mvc;

namespace Gastos.Api.Controllers;

[ApiController]
[Route("api/[controller]")]
public sealed class HealthController : ControllerBase
{
    [HttpGet]
    public IActionResult Get() => Ok(new
    {
        status = "ok",
        service = "Gastos.Api",
        version = Environment.GetEnvironmentVariable("APP_VERSION") ?? "dev",
        commit = Environment.GetEnvironmentVariable("APP_COMMIT") ?? "local",
        builtAtUtc = Environment.GetEnvironmentVariable("APP_BUILT_AT") ?? string.Empty,
        serverTimeUtc = DateTime.UtcNow
    });
}
