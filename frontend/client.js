import { getLocale, localizeMessage, registerMessagePair } from './preferences.js';
export async function api(path, data, method = data === undefined ? 'GET' : 'POST', signal) {
  let response;
  try {
    response = await fetch(`/api${path}`, {
      method, signal, credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', 'X-Caption-Request': '1', 'Accept-Language': getLocale() },
      ...(data === undefined ? {} : { body: JSON.stringify(data) })
    });
  } catch (e) {
    if (e.name === 'AbortError') throw e;
    throw new Error(localizeMessage('連線中斷，請確認網路後重試。你的輸入仍保留在這裡。'));
  }
  if (!response.ok) {
    const payload = await response.json().catch(() => ({}));
    registerMessagePair(payload.errorEn, payload.errorZh);
    const error = new Error(localizeMessage(payload.error || ({
      401: '登入已到期，請重新登入後繼續。',
      404: '找不到這筆資料，可能已被刪除。',
      429: '服務暫時限制要求，請稍後重試。'
    }[response.status] || '服務暫時無法使用，請稍後重試。')));
    error.status = response.status;
    error.code = payload.code;
    throw error;
  }
  return response.status === 204 ? null : response.json();
}
