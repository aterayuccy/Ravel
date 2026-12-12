export const LOCALE_KEY = 'caption-notes.locale';
export const THEME_KEY = 'caption-notes.theme';
export const normalizeLocale = value => value === 'zh-TW' ? 'zh-TW' : 'en';
export const normalizeTheme = value => value === 'dark' ? 'dark' : 'light';

export function readPreference(key, fallback) {
  try { return globalThis.localStorage?.getItem(key) || fallback; } catch { return fallback; }
}
let currentLocale = normalizeLocale(readPreference(LOCALE_KEY, 'en'));
let currentTheme = normalizeTheme(readPreference(THEME_KEY, 'light'));
export const getLocale = () => currentLocale;
export const getTheme = () => currentTheme;
export function savePreference(kind, value) {
  const locale = kind === 'locale';
  const normalized = locale ? normalizeLocale(value) : normalizeTheme(value);
  if (locale) currentLocale = normalized; else currentTheme = normalized;
  try { globalThis.localStorage?.setItem(locale ? LOCALE_KEY : THEME_KEY, normalized); } catch { /* Preferences still work for this visit. */ }
  return normalized;
}

const messages = new Map();
export function registerMessagePair(en, zh) {
  if (typeof en !== 'string' || typeof zh !== 'string') return;
  const pair = { en, 'zh-TW': zh };
  messages.set(en, pair); messages.set(zh, pair);
}
function interpolate(text, params) {
  return text.replace(/\{([a-zA-Z0-9_]+)\}/g, (match, key) => Object.hasOwn(params, key) ? String(params[key]) : match);
}
export function translate(en, zh, params = {}, locale = currentLocale) {
  const english = interpolate(en, params), chinese = interpolate(zh, params);
  registerMessagePair(english, chinese);
  return normalizeLocale(locale) === 'zh-TW' ? chinese : english;
}
export function localizeMessage(message, locale = currentLocale) {
  if (!message) return '';
  return messages.get(String(message))?.[normalizeLocale(locale)] || String(message);
}

// Pure parsing/export helpers keep stable diagnostics; localize them at the UI boundary.
[
  ['Enter a valid HTTPS YouTube video URL.', '請輸入有效的 HTTPS YouTube 影片網址。'],
  ['Paste a YouTube watch, youtu.be, Shorts or live video URL.', '請貼上 YouTube watch、youtu.be、shorts 或 live 影片網址。'],
  ['This video is already in the queue.', '這支影片已在佇列中，不需要重複加入。'],
  ['The queue holds up to 10 videos. Remove a video before adding another.', '佇列最多可加入 10 支影片，請先移除不需要的影片。'],
  ['This video has no available captions. Try another video.', '這支影片沒有可讀取的字幕，請換一支有字幕的影片。'],
  ['This caption track is empty. Try another video.', '這支影片的字幕沒有內容，請選擇其他有字幕的影片。'],
  ['Unable to load captions. Please try again later.', '讀取失敗，請稍後重試。'],
  ['Invalid video URL. Return home and add the video again.', '影片網址不正確，請回首頁重新加入影片。'],
  ['This saved item has changed. Open it again from your library.', '收藏內容已變更，請回到收藏頁重新開啟。'],
  ['The requested caption language is unavailable. Return home and choose an available track.', '這支影片沒有提供指定語言的字幕，請回首頁重新讀取並選擇影片提供的語言。'],
  ['Some captions lack valid timing or text for SRT. Choose TXT, JSON or CSV.', '部分字幕缺少有效的時間或文字，無法匯出 SRT；請改用 TXT、JSON 或 CSV。'],
  ['There are no captions to export.', '目前沒有可匯出的字幕。'],
  ['Invalid caption data. Load the captions again.', '字幕內容格式不正確，請重新讀取字幕。'],
  ['Unsupported export format.', '不支援的匯出格式。'],
  ['Connection interrupted. Check your connection and try again. Your input has been kept.', '連線中斷，請確認網路後重試。你的輸入仍保留在這裡。'],
  ['Your session has expired. Please sign in again.', '登入已到期，請重新登入後繼續。'],
  ['This item could not be found. It may have been removed.', '找不到這筆資料，可能已被刪除。'],
  ['Too many requests. Please try again later.', '服務暫時限制要求，請稍後重試。'],
  ['The service is temporarily unavailable. Please try again later.', '服務暫時無法使用，請稍後重試。']
].forEach(([en, zh]) => registerMessagePair(en, zh));
