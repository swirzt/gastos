using Gastos.Application.Interfaces;
using Gastos.Domain.Common;
using Gastos.Domain.Entities;
using Gastos.Infrastructure.Identity;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Identity.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore;

namespace Gastos.Infrastructure.Persistence;

public class GastosDbContext : IdentityDbContext<ApplicationUser, IdentityRole<Guid>, Guid>
{
    private readonly ICurrentUserService? _currentUser;

    public GastosDbContext(
        DbContextOptions<GastosDbContext> options,
        ICurrentUserService? currentUser = null) : base(options)
    {
        _currentUser = currentUser;
    }

    public DbSet<Origin> Origins => Set<Origin>();
    public DbSet<Category> Categories => Set<Category>();
    public DbSet<Transaction> Transactions => Set<Transaction>();
    public DbSet<ExpenseGroup> ExpenseGroups => Set<ExpenseGroup>();
    public DbSet<ReimbursementLink> ReimbursementLinks => Set<ReimbursementLink>();
    public DbSet<CreditCard> CreditCards => Set<CreditCard>();
    public DbSet<CardPurchase> CardPurchases => Set<CardPurchase>();
    public DbSet<CardInstallment> CardInstallments => Set<CardInstallment>();
    public DbSet<CardStatementAdjustment> CardStatementAdjustments => Set<CardStatementAdjustment>();
    public DbSet<FixedGroup> FixedGroups => Set<FixedGroup>();
    public DbSet<FixedExpense> FixedExpenses => Set<FixedExpense>();
    public DbSet<FixedEntry> FixedEntries => Set<FixedEntry>();
    public DbSet<Reconciliation> Reconciliations => Set<Reconciliation>();
    public DbSet<ReconciliationItem> ReconciliationItems => Set<ReconciliationItem>();
    public DbSet<ExchangeRateCache> ExchangeRateCaches => Set<ExchangeRateCache>();
    public DbSet<SyncMutationLog> SyncMutationLogs => Set<SyncMutationLog>();

    protected override void OnModelCreating(ModelBuilder builder)
    {
        base.OnModelCreating(builder);

        ConfigureCoreEntities(builder);
        ConfigureCardsAndGroups(builder);
        ConfigureFixedAndReconciliation(builder);
        ApplyUserQueryFilters(builder);
    }

    private static void ConfigureCoreEntities(ModelBuilder builder)
    {
        builder.Entity<Origin>(e =>
        {
            e.HasKey(x => x.Id);
            e.Property(x => x.Name).HasMaxLength(80).IsRequired();
            e.Property(x => x.Color).HasMaxLength(16);
            e.HasIndex(x => new { x.UserId, x.UpdatedAtUtc });
        });

        builder.Entity<Category>(e =>
        {
            e.HasKey(x => x.Id);
            e.Property(x => x.Name).HasMaxLength(80).IsRequired();
            e.Property(x => x.Color).HasMaxLength(16);
            e.Property(x => x.Icon).HasMaxLength(40);
            e.HasIndex(x => new { x.UserId, x.UpdatedAtUtc });
        });

        builder.Entity<Transaction>(e =>
        {
            e.HasKey(x => x.Id);
            e.Property(x => x.Description).HasMaxLength(200).IsRequired();
            e.Property(x => x.Notes).HasMaxLength(1000);
            e.HasIndex(x => new { x.UserId, x.Date });
            e.HasIndex(x => new { x.UserId, x.UpdatedAtUtc });

            e.HasOne(x => x.Category).WithMany().HasForeignKey(x => x.CategoryId).OnDelete(DeleteBehavior.Restrict);
            e.HasOne(x => x.Origin).WithMany().HasForeignKey(x => x.OriginId).OnDelete(DeleteBehavior.Restrict);
            e.HasOne(x => x.DestinationOrigin).WithMany().HasForeignKey(x => x.DestinationOriginId).OnDelete(DeleteBehavior.Restrict);
            e.HasOne(x => x.Group).WithMany(g => g.Transactions).HasForeignKey(x => x.GroupId).OnDelete(DeleteBehavior.SetNull);
        });
    }

