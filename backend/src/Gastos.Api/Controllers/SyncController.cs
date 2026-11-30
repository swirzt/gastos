using Gastos.Application.Dtos;
using Gastos.Infrastructure.Persistence;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace Gastos.Api.Controllers;

/// <summary>
/// Endpoints de estado y respaldo/sincronización incremental (el motor completo de push/pull se conecta en Fase 4).
/// </summary>
[ApiController]
[Authorize]
[Route("api/[controller]")]
public sealed class SyncController(GastosDbContext db) : ControllerBase
{
    [HttpGet("status")]
    public async Task<ActionResult<SyncStatusDto>> GetStatus(CancellationToken ct)
    {
        var txCount = await db.Transactions.CountAsync(x => x.DeletedAtUtc == null, ct);
        var originCount = await db.Origins.CountAsync(x => x.DeletedAtUtc == null, ct);
        var categoryCount = await db.Categories.CountAsync(x => x.DeletedAtUtc == null, ct);
        var lastTx = await db.Transactions.MaxAsync(x => (DateTime?)x.UpdatedAtUtc, ct);

        return Ok(new SyncStatusDto(
            DateTime.UtcNow,
            txCount,
            originCount,
            categoryCount,
            lastTx));
    }
}
