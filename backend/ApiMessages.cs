namespace CaptionExtracter;

public static class ApiMessages
{
    private static readonly Dictionary<string,string> English = new(StringComparer.Ordinal)
    {
        ["請從網站介面提交要求。"] = "Please submit this request through the website.",
        ["服務處理逾時，請稍後重試或縮短字幕。"] = "The request timed out. Please try again later.",
        ["資料庫暫時無法連線，請稍後再試。"] = "The database is temporarily unavailable. Please try again later.",
        ["提交內容格式不正確或過大。"] = "The submitted data is invalid or too large.",
        ["處理失敗，請稍後重試。"] = "The request could not be completed. Please try again later.",
        [AccountSecurity.PasswordRequirements] = "Use 10–128 characters with at least one English letter and one digit.",
        ["請輸入有效密碼。"] = "Please enter a valid password.",
        ["使用者名稱或密碼不正確。"] = "The username or password is incorrect.",
        ["請選擇原始字幕語言。"] = "Please select an available subtitle language.",
        ["字幕暫存不存在或已過期，請重新讀取字幕後儲存。"] = "The subtitle draft is missing or has expired. Read the subtitles again before saving.",
        ["請先登入。"] = "Please sign in first.",
        ["使用者名稱需為 1–60 個字元，不可包含控制字元。"] = "Your username must be 1–60 characters long and cannot contain control characters.",
        ["此使用者名稱已有人使用，請換一個名稱或登入。"] = "This username is already taken. Choose another username or sign in.",
        ["這份字幕已不在收藏中，請重新整理收藏。"] = "These subtitles are no longer saved. Refresh your collection.",
        ["分類名稱需為 1–40 個字元，且不可使用「全部收藏」或「未分類」。"] = "Category names must be 1–40 characters long. All favorites and Uncategorized are reserved names.",
        ["找不到這個分類，請重新整理收藏。"] = "This category was not found. Refresh your collection.",
        ["已有同名分類，請使用其他名稱。"] = "A category with this name already exists. Please choose another name.",
        ["找不到這份字幕或分類，請重新整理收藏。"] = "These subtitles or this category were not found. Refresh your collection.",
        ["尚未設定資料庫連線。請參閱 README。"] = "The database connection has not been configured. Please contact the site administrator.",
        ["PostgreSQL 連線設定格式不正確。"] = "The database connection configuration is invalid. Please contact the site administrator.",
        ["僅支援 PostgreSQL。請將 Database__Provider 設為 Postgres 並更新資料庫連線。"] = "Only PostgreSQL is supported. Set Database__Provider to Postgres and update the database connection.",
        ["請輸入有效的 HTTPS YouTube 影片網址。"] = "Please enter a valid HTTPS YouTube video URL.",
        ["僅接受 YouTube watch、youtu.be、shorts 或 live 影片網址。"] = "Please use a YouTube watch, youtu.be, Shorts, or live video URL.",
        ["找不到所選語言的字幕，請重新讀取影片並選擇其他字幕語言。"] = "Subtitles are not available in the selected language. Read the video again and choose another language.",
        ["YouTube 要求驗證這台伺服器是否為機器人，目前無法從網站主機讀取字幕。重複點擊不會解除限制；已儲存的字幕仍可閱讀。"] = "YouTube requires bot verification for this server, so the site cannot read subtitles right now. Repeated attempts will not remove the restriction. Saved subtitles are still available.",
        ["YouTube 暫時限制網站主機的讀取流量，並非你的本站操作次數超限。請稍後再試；已儲存的字幕仍可閱讀。"] = "YouTube is temporarily limiting requests from this site's server, not your activity on this site. Please try again later. Saved subtitles are still available.",
        ["YouTube 未提供這支影片的資料，可能是影片限制，或網站主機的存取遭拒。請先確認影片能否在 YouTube 正常播放。"] = "YouTube did not provide this video's data. The video may be restricted or access from this server may be blocked. Check whether it plays on YouTube.",
        ["網站未能讀取 YouTube 影片或字幕。請稍後再試；若持續失敗，請回報影片網址。"] = "The site could not read this YouTube video or its subtitles. Please try again later. If the problem continues, report the video URL.",
        ["目前密碼不正確。"] = "Your current password is incorrect.",
        ["新密碼不可與目前密碼相同。"] = "Your new password must be different from your current password.",
        ["請輸入完整使用者名稱以確認刪除帳號。"] = "Enter your exact username to confirm account deletion.",
        ["帳號驗證已變更，請重新登入後再試。"] = "Your account credentials have changed. Please sign in again.",
        ["登入已失效，請重新登入。"] = "Your session has expired. Please sign in again.",
        ["你沒有權限執行此操作。"] = "You do not have permission to perform this action."
    };

    public static bool IsChinese(HttpContext context)
    {
        var language = context.Request.GetTypedHeaders().AcceptLanguage?
            .Where(value => (value.Quality ?? 1) > 0)
            .OrderByDescending(value => value.Quality ?? 1)
            .Select(value => value.Value.Value)
            .FirstOrDefault(value => value is not null && (value.StartsWith("zh",StringComparison.OrdinalIgnoreCase) || value.StartsWith("en",StringComparison.OrdinalIgnoreCase)));
        return language?.StartsWith("zh",StringComparison.OrdinalIgnoreCase) == true;
    }

    public static object Error(HttpContext context, string chinese, string? code = null)
    {
        var english = English.GetValueOrDefault(chinese, "The request could not be completed. Please try again later.");
        return new { error = IsChinese(context) ? chinese : english, errorEn = english, errorZh = chinese, code };
    }

    public static object RateLimit(HttpContext context, int wait)
    {
        var path = context.Request.Path;
        var action = path.StartsWithSegments("/api/auth") ? "登入或註冊" : path.StartsWithSegments("/api/account") ? "帳號管理"
            : path.StartsWithSegments("/api/videos") ? "讀取影片字幕" : "操作";
        var chinese = $"{action}次數已達本站短時間限制，請於 {wait} 秒後再試。";
        var english = $"Too many requests to this site. Please try again in {wait} seconds.";
        return new { error = IsChinese(context) ? chinese : english, errorEn = english, errorZh = chinese, code = "local_rate_limit", retryAfterSeconds = wait };
    }
}
