export const MAX_QUEUE_SIZE = 10;

export function parseVideoUrl(value) {
  let parsed;
  try { parsed = new URL(typeof value === 'string' ? value.trim() : ''); }
  catch { throw new Error('請輸入有效的 HTTPS YouTube 影片網址。'); }
  if (parsed.protocol !== 'https:' || parsed.port || parsed.username || parsed.password) {
    throw new Error('請輸入有效的 HTTPS YouTube 影片網址。');
  }

  const parts = parsed.pathname.split('/').filter(Boolean);
  let id;
  if (parsed.hostname === 'youtu.be' && parts.length === 1) id = parts[0];
  else if (['youtube.com', 'www.youtube.com', 'm.youtube.com'].includes(parsed.hostname)) {
    if (parsed.pathname === '/watch') id = parsed.searchParams.get('v');
    else if (parts.length === 2 && ['shorts', 'embed', 'live'].includes(parts[0])) id = parts[1];
  }
  if (!id || !/^[a-zA-Z0-9_-]{11}$/.test(id)) {
    throw new Error('請貼上 YouTube watch、youtu.be、shorts 或 live 影片網址。');
  }
  return { id, url: `https://www.youtube.com/watch?v=${id}` };
}

export function addQueueItem(entries, value) {
  const video = parseVideoUrl(value);
  if (entries.some(entry => entry.id === video.id)) throw new Error('這支影片已在佇列中，不需要重複加入。');
  if (entries.length >= MAX_QUEUE_SIZE) throw new Error(`佇列最多可加入 ${MAX_QUEUE_SIZE} 支影片，請先移除不需要的影片。`);
  return [...entries, {
    ...video, status: 'waiting', info: null, source: '', captions: null,
    draftId: null, savedId: null, error: ''
  }];
}

// Keep requests sequential so a batch does not create a burst of YouTube traffic.
export async function loadQueuedVideos(entries, { api, signal, onUpdate }) {
  const result = { completed: 0, failed: 0, cancelled: false };
  const pending = entries.filter(entry => entry.status === 'waiting' || entry.status === 'error');
  for (const entry of pending) {
    if (signal?.aborted) { result.cancelled = true; break; }
    onUpdate(entry.id, { status: 'loading', error: '' });
    try {
      const info = await api('/videos/inspect', { url: entry.url }, 'POST', signal);
      if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
      onUpdate(entry.id, { info });
      const source = info?.tracks?.[0]?.code;
      if (!source) throw new Error('這支影片沒有可讀取的字幕，請換一支有字幕的影片。');
      const data = await api('/videos/captions', { url: entry.url, sourceLanguage: source }, 'POST', signal);
      if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
      if (!Array.isArray(data?.captions) || !data.captions.length) {
        throw new Error('這支影片的字幕沒有內容，請選擇其他有字幕的影片。');
      }
      onUpdate(entry.id, {
        status: 'ready', info, source, captions: data.captions,
        draftId: data.draftId, savedId: null, error: ''
      });
      result.completed++;
    } catch (error) {
      if (signal?.aborted || error?.name === 'AbortError') {
        onUpdate(entry.id, { status: 'waiting', error: '' });
        result.cancelled = true;
        break;
      }
      onUpdate(entry.id, { status: 'error', error: error?.message || '讀取失敗，請稍後重試。' });
      result.failed++;
    }
  }
  if (signal?.aborted) result.cancelled = true;
  return result;
}
