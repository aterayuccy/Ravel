# DownTube｜YouTube 字幕閱讀器

[線上體驗](https://downtube.alwaysdata.net/) · [使用說明](https://downtube.alwaysdata.net/guide/zh-TW/) · [自動化測試](https://github.com/aterayuccy/DownTube/actions/workflows/verify.yml)

DownTube 讓使用者透過字幕搜尋 YouTube 影片中的特定片段。輸入關鍵字後，點選符合的字幕時間戳，即可在 YouTube 從該處播放。

免登入即可一次加入最多 **10 部影片**，逐部閱讀、複製全文，或匯出 **TXT、SRT、JSON、CSV**。登入後可儲存字幕，依課程或主題分類。

## 技術架構

| 前端 | 後端 | 資料庫 | 部署與測試 |
| --- | --- | --- | --- |
| React 19、Vite | C#、ASP.NET Core 10、YoutubeExplode | PostgreSQL（正式站使用 Neon） | alwaysdata、Docker Compose、GitHub Actions |

## 實作重點

- **[批次讀取與重試](frontend/video-queue.js)**　以影片 ID 排除重複網址，依序讀取字幕。單支影片失敗時繼續處理其餘影片，重試時只處理尚未完成的項目。
- **[字幕時間校正](frontend/subtitle-export.js)**　匯出 SRT 時略過空白段落。遇到時長缺漏或為零的字幕，跳過相同時間戳，採用下一個較晚的時間作為結束時間。若仍無法推算，介面會指出問題段落。
- **[收藏與資料隔離](backend/Store.cs)**　後端依登入帳號限制存取範圍，以「帳號、影片、語言」作為唯一鍵。重複收藏時更新字幕並保留分類。
- **[自動化驗證](.github/workflows/verify.yml)**　GitHub Actions 在每次推送與合併請求時建置前後端，執行字幕匯出、路由與佇列測試，並在獨立的 PostgreSQL 資料庫驗證帳號權限和收藏流程。

影片需有可讀取的 YouTube 字幕。若影片限制存取或 YouTube 暫時限制主機流量，仍可從收藏閱讀已儲存的字幕。

## 本機開發

<details>
<summary>使用 Docker Compose 啟動</summary>

安裝 Docker Compose，在 PowerShell 執行以下指令。

```powershell
git clone https://github.com/aterayuccy/DownTube.git
cd DownTube
Copy-Item .env.example .env
```

在 `.env` 將 `POSTGRES_PASSWORD` 換成自訂密碼，再執行 `docker compose up --build`。開啟 [本機網站](http://localhost:8080/) 即可使用。

Compose 會啟動 Nginx、ASP.NET Core API 與 PostgreSQL 17。資料庫與登入金鑰存放在 Docker 具名磁碟區。本機帳號及收藏與正式站各自獨立。

</details>

<details>
<summary>分別啟動前後端</summary>

安裝 .NET 10 SDK、Node.js 22 及 PostgreSQL。先建立本機角色 `caption`，並以該角色為擁有者建立 `caption_notes` 資料庫。依本機設定調整下方連線字串。

```powershell
$env:ASPNETCORE_ENVIRONMENT = 'Development'
$env:Database__Provider = 'Postgres'
$env:ConnectionStrings__Database = 'Host=127.0.0.1;Port=5432;Database=caption_notes;Username=caption;Password=YOUR_LOCAL_PASSWORD;SSL Mode=Disable'
dotnet run --project backend --urls http://127.0.0.1:5080
```

在另一個終端機從專案根目錄啟動前端。

```powershell
npm ci --prefix frontend
npm run dev --prefix frontend
```

開啟 [前端網站](http://127.0.0.1:5173/)。Vite 會將 `/api` 請求轉送到 [本機 API](http://127.0.0.1:5080/api/health)。

在 Windows 上，若已將連線字串寫入 `backend/appsettings.Development.json` 並安裝前端套件，也可以用 `./start-dev.ps1` 啟動、`./stop-dev.ps1` 停止。腳本會管理 `.tools/postgres-data` 下已初始化的專案專用 PostgreSQL，使用其他本機 PostgreSQL 時請先啟動該服務。

</details>

<details>
<summary>建置、測試與部署</summary>

在專案根目錄執行以下指令。

```powershell
npm ci --prefix frontend
npm run build --prefix frontend
node --test tests/*.test.mjs
dotnet run --project tests
```

整合測試需啟動本機 API，並讓測試程序連線到相同的測試資料庫。執行 `dotnet run --project tests -- --subtitles --account` 會建立及清理測試帳號。完整的 HTTP 測試設定見 [GitHub Actions 工作流程](.github/workflows/verify.yml)。

線上站由 alwaysdata 提供前端與 API，收藏存於 Neon PostgreSQL。將 `frontend/dist` 的內容放入後端發布目錄的 `wwwroot`，並在主機設定 `ASPNETCORE_ENVIRONMENT=Production`、`Database__Provider=Postgres` 和 `ConnectionStrings__Database`。部署後以 `/api/ready` 確認資料庫連線。

</details>
