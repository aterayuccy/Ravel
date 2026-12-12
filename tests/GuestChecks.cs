using CaptionExtracter;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.FileProviders;
using System.Security.Claims;

static class GuestChecks
{
    public static void Run(Action<bool, string> check)
    {
        var protection = new EphemeralDataProtectionProvider();
        var sessions = new GuestSession(protection, new TestEnvironment());
        var first = new DefaultHttpContext();
        check(sessions.Read(first) is null, "Missing guest cookie grants no draft access");
        var guest = sessions.Ensure(first);
        var header = first.Response.Headers.SetCookie.ToString();
        var cookie = header.Split(';')[0];
        check(header.Contains("httponly", StringComparison.OrdinalIgnoreCase)
            && header.Contains("samesite=strict", StringComparison.OrdinalIgnoreCase)
            && header.Contains("secure", StringComparison.OrdinalIgnoreCase),
            "Production guest cookie is HttpOnly, Secure and SameSite Strict");
        check(sessions.Read(first) == guest, "Guest identity is available within its creation request");

        var next = new DefaultHttpContext();
        next.Request.Headers.Cookie = cookie;
        check(sessions.Read(next) == guest && sessions.Ensure(next) == guest,
            "Guest identity survives subsequent requests and cookie renewal");
        next.User = new ClaimsPrincipal(new ClaimsIdentity([
            new Claim(ClaimTypes.NameIdentifier, "signed-in-user")], "test"));
        check(sessions.Read(next) == guest, "Signing in retains the guest identity for saving read subtitles");

        var another = new DefaultHttpContext();
        var otherGuest = sessions.Ensure(another);
        check(otherGuest != guest, "Different browsers receive distinct guest identities");
        var tampered = new DefaultHttpContext();
        var chars = cookie.ToCharArray();
        var midpoint = chars.Length / 2;
        chars[midpoint] = chars[midpoint] == 'A' ? 'B' : 'A';
        tampered.Request.Headers.Cookie = new string(chars);
        check(sessions.Read(tampered) is null && sessions.Ensure(tampered) != guest,
            "Tampered cookie cannot recover or impersonate a guest identity");
        var malformed = new DefaultHttpContext();
        malformed.Request.Headers.Cookie = "caption.guest=not-a-valid-token";
        check(sessions.Read(malformed) is null, "Malformed guest cookie is rejected without a server error");
        var expired = new DefaultHttpContext();
        var protector = protection.CreateProtector("CaptionExtracter.Guest.v1").ToTimeLimitedDataProtector();
        expired.Request.Headers.Cookie = "caption.guest=" + protector.Protect(guest, DateTimeOffset.UtcNow.AddMinutes(-1));
        check(sessions.Read(expired) is null, "Expired guest cookies cannot save drafts");

        var subtitle = new SavedSubtitle("draft", "Y-lawBXkuJI", "Guest read", "zh", [new(12, 2, "字幕")], DateTime.UtcNow);
        var draft = new SubtitleDraft(null, subtitle, guest);
        check(draft.CanSave("signed-in-user", guest), "Matching guest can save after signing in");
        check(!draft.CanSave("signed-in-user", otherGuest) && !draft.CanSave("signed-in-user", null),
            "Knowing a draft ID does not grant another browser access");
        check(!new SubtitleDraft(null, subtitle).CanSave("signed-in-user", null),
            "Unowned drafts without a guest identity cannot be saved");
        var owned = new SubtitleDraft("owner", subtitle, guest);
        check(owned.CanSave("owner", null) && !owned.CanSave("someone-else", guest),
            "Account-owned drafts remain private even when a guest cookie matches");
    }

    private sealed class TestEnvironment : IWebHostEnvironment
    {
        public string EnvironmentName { get; set; } = "Production";
        public string ApplicationName { get; set; } = "CaptionExtracter.Checks";
        public string ContentRootPath { get; set; } = "";
        public IFileProvider ContentRootFileProvider { get; set; } = new NullFileProvider();
        public string WebRootPath { get; set; } = "";
        public IFileProvider WebRootFileProvider { get; set; } = new NullFileProvider();
    }
}
