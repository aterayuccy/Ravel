using CaptionExtracter;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.AspNetCore.Mvc;
using System.Data.Common;
using Microsoft.Extensions.Caching.Memory;
using System.Security.Claims;
using System.Threading.RateLimiting;

var builder = WebApplication.CreateBuilder(args);
if (int.TryParse(Environment.GetEnvironmentVariable("PORT"), out var port))
    builder.WebHost.UseUrls($"http://0.0.0.0:{port}");
// Authorization codes must not appear in request URL logs.
builder.Logging.AddFilter("Microsoft.AspNetCore.Hosting.Diagnostics", LogLevel.Warning);
if (builder.Environment.IsDevelopment())
{
    var keyDirectory = Path.Combine(builder.Environment.ContentRootPath, ".data", "keys");
    Directory.CreateDirectory(keyDirectory);
    builder.Services.AddDataProtection().PersistKeysToFileSystem(new DirectoryInfo(keyDirectory));
}
builder.WebHost.ConfigureKestrel(o => o.Limits.MaxRequestBodySize = 256_000);
builder.Services.AddSingleton<Store>();
builder.Services.AddMemoryCache(o => o.SizeLimit = 100);
builder.Services.AddSingleton<VideoService>();
builder.Services.AddSingleton<GuestSession>();
builder.Services.AddSingleton<IPasswordHasher<Account>, PasswordHasher<Account>>();
builder.Services.Configure<PasswordHasherOptions>(o => o.IterationCount = 210_000);
builder.Services.AddAuthentication(CookieAuthenticationDefaults.AuthenticationScheme).AddCookie(o =>
{
    o.Cookie.Name = "caption.session";
    o.Cookie.HttpOnly = true;
    o.Cookie.SameSite = SameSiteMode.Strict;
    o.Cookie.SecurePolicy = builder.Environment.IsDevelopment() ? CookieSecurePolicy.SameAsRequest : CookieSecurePolicy.Always;
    o.ExpireTimeSpan = TimeSpan.FromHours(8);
    o.SlidingExpiration = false;
    o.Events.OnRedirectToLogin = c => { c.Response.StatusCode = 401; return c.Response.WriteAsJsonAsync(ApiMessages.Error(c.HttpContext,"登入已失效，請重新登入。","unauthorized")); };
    o.Events.OnRedirectToAccessDenied = c => { c.Response.StatusCode = 403; return c.Response.WriteAsJsonAsync(ApiMessages.Error(c.HttpContext,"你沒有權限執行此操作。","forbidden")); };
    o.Events.OnValidatePrincipal = async context =>
    {
        // The SPA and immutable assets are public; only API calls consume identity.
        if (!context.Request.Path.StartsWithSegments("/api")) return;
        var id = context.Principal?.FindFirstValue(ClaimTypes.NameIdentifier);
        var account = id is null ? null : await context.HttpContext.RequestServices.GetRequiredService<Store>().FindById(id, context.HttpContext.RequestAborted);
        if (account is null || !AccountSecurity.Matches(account,context.Principal?.FindFirstValue(AccountSecurity.StampClaim)))
        {
            context.RejectPrincipal();
            await context.HttpContext.SignOutAsync();
            return;
        }
        context.HttpContext.Items[typeof(Account)] = account;
        if(context.Principal?.Identity is ClaimsIdentity identity && identity.Name != account.Name)
        {
            var previous=identity.FindFirst(ClaimTypes.Name);
            if(previous is not null) identity.RemoveClaim(previous);
            identity.AddClaim(new Claim(ClaimTypes.Name,account.Name));
            context.ShouldRenew=true;
        }
    };
});
builder.Services.AddAuthorization();
// Compress only public static responses; authenticated API data stays uncompressed.
builder.Services.AddResponseCompression(o => o.EnableForHttps = true);
// A protected guest cookie identifies drafts, but is not an abuse boundary:
// visitors can discard cookies. Never trust client-supplied forwarding headers.
using var perimeterLimiter = PartitionedRateLimiter.Create<HttpContext, string>(ctx =>
        ctx.Request.Path.StartsWithSegments("/api") && ctx.Request.Path != "/api/health" && ctx.Request.Path != "/api/ready"
            ? RateLimitPartition.GetFixedWindowLimiter("ip:" + (ctx.Connection.RemoteIpAddress?.ToString() ?? "unknown"),
                _ => new FixedWindowRateLimiterOptions { PermitLimit = 120, Window = TimeSpan.FromMinutes(1), QueueLimit = 0 })
            : RateLimitPartition.GetNoLimiter("public"));