    private static void ConfigureCardsAndGroups(ModelBuilder builder)
    {
        builder.Entity<ExpenseGroup>(e =>
        {
            e.HasKey(x => x.Id);
            e.Property(x => x.Name).HasMaxLength(150).IsRequired();
            e.Property(x => x.Notes).HasMaxLength(1000);
            e.HasIndex(x => new { x.UserId, x.Date });
        });

        builder.Entity<ReimbursementLink>(e =>
        {
            e.HasKey(x => x.Id);
            e.Property(x => x.PersonName).HasMaxLength(80);
            e.HasOne(x => x.ReimbursementTransaction).WithMany().HasForeignKey(x => x.ReimbursementTransactionId).OnDelete(DeleteBehavior.Restrict);
            e.HasOne(x => x.TargetTransaction).WithMany().HasForeignKey(x => x.TargetTransactionId).OnDelete(DeleteBehavior.Restrict);
            e.HasOne(x => x.TargetCardInstallment).WithMany().HasForeignKey(x => x.TargetCardInstallmentId).OnDelete(DeleteBehavior.Restrict);
            e.HasOne(x => x.TargetGroup).WithMany(g => g.ReimbursementLinks).HasForeignKey(x => x.TargetGroupId).OnDelete(DeleteBehavior.Restrict);
        });

        builder.Entity<CreditCard>(e =>
        {
            e.HasKey(x => x.Id);
            e.Property(x => x.Name).HasMaxLength(80).IsRequired();
            e.Property(x => x.Color).HasMaxLength(16);
            e.Property(x => x.ArsTaxRatePct).HasPrecision(6, 3);
            e.HasIndex(x => new { x.UserId, x.UpdatedAtUtc });
        });

        builder.Entity<CardPurchase>(e =>
        {
            e.HasKey(x => x.Id);
            e.Property(x => x.Description).HasMaxLength(200).IsRequired();
            e.Property(x => x.Notes).HasMaxLength(1000);
            e.HasOne(x => x.CreditCard).WithMany().HasForeignKey(x => x.CreditCardId).OnDelete(DeleteBehavior.Restrict);
            e.HasOne(x => x.Category).WithMany().HasForeignKey(x => x.CategoryId).OnDelete(DeleteBehavior.Restrict);
            e.HasOne(x => x.Group).WithMany().HasForeignKey(x => x.GroupId).OnDelete(DeleteBehavior.SetNull);
        });

        builder.Entity<CardInstallment>(e =>
        {
            e.HasKey(x => x.Id);
            e.HasIndex(x => new { x.UserId, x.StatementYear, x.StatementMonth });
            e.HasOne(x => x.Purchase).WithMany(p => p.Installments).HasForeignKey(x => x.PurchaseId).OnDelete(DeleteBehavior.Cascade);
            e.HasOne(x => x.PaymentTransaction).WithMany().HasForeignKey(x => x.PaymentTransactionId).OnDelete(DeleteBehavior.SetNull);
        });

        builder.Entity<CardStatementAdjustment>(e =>
        {
            e.HasKey(x => x.Id);
            e.Property(x => x.Description).HasMaxLength(200).IsRequired();
            e.Property(x => x.Notes).HasMaxLength(1000);
            e.HasIndex(x => new { x.UserId, x.CreditCardId, x.StatementYear, x.StatementMonth });
            e.HasOne(x => x.CreditCard).WithMany().HasForeignKey(x => x.CreditCardId).OnDelete(DeleteBehavior.Restrict);
            e.HasOne(x => x.PaymentTransaction).WithMany().HasForeignKey(x => x.PaymentTransactionId).OnDelete(DeleteBehavior.SetNull);
        });
    }

    private static void ConfigureFixedAndReconciliation(ModelBuilder builder)
    {
        builder.Entity<FixedGroup>(e =>
        {
            e.HasKey(x => x.Id);
            e.Property(x => x.Name).HasMaxLength(80).IsRequired();
            e.Property(x => x.Color).HasMaxLength(16);
        });

        builder.Entity<FixedExpense>(e =>
        {
            e.HasKey(x => x.Id);
            e.Property(x => x.Name).HasMaxLength(120).IsRequired();
            e.Property(x => x.Notes).HasMaxLength(500);
            e.HasOne(x => x.Group).WithMany().HasForeignKey(x => x.GroupId).OnDelete(DeleteBehavior.SetNull);
            e.HasOne(x => x.DefaultCategory).WithMany().HasForeignKey(x => x.DefaultCategoryId).OnDelete(DeleteBehavior.Restrict);
            e.HasOne(x => x.DefaultOrigin).WithMany().HasForeignKey(x => x.DefaultOriginId).OnDelete(DeleteBehavior.Restrict);
            e.HasOne(x => x.CreditCard).WithMany().HasForeignKey(x => x.CreditCardId).OnDelete(DeleteBehavior.Restrict);
        });

        builder.Entity<FixedEntry>(e =>
        {
            e.HasKey(x => x.Id);
            e.HasIndex(x => new { x.FixedExpenseId, x.Year, x.Month }).IsUnique();
            e.HasOne(x => x.FixedExpense).WithMany(f => f.Entries).HasForeignKey(x => x.FixedExpenseId).OnDelete(DeleteBehavior.Cascade);
            e.HasOne(x => x.LinkedTransaction).WithMany().HasForeignKey(x => x.LinkedTransactionId).OnDelete(DeleteBehavior.SetNull);
        });

        builder.Entity<Reconciliation>(e =>
        {
            e.HasKey(x => x.Id);
            e.HasIndex(x => new { x.UserId, x.Date });
            e.HasOne(x => x.FciTransaction).WithMany().HasForeignKey(x => x.FciTransactionId).OnDelete(DeleteBehavior.SetNull);
        });

        builder.Entity<ReconciliationItem>(e =>
        {
            e.HasKey(x => x.Id);
            e.HasOne(x => x.Reconciliation).WithMany(r => r.Items).HasForeignKey(x => x.ReconciliationId).OnDelete(DeleteBehavior.Cascade);
            e.HasOne(x => x.Origin).WithMany().HasForeignKey(x => x.OriginId).OnDelete(DeleteBehavior.Restrict);
        });

        builder.Entity<ExchangeRateCache>(e =>
        {
            e.HasKey(x => x.RateType);
            e.Property(x => x.Buy).HasPrecision(18, 4);
            e.Property(x => x.Sell).HasPrecision(18, 4);
            e.Property(x => x.Source).HasMaxLength(64);
        });

        builder.Entity<SyncMutationLog>(e =>
        {
            e.HasKey(x => x.Id);
            e.Property(x => x.ClientMutationId).HasMaxLength(100).IsRequired();
            e.Property(x => x.EntityType).HasMaxLength(40).IsRequired();
            e.HasIndex(x => new { x.UserId, x.ClientMutationId }).IsUnique();
        });
    }

