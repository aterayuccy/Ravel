using CaptionExtracter;
using Microsoft.AspNetCore.Identity;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Options;
using System.Net;
using System.Net.Http.Json;
using System.Text.Json;

static class AccountChecks
{
    public static async Task Run()
    {
        var config = new ConfigurationBuilder().AddJsonFile(Path.GetFullPath("backend/appsettings.Development.json"),optional:true).AddEnvironmentVariables().Build();
        var store = new Store(config);
        var hasher = new PasswordHasher<Account>(Options.Create(new PasswordHasherOptions { IterationCount = 210_000 }));
        var created = new List<Account>();
        var root = new Uri(Environment.GetEnvironmentVariable("CHECKS_BASE_URL") ?? "http://127.0.0.1:5080");
        var passed = 0;
        void Check(bool value,string name) { if(!value) throw new Exception("FAIL: " + name); passed++;Console.WriteLine("PASS: " + name); }
        HttpClient Client(bool csrf = true)
        {
            var client = new HttpClient(new HttpClientHandler { CookieContainer = new CookieContainer() }) { BaseAddress = root };
            if(csrf) client.DefaultRequestHeaders.Add("X-Caption-Request","1");
            return client;
        }
        async Task Login(HttpClient client,Account account,string password)
        {
            using var response = await client.PostAsJsonAsync("/api/auth/login",new Credentials(account.Name,password));
            response.EnsureSuccessStatusCode();
        }
        async Task<HttpResponseMessage> Delete(HttpClient client,string password,string username)
        {
            using var request = new HttpRequestMessage(HttpMethod.Delete,"/api/account") {Content=JsonContent.Create(new {currentPassword=password,confirmUsername=username})};
            return await client.SendAsync(request);
        }
        try
        {
            await store.Init(default);
            var password = "Account test 1 " + Guid.NewGuid().ToString("N");
            var nextPassword = "A1!" + Guid.NewGuid().ToString("N")[..7];
            var legacyPassword = System.Security.Cryptography.RandomNumberGenerator.GetString("abcdefghijklmnopqrstuvwxyz", 16);
            for(var index=0;index<3;index++)
            {
                var id=Guid.NewGuid().ToString("N");
                var account=new Account(id,id+"@isolated-check.invalid","account_check_"+id,"");
                account=account with {PasswordHash=hasher.HashPassword(account,index == 1 ? legacyPassword : password)};
                await store.Add(account,default);created.Add(account);
            }
            var owner=created[0];var other=created[1];var limited=created[2];
            using var a=Client();using var secondSession=Client();using var b=Client();using var limiter=Client();using var guest=Client();
            await Login(a,owner,password);await Login(secondSession,owner,password);await Login(b,other,legacyPassword);await Login(limiter,limited,password);
            Check((await guest.PostAsJsonAsync("/api/account/username",new {username="guest",currentPassword=password})).StatusCode==HttpStatusCode.Unauthorized,"Guests cannot rename accounts");
            Check((await b.PostAsJsonAsync("/api/account/username",new {username=owner.Name.ToUpperInvariant(),currentPassword=legacyPassword})).StatusCode==HttpStatusCode.Conflict,"Username collisions are rejected regardless of case");
            Check((await b.PostAsJsonAsync("/api/account/username",new {username="rename_"+other.Id,currentPassword="wrong"})).StatusCode==HttpStatusCode.Forbidden,"Renaming requires the current password");
            var renamed="rename_"+other.Id;
            Check((await b.PostAsJsonAsync("/api/account/username",new {username=renamed,currentPassword=legacyPassword})).IsSuccessStatusCode,"An existing letters-only password still supports login and username changes");
            using var missingDigit = await b.PostAsJsonAsync("/api/account/password", new {currentPassword=legacyPassword,newPassword="LettersOnly!"});
            var policy = await missingDigit.Content.ReadFromJsonAsync<JsonElement>();
            Check(missingDigit.StatusCode == HttpStatusCode.BadRequest && policy.GetProperty("code").GetString() == "invalid_password_format"
                && policy.GetProperty("errorZh").GetString() == "密碼需為 10–128 個字元，並包含英文字母和數字。"
                && policy.GetProperty("errorEn").GetString() == "Use 10–128 characters with at least one English letter and one digit.",
                "Changing a legacy password requires a digit in the new password and reports both translations");
            Check((await b.GetFromJsonAsync<JsonElement>("/api/auth/me")).GetProperty("name").GetString()==renamed && (await store.Find(renamed,default))?.Id==other.Id && await store.Find(other.Name,default) is null,"Renaming updates identity and login lookup without changing account ID");
            var me=await a.GetFromJsonAsync<JsonElement>("/api/auth/me");
            Check(me.GetProperty("id").GetString()==owner.Id && !me.TryGetProperty("passwordHash",out _),"Sign-in exposes identity but not credentials");
            Check((await guest.PostAsJsonAsync("/api/account/password",new {currentPassword=password,newPassword=nextPassword})).StatusCode==HttpStatusCode.Unauthorized,"Guests cannot change an account password");
            Check((await Delete(guest,password,owner.Name)).StatusCode==HttpStatusCode.Unauthorized,"Guests cannot delete an account");

            var fixture=new SavedSubtitle(Guid.NewGuid().ToString("N"),"F7WEN5wOGZs","Account lifecycle fixture","en",[new(1,2,"Private fixture")],DateTime.UtcNow);
            var savedId=await store.SaveSubtitle(owner.Id,fixture,default);
            var category=await store.PutCategory(owner.Id,null,"Owner category",default);
            await store.AssignCategory(owner.Id,savedId,category.Id,default);
            var otherSaved=await store.SaveSubtitle(other.Id,fixture with {Id=Guid.NewGuid().ToString("N")},default);
            var otherCategory=await store.PutCategory(other.Id,null,"Other category",default);
            await store.AssignCategory(other.Id,otherSaved,otherCategory.Id,default);
            var draftSaved=await store.SaveSubtitle(owner.Id,fixture with {Id=Guid.NewGuid().ToString("N"),VideoId="Y-lawBXkuJI"},default);
            var draftResponse=await a.DeleteAsync("/api/subtitles/"+draftSaved);draftResponse.EnsureSuccessStatusCode();
            var draft=(await draftResponse.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("draftId").GetString();

            a.DefaultRequestHeaders.Remove("X-Caption-Request");
            a.DefaultRequestHeaders.Add("Accept-Language","zh-TW");
            var csrf=await a.PostAsJsonAsync("/api/account/password",new {currentPassword=password,newPassword=nextPassword});
            Check(csrf.StatusCode==HttpStatusCode.Forbidden,"Password changes require the CSRF request header");
            var csrfBody=await csrf.Content.ReadFromJsonAsync<JsonElement>();
            Check(csrfBody.GetProperty("error").GetString()==csrfBody.GetProperty("errorZh").GetString() &&
                csrfBody.GetProperty("errorEn").GetString()=="Please submit this request through the website.","API errors return both translations and respect Chinese selection");
            Check((await Delete(a,password,owner.Name)).StatusCode==HttpStatusCode.Forbidden,"Account deletion requires the CSRF request header");
            a.DefaultRequestHeaders.Remove("Accept-Language");a.DefaultRequestHeaders.Add("X-Caption-Request","1");

            var wrong=await a.PostAsJsonAsync("/api/account/password",new {currentPassword="wrong password",newPassword=nextPassword});
            Check(wrong.StatusCode==HttpStatusCode.Forbidden,"Wrong current password cannot change credentials");
            var wrongBody=await wrong.Content.ReadFromJsonAsync<JsonElement>();
            Check(wrongBody.GetProperty("error").GetString()=="Your current password is incorrect." && wrongBody.GetProperty("code").GetString()=="incorrect_current_password", "API errors default to English and include a stable error code");
            Check((await a.GetAsync("/api/auth/me")).IsSuccessStatusCode,"Wrong password leaves the valid session signed in");
            Check((await a.PostAsJsonAsync("/api/account/password",new {currentPassword=password,newPassword="abcd12345"})).StatusCode==HttpStatusCode.BadRequest,"New passwords shorter than 10 characters are rejected");
            Check((await a.PostAsJsonAsync("/api/account/password",new {currentPassword=password,newPassword=new string('x',128)+"1"})).StatusCode==HttpStatusCode.BadRequest,"New passwords longer than 128 characters are rejected");
            Check((await a.PostAsJsonAsync("/api/account/password",new {currentPassword=password,newPassword=password})).StatusCode==HttpStatusCode.BadRequest,"Reusing the current password is rejected");
            Check((await Delete(a,"wrong password",owner.Name)).StatusCode==HttpStatusCode.Forbidden,"Wrong current password cannot delete an account");
            Check((await Delete(a,password,other.Name)).StatusCode==HttpStatusCode.BadRequest,"Deletion requires the current account's exact username");
            Check((await store.FindById(owner.Id,default))!.PasswordHash==owner.PasswordHash && (await store.ListSubtitles(owner.Id,default)).Length==1,"Rejected account changes preserve credentials and saved data");

            var change=await a.PostAsJsonAsync("/api/account/password",new {currentPassword=password,newPassword=nextPassword});
            Check(change.StatusCode==HttpStatusCode.NoContent,"Owner can set a 10-character password containing a symbol");
            Check((await a.GetAsync("/api/auth/me")).StatusCode==HttpStatusCode.Unauthorized,"Changing the password signs out the requesting browser");
            Check((await secondSession.PostAsJsonAsync("/api/subtitles",new {draftId=draft})).StatusCode==HttpStatusCode.Unauthorized,"A revoked session cannot save a cached owned draft");
            Check((await secondSession.GetAsync("/api/auth/me")).StatusCode==HttpStatusCode.Unauthorized,"Changing the password revokes other browser sessions");
            var afterChange=(await store.FindById(owner.Id,default))!;
            Check(afterChange.PasswordHash!=owner.PasswordHash && hasher.VerifyHashedPassword(afterChange,afterChange.PasswordHash,nextPassword)!=PasswordVerificationResult.Failed,"The new password is stored as a new verified hash");
            Check(!await store.ChangePassword(owner.Id,owner.PasswordHash,owner.PasswordHash,default),"A stale concurrent password change cannot overwrite the newer password");
            Check(!await store.DeleteAccount(owner.Id,owner.PasswordHash,default),"A stale concurrent deletion cannot remove a changed account");
            Check((await a.PostAsJsonAsync("/api/auth/login",new Credentials(owner.Name,password))).StatusCode==HttpStatusCode.Unauthorized,"The previous password no longer signs in");
            await Login(a,owner,nextPassword);await Login(secondSession,owner,nextPassword);
            Check((await a.GetAsync("/api/subtitles/"+savedId)).IsSuccessStatusCode,"The new password signs in and preserves the owner's collection");

            Check((await Delete(a,nextPassword,owner.Name.ToUpperInvariant())).StatusCode==HttpStatusCode.BadRequest,"Deletion confirmation matches username case exactly");
            Check((await Delete(a,nextPassword,owner.Name)).StatusCode==HttpStatusCode.NoContent,"Owner can delete the account after password and username confirmation");
            Check(await store.FindById(owner.Id,default) is null && (await store.ListSubtitles(owner.Id,default)).Length==0 && (await store.ListCategories(owner.Id,default)).Length==0,"Account deletion cascades to owned subtitles and categories");
            Check((await a.GetAsync("/api/auth/me")).StatusCode==HttpStatusCode.Unauthorized && (await secondSession.GetAsync("/api/auth/me")).StatusCode==HttpStatusCode.Unauthorized,"Deleted accounts lose all existing browser sessions");
            Check((await secondSession.PostAsJsonAsync("/api/subtitles",new {draftId=draft})).StatusCode==HttpStatusCode.Unauthorized,"A deleted account cannot restore its cached subtitle draft");
            Check((await a.PostAsJsonAsync("/api/auth/login",new Credentials(owner.Name,nextPassword))).StatusCode==HttpStatusCode.Unauthorized,"Deleted credentials cannot sign in");
            Check((await b.GetAsync("/api/auth/me")).IsSuccessStatusCode && (await store.GetSubtitle(other.Id,otherSaved,default))?.CategoryId==otherCategory.Id,"Deleting one account preserves another account, session, subtitle and category");

            for(var attempt=0;attempt<10;attempt++)
                Check((await limiter.PostAsJsonAsync("/api/account/password",new {currentPassword="wrong password",newPassword=nextPassword})).StatusCode==HttpStatusCode.Forbidden,$"Account verification attempt {attempt+1} is checked");
            var limitedResponse=await limiter.PostAsJsonAsync("/api/account/password",new {currentPassword=password,newPassword=nextPassword});
            var limitedBody=await limitedResponse.Content.ReadFromJsonAsync<JsonElement>();
            Check(limitedResponse.StatusCode==HttpStatusCode.TooManyRequests && limitedResponse.Headers.RetryAfter is not null && limitedBody.GetProperty("code").GetString()=="local_rate_limit","Repeated account verification is rate-limited with a retry interval");
            Check((await store.FindById(limited.Id,default))!.PasswordHash==limited.PasswordHash,"A rate-limited request cannot change the password");
        }
        finally
        {
            foreach(var account in created)
            {
                var current=await store.FindById(account.Id,default);
                if(current is not null) await store.DeleteAccount(account.Id,current.PasswordHash,default);
            }
        }
        Console.WriteLine($"{passed} account checks passed; isolated fixtures removed.");
    }
}