builder.Services.AddRateLimiter(o =>
{
    o.RejectionStatusCode = 429;
    o.OnRejected = async (context, ct) =>
    {
        var wait = context.Lease.TryGetMetadata(MetadataName.RetryAfter, out var retryAfter)
            ? Math.Max(1, (int)Math.Ceiling(retryAfter.TotalSeconds)) : 60;
        context.HttpContext.Response.Headers.RetryAfter = wait.ToString(System.Globalization.CultureInfo.InvariantCulture);
        await context.HttpContext.Response.WriteAsJsonAsync(ApiMessages.RateLimit(context.HttpContext,wait), ct);
    };
    o.AddPolicy("auth", ctx => RateLimitPartition.GetFixedWindowLimiter(ctx.Connection.RemoteIpAddress?.ToString() ?? "unknown",
        _ => new FixedWindowRateLimiterOptions { PermitLimit = 10, Window = TimeSpan.FromMinutes(1), QueueLimit = 0 }));
    o.AddPolicy("account", ctx => RateLimitPartition.GetFixedWindowLimiter(ctx.User.FindFirstValue(ClaimTypes.NameIdentifier) ?? "anonymous",
        _ => new FixedWindowRateLimiterOptions { PermitLimit = 10, Window = TimeSpan.FromMinutes(5), QueueLimit = 0 }));
    o.AddPolicy("inspect", ctx => RateLimitPartition.GetFixedWindowLimiter(
        ctx.User.FindFirstValue(ClaimTypes.NameIdentifier) is { } owner ? "user:" + owner
            : "guest:" + ctx.RequestServices.GetRequiredService<GuestSession>().Ensure(ctx),
        _ => new FixedWindowRateLimiterOptions { PermitLimit = 30, Window = TimeSpan.FromMinutes(1), QueueLimit = 0 }));
});