    private void ApplyUserQueryFilters(ModelBuilder builder)
    {
        // Aislamiento automático por UserId cuando hay un usuario autenticado.
        // En consultas de sync se puede usar IgnoreQueryFilters() para traer borrados lógicos si corresponde.
        builder.Entity<Origin>().HasQueryFilter(e => _currentUser == null || !_currentUser.UserId.HasValue || e.UserId == _currentUser.UserId.Value);
        builder.Entity<Category>().HasQueryFilter(e => _currentUser == null || !_currentUser.UserId.HasValue || e.UserId == _currentUser.UserId.Value);
        builder.Entity<Transaction>().HasQueryFilter(e => _currentUser == null || !_currentUser.UserId.HasValue || e.UserId == _currentUser.UserId.Value);
        builder.Entity<ExpenseGroup>().HasQueryFilter(e => _currentUser == null || !_currentUser.UserId.HasValue || e.UserId == _currentUser.UserId.Value);
        builder.Entity<ReimbursementLink>().HasQueryFilter(e => _currentUser == null || !_currentUser.UserId.HasValue || e.UserId == _currentUser.UserId.Value);
        builder.Entity<CreditCard>().HasQueryFilter(e => _currentUser == null || !_currentUser.UserId.HasValue || e.UserId == _currentUser.UserId.Value);
        builder.Entity<CardPurchase>().HasQueryFilter(e => _currentUser == null || !_currentUser.UserId.HasValue || e.UserId == _currentUser.UserId.Value);
        builder.Entity<CardInstallment>().HasQueryFilter(e => _currentUser == null || !_currentUser.UserId.HasValue || e.UserId == _currentUser.UserId.Value);
        builder.Entity<CardStatementAdjustment>().HasQueryFilter(e => _currentUser == null || !_currentUser.UserId.HasValue || e.UserId == _currentUser.UserId.Value);
        builder.Entity<FixedGroup>().HasQueryFilter(e => _currentUser == null || !_currentUser.UserId.HasValue || e.UserId == _currentUser.UserId.Value);
        builder.Entity<FixedExpense>().HasQueryFilter(e => _currentUser == null || !_currentUser.UserId.HasValue || e.UserId == _currentUser.UserId.Value);
        builder.Entity<FixedEntry>().HasQueryFilter(e => _currentUser == null || !_currentUser.UserId.HasValue || e.UserId == _currentUser.UserId.Value);
        builder.Entity<Reconciliation>().HasQueryFilter(e => _currentUser == null || !_currentUser.UserId.HasValue || e.UserId == _currentUser.UserId.Value);
    }

    public override Task<int> SaveChangesAsync(CancellationToken cancellationToken = default)
    {
        var now = DateTime.UtcNow;
        foreach (var entry in ChangeTracker.Entries<AuditableEntity>())
        {
            if (entry.State == EntityState.Added)
            {
                if (entry.Entity.CreatedAtUtc == default) entry.Entity.CreatedAtUtc = now;
                if (entry.Entity.UpdatedAtUtc == default) entry.Entity.UpdatedAtUtc = now;
                if (entry.Entity.UserId == Guid.Empty && _currentUser?.UserId is Guid uid)
                {
                    entry.Entity.UserId = uid;
                }
            }
            else if (entry.State == EntityState.Modified)
            {
                if (entry.Entity.UpdatedAtUtc == default) entry.Entity.UpdatedAtUtc = now;
            }
        }

        return base.SaveChangesAsync(cancellationToken);
    }
}
