using CaptionExtracter;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging;
using System.Net;
using System.Text;
using System.Text.Json;

var passed = 0;
void Check(bool value, string name)
{
    if (!value) throw new Exception("FAIL: " + name);
    Console.WriteLine("PASS: " + name);
    passed++;
}
void Rejected(Action action, string name)
{
    try { action(); } catch (AppError e) when (e.Status == 400) { Check(true, name); return; }
    throw new Exception("FAIL: " + name);
}
foreach (var invalid in new string?[] { null, "", "abcd12345", "abcdefghij", "1234567890", "123456789!", "abcdefghi０", "中文12345678", new string('x',128)+"1" })
    Rejected(() => AccountSecurity.ValidateNewPassword(invalid), "Reject a new password outside the length or letter/digit rules");
AccountSecurity.ValidateNewPassword("abcdefghI1");
AccountSecurity.ValidateNewPassword("中文#A123456");
AccountSecurity.ValidateNewPassword(new string('x',127)+"1");
Check(true, "New passwords accept 10–128 characters with optional symbols and Unicode");
foreach (var url in new[] { "https://youtube.com/watch?v=dQw4w9WgXcQ", "https://youtu.be/dQw4w9WgXcQ?t=10", "https://www.youtube.com/shorts/dQw4w9WgXcQ" })
    Check(VideoService.ParseId(url) == "dQw4w9WgXcQ", "Accept known YouTube URL form: " + url);
foreach (var url in new[] { "https://youtube.com.evil.test/watch?v=dQw4w9WgXcQ", "http://127.0.0.1/private", "https://youtube.com@evil.test/watch?v=dQw4w9WgXcQ", "https://youtube.com:444/watch?v=dQw4w9WgXcQ", "https://youtu.be/invalid", "file:///etc/passwd" })
    Rejected(() => VideoService.ParseId(url), "Reject unsafe URL: " + url);
var pg = new Npgsql.NpgsqlConnectionStringBuilder(Database.PostgresConnectionString("postgresql://tester:p%40ss%3Aword@db.example.test/neondb?sslmode=require"));
Check(pg.Host=="db.example.test" && pg.Port==5432 && pg.Username=="tester" && pg.Password=="p@ss:word" && pg.Database=="neondb", "Parse PostgreSQL URI without losing escaped credentials");
Check(pg.SslMode==Npgsql.SslMode.VerifyFull && pg.MaxPoolSize==10, "Cloud database verifies TLS identity and limits connection pool");
using var localConfig = new ConfigurationManager();
localConfig["ConnectionStrings:Database"] = "Host=127.0.0.1;Database=caption_local;Username=caption;SSL Mode=Disable";
using (var localDb = Database.Connect(localConfig))
    Check(localDb is Npgsql.NpgsqlConnection && localDb.Database == "caption_local", "Default to PostgreSQL without a provider setting");
localConfig["Database:Provider"] = "MySql";
try
{
    using var legacyDb = Database.Connect(localConfig);
    throw new Exception("FAIL: Unsupported database provider was accepted");
}
catch (AppError e)
{
    Check(e.Status == 503 && e.Code == "invalid_database_provider", "Reject stale provider settings before connecting");
}
Check(VideoService.DescribeFailure(new Exception("Sign in to confirm you’re not a bot")).Code == "youtube_bot_check", "Identify upstream bot verification");
Check(VideoService.DescribeFailure(new HttpRequestException("upstream", null, HttpStatusCode.TooManyRequests)).Code == "youtube_rate_limit", "Distinguish upstream rate limit from local quota");
Check(!VideoService.DescribeFailure(new Exception("secret upstream URL")).Message.Contains("secret"), "Do not expose upstream error details");
Check(VideoService.ThumbnailUrl("F7WEN5wOGZs","https://i.ytimg.com/vi/F7WEN5wOGZs/maxresdefault.jpg").EndsWith("/maxresdefault.jpg"),
    "Accept the YouTube thumbnail host allowed by the image policy");
foreach(var unsafeThumbnail in new[] { "http://i.ytimg.com/unsafe.jpg", "https://evil.example/track.jpg", "https://i.ytimg.com:444/image.jpg", "https://name@i.ytimg.com/image.jpg" })
    Check(VideoService.ThumbnailUrl("F7WEN5wOGZs",unsafeThumbnail)=="https://i.ytimg.com/vi/F7WEN5wOGZs/hqdefault.jpg",
        "Unsafe thumbnail sources fall back to the public YouTube thumbnail");
if (args.Contains("--youtube") && !args.Contains("--subtitles"))
{
    using var log = Microsoft.Extensions.Logging.LoggerFactory.Create(b => Microsoft.Extensions.Logging.ConsoleLoggerExtensions.AddConsole(b));
    var videos = new VideoService(log.CreateLogger<VideoService>());
    using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(60));
    var video = await videos.Inspect("https://www.youtube.com/watch?v=Y-lawBXkuJI", timeout.Token);
    Check(!string.IsNullOrWhiteSpace(video.Title) && !string.IsNullOrWhiteSpace(video.ChannelName),
        "Video cards receive the actual title and channel name");
    Check(Uri.TryCreate(video.ThumbnailUrl, UriKind.Absolute, out var thumbnail) && thumbnail.Scheme == "https",
        "Video cards receive an HTTPS thumbnail URL");
    Console.WriteLine($"Video {video.Id}: {video.Tracks.Length} subtitle tracks");
    if(video.Tracks.Length>0) {
        var captions=await videos.Captions(video.Id,video.Tracks[0].Code,timeout.Token);
        Console.WriteLine($"Read {captions.Captions.Length} captions ({video.Tracks[0].Code})");
    }
}
if (args.Contains("--subtitles")) await SubtitleChecks.Run(args.Contains("--youtube"));
if (args.Contains("--account")) await AccountChecks.Run();
GuestChecks.Run(Check);
Console.WriteLine($"{passed} checks passed.");


