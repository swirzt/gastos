using Gastos.Application.Dtos;
using Gastos.Application.Interfaces;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace Gastos.Api.Controllers;

/// <summary>
/// Endpoints de estado y sincronización bidireccional incremental (local-first push/pull).
/// </summary>
[ApiController]
[Authorize]
[Route("api/[controller]")]
public sealed class SyncController(
    ISyncService syncService,
    ICurrentUserService currentUser) : ControllerBase
{
    [HttpGet("status")]
    public async Task<ActionResult<SyncStatusDto>> GetStatus(CancellationToken ct)
    {
        if (currentUser.UserId is not Guid userId) return Unauthorized();
        var status = await syncService.GetStatusAsync(userId, ct);
        return Ok(status);
    }

    [HttpPost("push")]
    public async Task<ActionResult<SyncPushResponse>> Push(
        [FromBody] SyncPushRequest request,
        CancellationToken ct)
    {
        if (currentUser.UserId is not Guid userId) return Unauthorized();
        var result = await syncService.PushAsync(userId, request, ct);
        return Ok(result);
    }

    [HttpGet("pull")]
    public async Task<ActionResult<SyncPullResponse>> Pull(
        [FromQuery] DateTime? sinceUtc,
        CancellationToken ct)
    {
        if (currentUser.UserId is not Guid userId) return Unauthorized();
        var result = await syncService.PullAsync(userId, sinceUtc, ct);
        return Ok(result);
    }
}
