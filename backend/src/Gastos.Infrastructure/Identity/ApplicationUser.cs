using Gastos.Domain.Enums;
using Microsoft.AspNetCore.Identity;

namespace Gastos.Infrastructure.Identity;

public class ApplicationUser : IdentityUser<Guid>
{
    public string DisplayName { get; set; } = string.Empty;
    public ExchangeRateType PreferredDollarRate { get; set; } = ExchangeRateType.Bolsa;
    public decimal? ManualDollarOverride { get; set; }
    public bool StrictWalletMode { get; set; }
    public DateTime CreatedAtUtc { get; set; } = DateTime.UtcNow;
}
