using System.IdentityModel.Tokens.Jwt;
using System.Security.Claims;
using System.Text;
using Gastos.Application.Dtos;
using Gastos.Application.Interfaces;
using Gastos.Infrastructure.Identity;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Mvc;
using Microsoft.IdentityModel.Tokens;

namespace Gastos.Api.Controllers;

[ApiController]
[Route("api/[controller]")]
public sealed class AuthController(
    UserManager<ApplicationUser> userManager,
    IConfiguration configuration,
    ITurnstileValidator turnstileValidator) : ControllerBase
{
    [HttpGet("config")]
    [AllowAnonymous]
    public ActionResult<AuthConfigResponse> Config()
    {
        var siteKey = configuration["Turnstile:SiteKey"];
        var enabled = turnstileValidator.IsEnabled && !string.IsNullOrWhiteSpace(siteKey);
        return Ok(new AuthConfigResponse(enabled ? siteKey!.Trim() : null));
    }

    [HttpPost("register")]
    public async Task<ActionResult<AuthResponse>> Register([FromBody] AuthRegisterRequest request)
    {
        // Se valida antes de tocar la base para que un bot no pueda enumerar emails registrados.
        var remoteIp = Request.Headers["X-Forwarded-For"].ToString().Split(',')[0].Trim();
        if (!await turnstileValidator.ValidateAsync(request.TurnstileToken, remoteIp, HttpContext.RequestAborted))
        {
            return BadRequest(new { message = "No pudimos verificar que no sos un robot. Completá la verificación e intentá de nuevo." });
        }

        var existing = await userManager.FindByEmailAsync(request.Email);
        if (existing is not null)
        {
            return Conflict(new { message = "Ya existe un usuario registrado con ese email." });
        }

        var user = new ApplicationUser
        {
            Id = Guid.NewGuid(),
            UserName = request.Email,
            Email = request.Email,
            DisplayName = string.IsNullOrWhiteSpace(request.DisplayName) ? request.Email : request.DisplayName.Trim()
        };

        var result = await userManager.CreateAsync(user, request.Password);
        if (!result.Succeeded)
        {
            return BadRequest(new { errors = result.Errors.Select(e => e.Description) });
        }

        return Ok(CreateTokenResponse(user));
    }

    [HttpPost("login")]
    public async Task<ActionResult<AuthResponse>> Login([FromBody] AuthLoginRequest request)
    {
        var user = await userManager.FindByEmailAsync(request.Email);
        if (user is null || !await userManager.CheckPasswordAsync(user, request.Password))
        {
            return Unauthorized(new { message = "Credenciales inválidas." });
        }

        return Ok(CreateTokenResponse(user));
    }

    private AuthResponse CreateTokenResponse(ApplicationUser user)
    {
        var jwtKey = configuration["Jwt:Key"]
                     ?? throw new InvalidOperationException("Jwt:Key no está configurado.");
        var issuer = configuration["Jwt:Issuer"] ?? "gastos-api";
        var audience = configuration["Jwt:Audience"] ?? "gastos-web";
        var expiresAt = DateTime.UtcNow.AddDays(30);

        var claims = new[]
        {
            new Claim(JwtRegisteredClaimNames.Sub, user.Id.ToString()),
            new Claim(ClaimTypes.NameIdentifier, user.Id.ToString()),
            new Claim(JwtRegisteredClaimNames.Email, user.Email ?? string.Empty),
            new Claim("displayName", user.DisplayName)
        };

        var creds = new SigningCredentials(
            new SymmetricSecurityKey(Encoding.UTF8.GetBytes(jwtKey)),
            SecurityAlgorithms.HmacSha256);

        var token = new JwtSecurityToken(
            issuer: issuer,
            audience: audience,
            claims: claims,
            expires: expiresAt,
            signingCredentials: creds);

        return new AuthResponse(
            new JwtSecurityTokenHandler().WriteToken(token),
            expiresAt,
            user.Id,
            user.Email ?? string.Empty,
            user.DisplayName);
    }
}
