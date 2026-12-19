using CaptionExtracter;
using Microsoft.Extensions.Configuration;

using System.Net;
using System.Net.Http.Json;
using System.Text.Json;

static class SubtitleChecks
{
    public static async Task Run(bool youtube = false)
    {
        var config = new ConfigurationBuilder().AddJsonFile(Path.GetFullPath("backend/appsettings.Development.json"), optional:true).AddEnvironmentVariables().Build();
        var store = new Store(config);
        var created = new List<string>();
        var credentials = new List<Credentials>();
        using var a = new HttpClient(new HttpClientHandler { CookieContainer = new CookieContainer() }) { BaseAddress = new(Environment.GetEnvironmentVariable("CHECKS_BASE_URL") ?? "http://127.0.0.1:5080") };
        using var b = new HttpClient(new HttpClientHandler { CookieContainer = new CookieContainer() }) { BaseAddress = a.BaseAddress };
        void Assert(bool ok, string message) { if (!ok) throw new Exception(message); Console.WriteLine("PASS: " + message); }
        try
        {
            await store.Init(default);
            await store.Init(default);
            await store.CheckReady(default);
            Assert(true,"Collection metadata migrations can run repeatedly");
            foreach(var client in new[] {a,b})
            {
                client.DefaultRequestHeaders.Add("X-Caption-Request","1");
                var login = new Credentials("subtitle_check_" + Guid.NewGuid().ToString("N"), "A1" + Guid.NewGuid().ToString("N")[..8]);
                var response = await client.PostAsJsonAsync("/api/auth/register", login);
                response.EnsureSuccessStatusCode();
                created.Add((await response.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetString()!);
                credentials.Add(login);
            }
            Assert(created.Count == 2, "Registration accepts 10-character alphanumeric passwords without symbols");
            var data = new SavedSubtitle(Guid.NewGuid().ToString("N"),"F7WEN5wOGZs","Subtitle test","zh-TW",[new(9.5,2.25,"字幕測試")],DateTime.UtcNow,
                ChannelName:"收藏測試頻道",ThumbnailUrl:"https://i.ytimg.com/vi/F7WEN5wOGZs/maxresdefault.jpg");
            var id = await store.SaveSubtitle(created[0],data,default);
            var duplicate = await store.SaveSubtitle(created[0],data with {Id=Guid.NewGuid().ToString("N")},default);
            Assert(id == duplicate,"Repeated save keeps one collection entry");
            var loaded=await a.GetFromJsonAsync<SavedSubtitle>("/api/subtitles/"+id);
            Assert(loaded!.Captions.SequenceEqual(data.Captions) && loaded.SourceLanguage==data.SourceLanguage,"Saved subtitles retain exact text, language and timestamps");
            Assert(loaded.ChannelName==data.ChannelName && loaded.ThumbnailUrl==data.ThumbnailUrl,
                "Saved subtitle details retain channel and thumbnail metadata");
            Assert((await a.GetFromJsonAsync<JsonElement[]>("/api/subtitles"))!.Length==1,"Owner sees saved collection");
            var listed=(await a.GetFromJsonAsync<JsonElement[]>("/api/subtitles"))![0];
            Assert(listed.GetProperty("videoId").GetString()==data.VideoId && listed.GetProperty("channelName").GetString()==data.ChannelName &&
                listed.GetProperty("thumbnailUrl").GetString()==data.ThumbnailUrl,"Collection cards receive persisted video, channel and thumbnail metadata");
            var cachedMetadata=await a.PostAsJsonAsync($"/api/subtitles/{id}/metadata",new {});
            cachedMetadata.EnsureSuccessStatusCode();
            Assert((await cachedMetadata.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("channelName").GetString()==data.ChannelName,
                "Metadata endpoint reuses saved channel data without calling YouTube");
            await store.SaveSubtitle(created[0],data with {Id=Guid.NewGuid().ToString("N"),ChannelName=null,ThumbnailUrl=null},default);
            var preserved=await store.GetSubtitle(created[0],id,default);
            Assert(preserved!.ChannelName==data.ChannelName && preserved.ThumbnailUrl==data.ThumbnailUrl,
                "Older drafts without metadata do not erase saved channel and thumbnail");
            Assert((await b.GetFromJsonAsync<JsonElement[]>("/api/subtitles"))!.Length==0,"Other account cannot list owner's collection");
            Assert((await b.GetAsync("/api/subtitles/"+id)).StatusCode==HttpStatusCode.NotFound,"Other account cannot read owner's subtitle");
            Assert((await b.PostAsJsonAsync($"/api/subtitles/{id}/metadata",new {})).StatusCode==HttpStatusCode.NotFound,
                "Other accounts cannot refresh or read owner metadata");
            Assert((await b.PostAsJsonAsync("/api/subtitles",new {draftId=id})).StatusCode==HttpStatusCode.NotFound,"Saving requires an owned server draft");
            Assert(loaded.CategoryId is null,"Existing subtitles start uncategorized");
            var categoryResponse=await a.PostAsJsonAsync("/api/categories",new {name="程式學習"});categoryResponse.EnsureSuccessStatusCode();
            var category=(await categoryResponse.Content.ReadFromJsonAsync<SubtitleCategory>())!;
            Assert((await b.GetFromJsonAsync<SubtitleCategory[]>("/api/categories"))!.Length==0,"Categories are owner-private");
            Assert((await a.PostAsJsonAsync("/api/categories",new {name=" 程式學習 "})).StatusCode==HttpStatusCode.Conflict,"Duplicate category rejected");
            Assert((await a.PostAsJsonAsync("/api/categories",new {name="未分類"})).StatusCode==HttpStatusCode.BadRequest,"Reserved category rejected");
            Assert((await a.PutAsJsonAsync($"/api/subtitles/{id}/category",new {categoryId=category.Id})).IsSuccessStatusCode,"Assign category");
            Assert((await a.GetFromJsonAsync<SavedSubtitle>("/api/subtitles/"+id))!.CategoryId==category.Id,"Category persists on reopen");
            await store.SaveSubtitle(created[0],data with {Id=Guid.NewGuid().ToString("N")},default);
            Assert((await a.GetFromJsonAsync<SavedSubtitle>("/api/subtitles/"+id))!.CategoryId==category.Id,"Repeated save preserves category");
            var secondId=await store.SaveSubtitle(created[1],data with {Id=Guid.NewGuid().ToString("N")},default);
            Assert((await b.PutAsJsonAsync($"/api/subtitles/{secondId}/category",new {categoryId=category.Id})).StatusCode==HttpStatusCode.NotFound,"Cannot use another owner's category");
            Assert((await b.PutAsJsonAsync($"/api/subtitles/{id}/category",new {categoryId=(string?)null})).StatusCode==HttpStatusCode.NotFound,"Cannot move another owner's subtitle");
            Assert((await b.PutAsJsonAsync($"/api/categories/{category.Id}",new {name="Changed"})).StatusCode==HttpStatusCode.NotFound,"Cannot rename another owner's category");
            Assert((await b.DeleteAsync($"/api/categories/{category.Id}")).StatusCode==HttpStatusCode.NotFound,"Cannot delete another owner's category");
            Assert((await a.PutAsJsonAsync($"/api/categories/{category.Id}",new {name="學習筆記"})).IsSuccessStatusCode,"Rename category");
            Assert((await a.GetFromJsonAsync<SubtitleCategory[]>("/api/categories"))![0].Name=="學習筆記","Rename persists");
            Assert((await a.PutAsJsonAsync($"/api/subtitles/{id}/category",new {categoryId=(string?)null})).IsSuccessStatusCode,"Return to uncategorized");
            await a.PutAsJsonAsync($"/api/subtitles/{id}/category",new {categoryId=category.Id});
            Assert((await a.DeleteAsync($"/api/categories/{category.Id}")).IsSuccessStatusCode,"Delete category");
            var after=(await a.GetFromJsonAsync<SavedSubtitle>("/api/subtitles/"+id))!;
            Assert(after.CategoryId is null && after.Captions.SequenceEqual(data.Captions),"Deleting category preserves subtitle and removes category");
            var retainedCategoryResponse = await a.PostAsJsonAsync("/api/categories", new { name = "保留分類" });
            retainedCategoryResponse.EnsureSuccessStatusCode();
            var retainedCategory = (await retainedCategoryResponse.Content.ReadFromJsonAsync<SubtitleCategory>())!;
            (await a.PutAsJsonAsync($"/api/subtitles/{id}/category", new { categoryId = retainedCategory.Id })).EnsureSuccessStatusCode();
            Assert((await b.DeleteAsync($"/api/subtitles/{id}")).StatusCode == HttpStatusCode.NotFound,
                "Other accounts cannot cancel the owner's saved subtitle");
            using (var anonymous = new HttpClient { BaseAddress = a.BaseAddress })
            {
                anonymous.DefaultRequestHeaders.Add("X-Caption-Request", "1");
                Assert((await anonymous.DeleteAsync($"/api/subtitles/{id}")).StatusCode == HttpStatusCode.Unauthorized,
                    "Guests cannot cancel saved subtitles");
                Assert((await anonymous.PostAsJsonAsync($"/api/subtitles/{id}/metadata",new {})).StatusCode==HttpStatusCode.Unauthorized,
                    "Guests cannot refresh saved subtitle metadata");
            }
            a.DefaultRequestHeaders.Remove("X-Caption-Request");
            try
            {
                Assert((await a.DeleteAsync($"/api/subtitles/{id}")).StatusCode == HttpStatusCode.Forbidden,
                    "Canceling a saved subtitle requires the CSRF request header");
                Assert((await a.PostAsJsonAsync($"/api/subtitles/{id}/metadata",new {})).StatusCode==HttpStatusCode.Forbidden,
                    "Metadata changes require the CSRF request header");
            }
            finally { a.DefaultRequestHeaders.Add("X-Caption-Request", "1"); }
            Assert((await a.GetAsync($"/api/subtitles/{id}")).IsSuccessStatusCode,
                "Rejected removal requests leave the subtitle intact");
            var removed = await a.DeleteAsync($"/api/subtitles/{id}");
            Assert(removed.StatusCode == HttpStatusCode.OK, "Owner can cancel a saved subtitle");
            var removedDraftId = (await removed.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("draftId").GetString()!;
            Assert((await a.GetFromJsonAsync<JsonElement[]>("/api/subtitles"))!.Length == 0,
                "Canceled subtitle disappears from the owner's collection");
            Assert((await a.GetAsync($"/api/subtitles/{id}")).StatusCode == HttpStatusCode.NotFound,
                "Canceled subtitle is no longer available as a saved item");
            Assert(!await store.UpdateSubtitleMetadata(created[0],id,new(data.VideoId,"Late refresh",data.ThumbnailUrl!),default),
                "Late metadata updates cannot recreate a canceled saved subtitle");
            Assert((await b.GetFromJsonAsync<SavedSubtitle>($"/api/subtitles/{secondId}"))!.Captions.SequenceEqual(data.Captions),
                "Canceling a saved subtitle leaves another account's copy intact");
            Assert((await a.GetFromJsonAsync<SubtitleCategory[]>("/api/categories"))!.Any(c => c.Id == retainedCategory.Id),
                "Canceling a saved subtitle preserves its category");
            Assert((await b.PostAsJsonAsync("/api/subtitles", new { draftId = removedDraftId })).StatusCode == HttpStatusCode.NotFound,
                "Another account cannot save a draft returned by cancellation");
            Assert((await a.DeleteAsync($"/api/subtitles/{id}")).StatusCode == HttpStatusCode.NotFound,
                "Canceling the same saved ID twice returns not found");
            var restored = await a.PostAsJsonAsync("/api/subtitles", new { draftId = removedDraftId });
            Assert(restored.IsSuccessStatusCode, "Owner can save again immediately without fetching YouTube");
            var restoredId = (await restored.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetString()!;
            var restoredSubtitle = (await a.GetFromJsonAsync<SavedSubtitle>($"/api/subtitles/{restoredId}"))!;
            Assert(restoredSubtitle.Captions.SequenceEqual(data.Captions) && restoredSubtitle.Title == data.Title &&
                restoredSubtitle.VideoId == data.VideoId && restoredSubtitle.SourceLanguage == data.SourceLanguage,
                "Saving again preserves the complete subtitle content and timing");
            Assert(restoredId != id && restoredSubtitle.CategoryId is null,
                "Saving again creates a new collection entry without a stale category assignment");
            Assert(restoredSubtitle.ChannelName==data.ChannelName && restoredSubtitle.ThumbnailUrl==data.ThumbnailUrl,
                "Canceling and saving again preserves channel and thumbnail metadata");
            var legacy = data with {Id=Guid.NewGuid().ToString("N"),SourceLanguage="en",ChannelName=null,ThumbnailUrl=null};
            var legacyId=await store.SaveSubtitle(created[0],legacy,default);
            var legacyLoaded=await store.GetSubtitle(created[0],legacyId,default);
            Assert(legacyLoaded!.ChannelName is null && legacyLoaded.ThumbnailUrl=="https://i.ytimg.com/vi/F7WEN5wOGZs/hqdefault.jpg",
                "Legacy saves can display a thumbnail before channel metadata is refreshed");
            Assert(!await store.UpdateSubtitleMetadata(created[1],legacyId,new(data.VideoId,"Unowned",data.ThumbnailUrl!),default),
                "Metadata persistence checks the owning account");
            Assert(await store.UpdateSubtitleMetadata(created[0],legacyId,new(data.VideoId,data.ChannelName!,data.ThumbnailUrl!),default),
                "Legacy saved metadata can be filled without re-reading captions");
            Assert((await store.GetSubtitle(created[0],legacyId,default))!.Captions.SequenceEqual(data.Captions),
                "Metadata refresh leaves original captions unchanged");
            if (youtube)
            {
                using var guest = new HttpClient(new HttpClientHandler { CookieContainer = new CookieContainer() })
                    { BaseAddress = a.BaseAddress, Timeout = TimeSpan.FromSeconds(90) };
                guest.DefaultRequestHeaders.Add("X-Caption-Request", "1");
                const string url = "https://www.youtube.com/watch?v=Y-lawBXkuJI";
                var inspect = await guest.PostAsJsonAsync("/api/videos/inspect", new { url });
                Assert(inspect.IsSuccessStatusCode, "Guest can inspect a real YouTube video (HTTP " + (int)inspect.StatusCode + ")");
                var info = (await inspect.Content.ReadFromJsonAsync<VideoInfo>())!;
                Assert(!string.IsNullOrWhiteSpace(info.Title) && !string.IsNullOrWhiteSpace(info.ChannelName) &&
                    Uri.TryCreate(info.ThumbnailUrl, UriKind.Absolute, out var thumbnail) && thumbnail.Scheme == "https",
                    "Guest receives video title, channel name and thumbnail for the result card");
                Assert(info.Tracks.Length > 0, "Guest receives available subtitle languages");
                var captions = await guest.PostAsJsonAsync("/api/videos/captions", new { url, sourceLanguage = info.Tracks[0].Code });
                Assert(captions.IsSuccessStatusCode, "Guest can read real captions (HTTP " + (int)captions.StatusCode + ")");
                var draft = await captions.Content.ReadFromJsonAsync<JsonElement>();
                var draftId = draft.GetProperty("draftId").GetString()!;
                Assert(draft.GetProperty("captions").GetArrayLength() > 0, "Guest receives caption text and timeline");
                Assert((await guest.PostAsJsonAsync("/api/subtitles", new { draftId })).StatusCode == HttpStatusCode.Unauthorized,
                    "Guest reading captions still cannot save before login");
                Assert((await guest.GetAsync("/api/categories")).StatusCode == HttpStatusCode.Unauthorized,
                    "Guest reading captions still cannot access categories");
                Assert((await guest.PostAsJsonAsync("/api/auth/login", credentials[0])).IsSuccessStatusCode,
                    "Guest can sign in without replacing their browser session");
                var savedGuest = await guest.PostAsJsonAsync("/api/subtitles", new { draftId });
                Assert(savedGuest.IsSuccessStatusCode, "Guest draft can be saved immediately after login without re-reading");
                var savedGuestId = (await savedGuest.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetString()!;
                Assert((await guest.GetFromJsonAsync<SavedSubtitle>("/api/subtitles/" + savedGuestId))!.Captions.Length == draft.GetProperty("captions").GetArrayLength(),
                    "Saved guest draft retains its complete caption content");
                var guestSaved=await guest.GetFromJsonAsync<SavedSubtitle>("/api/subtitles/"+savedGuestId);
                Assert(guestSaved!.ChannelName==info.ChannelName && guestSaved.ThumbnailUrl==info.ThumbnailUrl,
                    "Real caption drafts carry server-fetched metadata into saved collections");
                await store.SaveSubtitle(created[0],legacy with {Id=Guid.NewGuid().ToString("N"),VideoId=info.Id},default);
                var liveLegacy=(await store.ListSubtitles(created[0],default)).Select(row=>JsonSerializer.SerializeToElement(row))
                    .First(row=>row.GetProperty("videoId").GetString()==info.Id && row.GetProperty("sourceLanguage").GetString()=="en");
                var liveRefresh=await guest.PostAsJsonAsync($"/api/subtitles/{liveLegacy.GetProperty("id").GetString()}/metadata",new {});
                liveRefresh.EnsureSuccessStatusCode();
                Assert((await liveRefresh.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("channelName").GetString()==info.ChannelName,
                    "Legacy refresh obtains the real channel without requiring captions");
                Assert((await b.PostAsJsonAsync("/api/subtitles", new { draftId })).StatusCode == HttpStatusCode.NotFound,
                    "Another browser and account cannot save the guest draft using its ID");
            }
        }
        finally
        {
            await using var db=Database.Connect(config);await db.OpenAsync();
            foreach(var id in created) {await using var cmd=Database.Command("DELETE FROM users WHERE id=@id",db);cmd.AddValue("@id",id);await cmd.ExecuteNonQueryAsync();}
        }
    }
}