var app = builder.Build();
app.Use(async (ctx, next) =>
{
    ctx.Response.Headers["X-Content-Type-Options"] = "nosniff";
    ctx.Response.Headers["X-Frame-Options"] = "DENY";
    ctx.Response.Headers["Referrer-Policy"] = "no-referrer";
    ctx.Response.Headers["Permissions-Policy"] = "camera=(), microphone=(), geolocation=()";
    if (ctx.Request.Path.StartsWithSegments("/api") || ctx.Request.Path.StartsWithSegments("/favorites") || ctx.Request.Path.StartsWithSegments("/videos"))
        ctx.Response.Headers["X-Robots-Tag"] = "noindex, nofollow";
    if (!app.Environment.IsDevelopment())
        ctx.Response.Headers["Content-Security-Policy"] = "default-src 'self'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self' data: https://i.ytimg.com; connect-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'";
    if (ctx.Request.Path.StartsWithSegments("/api")) ctx.Response.Headers.CacheControl = "no-store";
    // A custom header plus no CORS prevents cross-origin form/fetch CSRF, including login CSRF.
    if (ctx.Request.Path.StartsWithSegments("/api") && ctx.Request.Method is not ("GET" or "HEAD") &&
        ctx.Request.Headers["X-Caption-Request"] != "1")
    { ctx.Response.StatusCode = 403; await ctx.Response.WriteAsJsonAsync(ApiMessages.Error(ctx,"請從網站介面提交要求。","csrf_required")); return; }
    try { await next(); }
    catch (AppError e) { ctx.Response.StatusCode = e.Status; await ctx.Response.WriteAsJsonAsync(ApiMessages.Error(ctx,e.Message,e.Code)); }
    catch (OperationCanceledException) when (ctx.RequestAborted.IsCancellationRequested) { }
    catch (OperationCanceledException) { ctx.Response.StatusCode = 504; await ctx.Response.WriteAsJsonAsync(ApiMessages.Error(ctx,"服務處理逾時，請稍後重試或縮短字幕。","timeout")); }
    catch (DbException e)
    {
        app.Logger.LogWarning("Database operation failed with code {Code}", e.ErrorCode);
        ctx.Response.StatusCode = 503;
        await ctx.Response.WriteAsJsonAsync(ApiMessages.Error(ctx,"資料庫暫時無法連線，請稍後再試。","database_unavailable"));
    }
    catch (BadHttpRequestException)
    { ctx.Response.StatusCode = 400; await ctx.Response.WriteAsJsonAsync(ApiMessages.Error(ctx,"提交內容格式不正確或過大。","invalid_request")); }
    catch (Exception e)
    {
        app.Logger.LogError("Request failed: {Type}", e.GetType().Name);
        ctx.Response.StatusCode = 500; await ctx.Response.WriteAsJsonAsync(ApiMessages.Error(ctx,"處理失敗，請稍後重試。","internal_error"));
    }
});
// Enforce the network boundary before cookie validation performs database work.
app.Use(async (ctx, next) =>
{
    using var lease = await perimeterLimiter.AcquireAsync(ctx, 1, ctx.RequestAborted);
    if (!lease.IsAcquired)
    {
        var wait = lease.TryGetMetadata(MetadataName.RetryAfter, out var retry) ? Math.Max(1, (int)Math.Ceiling(retry.TotalSeconds)) : 60;
        ctx.Response.StatusCode = 429;
        ctx.Response.Headers.RetryAfter = wait.ToString(System.Globalization.CultureInfo.InvariantCulture);
        await ctx.Response.WriteAsJsonAsync(ApiMessages.RateLimit(ctx, wait));
        return;
    }
    await next();
});
app.UseAuthentication();
app.UseAuthorization();
app.UseRateLimiter();
// Bound concurrent outbound work even when callers rotate identities/IPs.
var upstreamSlots = new SemaphoreSlim(4, 4);
app.Use(async (ctx, next) =>
{
    var upstream = ctx.Request.Path.StartsWithSegments("/api/videos") ||
        (ctx.Request.Path.StartsWithSegments("/api/subtitles") && ctx.Request.Path.Value!.EndsWith("/metadata", StringComparison.Ordinal));
    if (!upstream) { await next(); return; }
    if (!await upstreamSlots.WaitAsync(0, ctx.RequestAborted))
    {
        ctx.Response.StatusCode = 429;
        ctx.Response.Headers.RetryAfter = "10";
        await ctx.Response.WriteAsJsonAsync(ApiMessages.RateLimit(ctx, 10));
        return;
    }
    using var deadline = CancellationTokenSource.CreateLinkedTokenSource(ctx.RequestAborted);
    deadline.CancelAfter(TimeSpan.FromSeconds(90));
    var original = ctx.RequestAborted;
    try { ctx.RequestAborted = deadline.Token; await next(); }
    catch (OperationCanceledException) when (!original.IsCancellationRequested)
    { throw new AppError(504, "服務處理逾時，請稍後重試或縮短字幕。", "timeout"); }
    finally { ctx.RequestAborted = original; upstreamSlots.Release(); }
});
app.UseWhen(ctx => !ctx.Request.Path.StartsWithSegments("/api"), branch => branch.UseResponseCompression());
app.UseDefaultFiles();
app.UseStaticFiles(new StaticFileOptions
{
    OnPrepareResponse = ctx => ctx.Context.Response.Headers.CacheControl =
        ctx.Context.Request.Path.StartsWithSegments("/assets")
            ? "public,max-age=31536000,immutable"
            : "no-cache"
});

// Serve the guide before the SPA fallback handles extensionless paths.
app.MapMethods("/guide/", new[] { "GET", "HEAD" }, (HttpContext ctx) =>
{
    var path = Path.Combine(app.Environment.WebRootPath ?? Path.Combine(app.Environment.ContentRootPath, "wwwroot"), "guide", "index.html");
    ctx.Response.Headers.CacheControl = "no-cache";
    return File.Exists(path) ? Results.File(path, "text/html; charset=utf-8") : Results.NotFound();
});

// Resolve bookmarks from the two former language-specific guide pages.
foreach (var oldGuide in new[] { "/guide/en", "/guide/zh-TW" })
{
    app.MapMethods(oldGuide, new[] { "GET", "HEAD" }, () => Results.Redirect("/guide/", permanent: true));
    app.MapMethods(oldGuide + "/index.html", new[] { "GET", "HEAD" }, () => Results.Redirect("/guide/", permanent: true));
}

