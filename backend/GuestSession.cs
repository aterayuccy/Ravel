using Microsoft.AspNetCore.DataProtection;
using System.Security.Cryptography;

namespace CaptionExtracter;

// A signed, browser-scoped identifier lets a visitor save their own draft after login.
public sealed class GuestSession(IDataProtectionProvider protection, IWebHostEnvironment environment)
{
    private const string Cookie = "caption.guest";
    private readonly ITimeLimitedDataProtector protector = protection.CreateProtector("CaptionExtracter.Guest.v1").ToTimeLimitedDataProtector();

    public string? Read(HttpContext ctx)
    {
        if (ctx.Items[Cookie] is string current) return current;
        if (!ctx.Request.Cookies.TryGetValue(Cookie, out var token)) return null;
        try { return protector.Unprotect(token); }
        catch (CryptographicException) { return null; }
    }

    public string Ensure(HttpContext ctx)
    {
        var id = Read(ctx) ?? Guid.NewGuid().ToString("N");
        ctx.Items[Cookie] = id;
        ctx.Response.Cookies.Append(Cookie, protector.Protect(id, TimeSpan.FromHours(2)), new CookieOptions
        {
            HttpOnly = true, SameSite = SameSiteMode.Strict,
            Secure = !environment.IsDevelopment() || ctx.Request.IsHttps,
            Path = "/", MaxAge = TimeSpan.FromHours(2), IsEssential = true
        });
        return id;
    }
}
