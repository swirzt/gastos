using System.Text;
using System.Text.Json.Serialization;
using Gastos.Api.Services;
using Gastos.Application.Interfaces;
using Gastos.Infrastructure.Identity;
using Gastos.Infrastructure.Persistence;
using Gastos.Infrastructure.Services;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.IdentityModel.Tokens;
using Scalar.AspNetCore;

var builder = WebApplication.CreateBuilder(args);

builder.Services.AddHttpContextAccessor();
builder.Services.AddScoped<ICurrentUserService, HttpCurrentUserService>();

var connectionString = builder.Configuration.GetConnectionString("DefaultConnection")
    ?? "Host=localhost;Port=5432;Database=gastos;Username=gastos;Password=gastos_dev_password";

builder.Services.AddDbContext<GastosDbContext>(options =>
    options.UseNpgsql(connectionString));

builder.Services
    .AddIdentityCore<ApplicationUser>(options =>
    {
        options.User.RequireUniqueEmail = true;
        options.Password.RequiredLength = 8;
        options.Password.RequireNonAlphanumeric = false;
    })
    .AddRoles<IdentityRole<Guid>>()
    .AddEntityFrameworkStores<GastosDbContext>();

var jwtKey = builder.Configuration["Jwt:Key"] ?? "DEV_ONLY_CHANGE_IN_PRODUCTION_MIN_32_CHARS_KEY!";
var jwtIssuer = builder.Configuration["Jwt:Issuer"] ?? "gastos-api";
var jwtAudience = builder.Configuration["Jwt:Audience"] ?? "gastos-web";

builder.Services
    .AddAuthentication(JwtBearerDefaults.AuthenticationScheme)
    .AddJwtBearer(options =>
    {
        options.TokenValidationParameters = new TokenValidationParameters
        {
            ValidateIssuer = true,
            ValidateAudience = true,
            ValidateLifetime = true,
            ValidateIssuerSigningKey = true,
            ValidIssuer = jwtIssuer,
            ValidAudience = jwtAudience,
            IssuerSigningKey = new SymmetricSecurityKey(Encoding.UTF8.GetBytes(jwtKey))
        };
    });

builder.Services.AddAuthorization();

builder.Services.AddHttpClient<IExchangeRateService, DolarApiExchangeRateService>(client =>
{
    client.Timeout = TimeSpan.FromSeconds(10);
});
builder.Services.AddScoped<ISyncService, SyncService>();
builder.Services.AddHttpClient<ITurnstileValidator, TurnstileValidator>(client =>
{
    client.Timeout = TimeSpan.FromSeconds(10);
});

builder.Services.AddCors(options =>
{
    options.AddPolicy("Frontend", policy =>
    {
        var origins = builder.Configuration.GetSection("Cors:AllowedOrigins").Get<string[]>()
            ?? ["http://localhost:4200"];
        policy.WithOrigins(origins).AllowAnyHeader().AllowAnyMethod();
    });
});

builder.Services
    .AddControllers()
    .AddJsonOptions(options =>
    {
        options.JsonSerializerOptions.Converters.Add(new JsonStringEnumConverter());
    });

builder.Services.AddOpenApi();

var app = builder.Build();

// Asegura esquema inicial en PostgreSQL al arrancar (desactivable con Database:AutoEnsureCreated=false)
if (builder.Configuration.GetValue("Database:AutoEnsureCreated", true))
{
    using var scope = app.Services.CreateScope();
    var db = scope.ServiceProvider.GetRequiredService<GastosDbContext>();
    try
    {
        await db.Database.EnsureCreatedAsync();
        if (db.Database.IsRelational())
        {
            await db.Database.ExecuteSqlRawAsync(
                """ALTER TABLE "CreditCards" ADD COLUMN IF NOT EXISTS "StatementDateOverridesJson" text;""");
            await db.Database.ExecuteSqlRawAsync(
                """ALTER TABLE "CreditCards" ADD COLUMN IF NOT EXISTS "ArsTaxRatePct" numeric(6,3);""");
            await db.Database.ExecuteSqlRawAsync(
                """ALTER TABLE "FixedExpenses" ADD COLUMN IF NOT EXISTS "StartYear" integer;""");
            await db.Database.ExecuteSqlRawAsync(
                """ALTER TABLE "FixedExpenses" ADD COLUMN IF NOT EXISTS "StartMonth" integer;""");
            await db.Database.ExecuteSqlRawAsync(
                """ALTER TABLE "FixedExpenses" ADD COLUMN IF NOT EXISTS "EndYear" integer;""");
            await db.Database.ExecuteSqlRawAsync(
                """ALTER TABLE "FixedExpenses" ADD COLUMN IF NOT EXISTS "EndMonth" integer;""");
            await db.Database.ExecuteSqlRawAsync(
                """
                CREATE TABLE IF NOT EXISTS "CardStatementAdjustments" (
                    "Id" uuid NOT NULL PRIMARY KEY,
                    "CreditCardId" uuid NOT NULL REFERENCES "CreditCards"("Id") ON DELETE RESTRICT,
                    "StatementYear" integer NOT NULL,
                    "StatementMonth" integer NOT NULL,
                    "Kind" integer NOT NULL,
                    "Description" character varying(200) NOT NULL,
                    "Currency" integer NOT NULL,
                    "AmountMinorUnits" bigint NOT NULL,
                    "Status" integer NOT NULL,
                    "PaymentTransactionId" uuid NULL REFERENCES "Transactions"("Id") ON DELETE SET NULL,
                    "SourceAdjustmentId" uuid NULL,
                    "Notes" character varying(1000) NULL,
                    "UserId" uuid NOT NULL,
                    "CreatedAtUtc" timestamp with time zone NOT NULL,
                    "UpdatedAtUtc" timestamp with time zone NOT NULL,
                    "DeletedAtUtc" timestamp with time zone NULL
                );
                """);
            await db.Database.ExecuteSqlRawAsync(
                """
                CREATE INDEX IF NOT EXISTS "IX_CardStatementAdjustments_UserId_CreditCardId_StatementYear_StatementMonth"
                    ON "CardStatementAdjustments" ("UserId", "CreditCardId", "StatementYear", "StatementMonth");
                """);
        }
    }
    catch (Exception ex)
    {
        app.Logger.LogWarning(ex, "No se pudo verificar/crear la base de datos al iniciar.");
    }
}

if (app.Environment.IsDevelopment())
{
    app.MapOpenApi();
    app.MapScalarApiReference();
}

app.UseCors("Frontend");
app.UseAuthentication();
app.UseAuthorization();
app.MapControllers();

app.Run();
