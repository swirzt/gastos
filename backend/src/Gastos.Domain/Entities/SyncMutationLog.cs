namespace Gastos.Domain.Entities;

/// <summary>
/// Registro de idempotencia por (UserId, ClientMutationId) para evitar duplicados
/// ante reintentos de sincronización offline.
/// </summary>
public class SyncMutationLog
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid UserId { get; set; }
    public required string ClientMutationId { get; set; }
    public required string EntityType { get; set; }
    public Guid EntityId { get; set; }
    public DateTime AppliedAtUtc { get; set; } = DateTime.UtcNow;
}
