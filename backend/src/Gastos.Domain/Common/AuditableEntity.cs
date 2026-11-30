namespace Gastos.Domain.Common;

/// <summary>
/// Entidad base con soporte multi-usuario (UserId), borrado lógico (DeletedAtUtc)
/// y timestamps UTC para sincronización incremental offline ↔ server.
/// </summary>
public abstract class AuditableEntity
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid UserId { get; set; }
    public DateTime CreatedAtUtc { get; set; } = DateTime.UtcNow;
    public DateTime UpdatedAtUtc { get; set; } = DateTime.UtcNow;
    public DateTime? DeletedAtUtc { get; set; }
}