app.MapGet("/api/health", () => new { status = "ok", features = new[] { "captions", "timeline", "search" } });
app.MapGet("/api/ready", async (Store store, CancellationToken ct) =>
{
    try { await store.CheckReady(ct); return Results.Ok(new { status = "ready" }); }
    catch (Exception e) when (e is DbException or AppError) { return Results.Json(new { status = "database_unavailable" }, statusCode: 503); }
});
app.MapPost("/api/auth/register", async (Credentials input, Store store, IPasswordHasher<Account> hasher, HttpContext ctx, CancellationToken ct) =>
{
    var name = ValidateUsername(input.Username);
    AccountSecurity.ValidateNewPassword(input.Password);
    var user = new Account(Guid.NewGuid().ToString("N"), Guid.NewGuid().ToString("N") + "@local.invalid", name, "");
    user = user with { PasswordHash = hasher.HashPassword(user, input.Password) };
    await store.Add(user, ct);
    await SignIn(ctx, user);
    return Results.Ok(new { user.Id, user.Name, username = user.Name });
}).RequireRateLimiting("auth");
app.MapPost("/api/auth/login", async (Credentials input, Store store, IPasswordHasher<Account> hasher, HttpContext ctx, CancellationToken ct) =>
{
    var name = ValidateUsername(input.Username);
    if (string.IsNullOrEmpty(input.Password) || input.Password.Length > 128) throw new AppError(400, "請輸入有效密碼。");
    var user = await store.Find(name, ct);
    // Perform password hashing even for missing accounts to reduce timing differences.
    var check = user ?? new Account("", "", "", DummyPassword.Hash);
    if (hasher.VerifyHashedPassword(check, check.PasswordHash, input.Password) == PasswordVerificationResult.Failed || user is null)
        throw new AppError(401, "使用者名稱或密碼不正確。");
    await SignIn(ctx, user);
    return Results.Ok(new { user.Id, user.Name, username = user.Name });
}).RequireRateLimiting("auth");
app.MapPost("/api/auth/logout", async (HttpContext ctx) => { await ctx.SignOutAsync(); return Results.NoContent(); });
app.MapGet("/api/auth/me", (HttpContext ctx) => new { id = Owner(ctx), name = ctx.User.Identity!.Name, username = ctx.User.Identity!.Name }).RequireAuthorization();

app.MapPost("/api/account/username", async (ChangeUsernameRequest input, Store store, IPasswordHasher<Account> hasher, HttpContext ctx, CancellationToken ct) =>
{
    var account=CurrentAccount(ctx);
    VerifyCurrentPassword(account,input.CurrentPassword,hasher);
    var name=ValidateUsername(input.Username);
    if(!await store.ChangeUsername(account.Id,account.PasswordHash,name,ct))
        throw new AppError(409,"帳號驗證已變更，請重新登入後再試。","credentials_changed");
    var updated=account with {Name=name};
    await SignIn(ctx,updated);
    return Results.Ok(new {updated.Id,updated.Name,username=updated.Name});
}).RequireAuthorization().RequireRateLimiting("account");

app.MapPost("/api/account/password", async (ChangePasswordRequest input, Store store, IPasswordHasher<Account> hasher, HttpContext ctx, CancellationToken ct) =>
{
    var account = CurrentAccount(ctx);
    VerifyCurrentPassword(account,input.CurrentPassword,hasher);
    AccountSecurity.ValidateNewPassword(input.NewPassword);
    if (hasher.VerifyHashedPassword(account,account.PasswordHash,input.NewPassword) != PasswordVerificationResult.Failed)
        throw new AppError(400,"新密碼不可與目前密碼相同。","password_unchanged");
    if (!await store.ChangePassword(account.Id,account.PasswordHash,hasher.HashPassword(account,input.NewPassword),ct))
        throw new AppError(409,"帳號驗證已變更，請重新登入後再試。","credentials_changed");
    await ctx.SignOutAsync();
    return Results.NoContent();
}).RequireAuthorization().RequireRateLimiting("account");

app.MapDelete("/api/account", async ([FromBody] DeleteAccountRequest input, Store store, IPasswordHasher<Account> hasher, HttpContext ctx, CancellationToken ct) =>
{
    var account = CurrentAccount(ctx);
    VerifyCurrentPassword(account,input.CurrentPassword,hasher);
    if (!string.Equals(input.ConfirmUsername,account.Name,StringComparison.Ordinal))
        throw new AppError(400,"請輸入完整使用者名稱以確認刪除帳號。","account_confirmation_required");
    if (!await store.DeleteAccount(account.Id,account.PasswordHash,ct))
        throw new AppError(409,"帳號驗證已變更，請重新登入後再試。","credentials_changed");
    await ctx.SignOutAsync();
    return Results.NoContent();
}).RequireAuthorization().RequireRateLimiting("account");

app.MapPost("/api/videos/inspect", async (InspectRequest request, VideoService videos, CancellationToken ct) =>
    await videos.Inspect(request.Url, ct)).RequireRateLimiting("inspect");
app.MapPost("/api/videos/captions", async (CaptionRequest request, VideoService videos, HttpContext ctx, GuestSession guests, IMemoryCache cache, CancellationToken ct) =>
{
    var id = VideoService.ParseId(request.Url);
    if (string.IsNullOrWhiteSpace(request.SourceLanguage) || request.SourceLanguage.Length > 30)
        throw new AppError(400, "請選擇原始字幕語言。");
    var result = await videos.Captions(id, request.SourceLanguage, ct);
    var subtitle = new SavedSubtitle(Guid.NewGuid().ToString("N"), id, result.Title, request.SourceLanguage, result.Captions, DateTime.UtcNow,
        ChannelName: result.ChannelName, ThumbnailUrl: result.ThumbnailUrl);
    var owner = ctx.User.FindFirstValue(ClaimTypes.NameIdentifier);
    cache.Set(subtitle.Id, new SubtitleDraft(owner, subtitle, owner is null ? guests.Read(ctx) : null), new MemoryCacheEntryOptions { Size = 1, AbsoluteExpirationRelativeToNow = TimeSpan.FromHours(1) });
    return Results.Ok(new { draftId = subtitle.Id, videoId = id, title = result.Title, sourceLanguage = request.SourceLanguage, captions = result.Captions, channelName = result.ChannelName, thumbnailUrl = result.ThumbnailUrl });
}).RequireRateLimiting("inspect");
app.MapPost("/api/subtitles", async (SaveSubtitleRequest input, HttpContext ctx, GuestSession guests, IMemoryCache cache, Store store, CancellationToken ct) =>
{
    if (string.IsNullOrEmpty(input.DraftId) || !cache.TryGetValue<SubtitleDraft>(input.DraftId, out var draft) || !draft!.CanSave(Owner(ctx), guests.Read(ctx)))
        throw new AppError(404, "字幕暫存不存在或已過期，請重新讀取字幕後儲存。");
    return Results.Ok(new { id = await store.SaveSubtitle(Owner(ctx), draft.Subtitle, ct) });
}).RequireAuthorization();
app.MapGet("/api/subtitles", async (HttpContext ctx, Store store, CancellationToken ct) => await store.ListSubtitles(Owner(ctx), ct)).RequireAuthorization();
app.MapGet("/api/subtitles/{id}", async (string id, HttpContext ctx, Store store, CancellationToken ct) =>
    await store.GetSubtitle(Owner(ctx), id, ct) is {} subtitle ? Results.Ok(subtitle) : Results.NotFound()).RequireAuthorization();
app.MapPost("/api/subtitles/{id}/metadata", async (string id, HttpContext ctx, Store store, VideoService videos, CancellationToken ct) =>
{
    var owner = Owner(ctx);
    var subtitle = await store.GetSubtitle(owner, id, ct);
    if (subtitle is null) return Results.NotFound();
    if (!string.IsNullOrWhiteSpace(subtitle.ChannelName))
        return Results.Ok(new { id, subtitle.VideoId, subtitle.ChannelName, subtitle.ThumbnailUrl });
    var metadata = await videos.Metadata(subtitle.VideoId, ct);
    if (!await store.UpdateSubtitleMetadata(owner, id, metadata, ct)) return Results.NotFound();
    return Results.Ok(new { id, metadata.VideoId, metadata.ChannelName, metadata.ThumbnailUrl });
}).RequireAuthorization().RequireRateLimiting("inspect");
app.MapDelete("/api/subtitles/{id}", async (string id, HttpContext ctx, Store store, IMemoryCache cache, CancellationToken ct) =>
{
    var owner = Owner(ctx);
    var removed = await store.RemoveSubtitle(owner, id, ct);
    // Keep a fresh owned draft so the reader can save again without fetching YouTube.
    var draft = removed with { Id = Guid.NewGuid().ToString("N"), CreatedAt = DateTime.UtcNow, CategoryId = null };
    cache.Set(draft.Id, new SubtitleDraft(owner, draft), new MemoryCacheEntryOptions { Size = 1, AbsoluteExpirationRelativeToNow = TimeSpan.FromHours(1) });
    return Results.Ok(new { draftId = draft.Id });
}).RequireAuthorization();
app.MapGet("/api/categories", async (HttpContext ctx, Store store, CancellationToken ct) => await store.ListCategories(Owner(ctx), ct)).RequireAuthorization();
app.MapPost("/api/categories", async (CategoryRequest input, HttpContext ctx, Store store, CancellationToken ct) =>
    await store.PutCategory(Owner(ctx), null, input.Name, ct)).RequireAuthorization().RequireRateLimiting("inspect");
app.MapPut("/api/categories/{id}", async (string id, CategoryRequest input, HttpContext ctx, Store store, CancellationToken ct) =>
    await store.PutCategory(Owner(ctx), id, input.Name, ct)).RequireAuthorization();
app.MapDelete("/api/categories/{id}", async (string id, HttpContext ctx, Store store, CancellationToken ct) => {
    await store.DeleteCategory(Owner(ctx), id, ct); return Results.NoContent();
}).RequireAuthorization();
app.MapPut("/api/subtitles/{id}/category", async (string id, AssignCategoryRequest input, HttpContext ctx, Store store, CancellationToken ct) => {
    await store.AssignCategory(Owner(ctx), id, input.CategoryId, ct); return Results.NoContent();
}).RequireAuthorization();
if (app.Configuration.GetValue("Database:Initialize", true))
{
    try { await app.Services.GetRequiredService<Store>().Init(CancellationToken.None); }
    catch (Exception e) { app.Logger.LogWarning("Database initialization unavailable ({Type}); configure the database and restart.", e.GetType().Name); if (!app.Environment.IsDevelopment()) throw new InvalidOperationException("Database initialization failed; check deployment database settings."); }
}
// Unknown API routes must keep returning 404 instead of the SPA HTML.
app.MapFallback(async (HttpContext ctx) =>
{
    var path = ctx.Request.Path.Value ?? "";
    var reader = System.Text.RegularExpressions.Regex.IsMatch(path, @"^/videos/[a-zA-Z0-9_-]{11}/?$");
    if ((path != "/" && path != "/favorites" && path != "/favorites/" && !reader) || !(HttpMethods.IsGet(ctx.Request.Method) || HttpMethods.IsHead(ctx.Request.Method)))
        return Results.NotFound();
    var index = Path.Combine(app.Environment.WebRootPath ?? Path.Combine(app.Environment.ContentRootPath, "wwwroot"), "index.html");
    ctx.Response.Headers.CacheControl = "no-cache";
    if (!File.Exists(index)) return Results.NotFound();
    var html = await File.ReadAllTextAsync(index, ctx.RequestAborted);
    if (path != "/") html = html.Replace("name=\"robots\" content=\"index, follow\"", "name=\"robots\" content=\"noindex, nofollow\"");
    return Results.Content(html, "text/html; charset=utf-8");
});
app.Run();

static string Owner(HttpContext ctx) => ctx.User.FindFirstValue(ClaimTypes.NameIdentifier) ?? throw new AppError(401, "請先登入。");
static Account CurrentAccount(HttpContext ctx) => ctx.Items[typeof(Account)] as Account ?? throw new AppError(401,"登入已失效，請重新登入。","unauthorized");
static void VerifyCurrentPassword(Account account, string? password, IPasswordHasher<Account> hasher)
{
    if (string.IsNullOrEmpty(password) || password.Length > 128 || hasher.VerifyHashedPassword(account,account.PasswordHash,password) == PasswordVerificationResult.Failed)
        throw new AppError(403,"目前密碼不正確。","incorrect_current_password");
}
static string ValidateUsername(string? username)
{
    username = username?.Trim();
    if (string.IsNullOrWhiteSpace(username) || username.Length > 60 || username.Any(char.IsControl))
        throw new AppError(400, "使用者名稱需為 1–60 個字元，不可包含控制字元。");
    return username;
}
static Task SignIn(HttpContext ctx, Account user) {
    return ctx.SignInAsync(
    CookieAuthenticationDefaults.AuthenticationScheme,
    new ClaimsPrincipal(new ClaimsIdentity(new[] {
        new Claim(ClaimTypes.NameIdentifier, user.Id), new Claim(ClaimTypes.Name, user.Name), new Claim(AccountSecurity.StampClaim,AccountSecurity.Stamp(user))
    }, CookieAuthenticationDefaults.AuthenticationScheme)));
}

public record InspectRequest(string Url);
public record CaptionRequest(string Url, string SourceLanguage);
public partial class Program;
internal static class DummyPassword
{
    public static readonly string Hash = new PasswordHasher<Account>(
        Microsoft.Extensions.Options.Options.Create(new PasswordHasherOptions { IterationCount = 210_000 }))
        .HashPassword(new Account("", "", "", ""), Guid.NewGuid().ToString());
}







