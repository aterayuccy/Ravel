const VIDEO_ID = /^[a-zA-Z0-9_-]{11}$/;
const LANGUAGE = /^[a-zA-Z0-9_-]{1,30}$/;

export function videoPath(id, language = '') {
  if (typeof id !== 'string' || !VIDEO_ID.test(id)) throw new Error('影片網址格式不正確。');
  if (typeof language !== 'string' || (language && !LANGUAGE.test(language))) throw new Error('字幕語言格式不正確。');
  return `/videos/${id}${language ? `?lang=${encodeURIComponent(language)}` : ''}`;
}

export function parseRoute(pathname, search = '') {
  const missing = () => ({
    page: 'not-found', videoId: null, language: '',
    path: typeof pathname === 'string' ? pathname + (typeof search === 'string' ? search : '') : '/'
  });
  if (typeof pathname !== 'string' || typeof search !== 'string' ||
      !pathname.startsWith('/') || pathname.startsWith('//') || /[\\?#\u0000-\u0020]/.test(pathname) ||
      /%(?:2f|5c)/i.test(pathname)) return missing();
  let decoded;
  try { decoded = decodeURIComponent(pathname); }
  catch { return missing(); }
  // Decode safe path characters once; encoded separators cannot create another route.
  if (/[\\%?#\u0000-\u0020]/.test(decoded)) return missing();
  if (decoded === '/') return { page: 'workspace', videoId: null, language: '', path: '/' };
  if (decoded === '/favorites' || decoded === '/favorites/') {
    return { page: 'library', videoId: null, language: '', path: '/favorites' };
  }
  const match = /^\/videos\/([a-zA-Z0-9_-]{11})\/?$/.exec(decoded);
  if (!match) return missing();
  const languages = new URLSearchParams(search).getAll('lang');
  const language = languages[0] || '';
  if (languages.length > 1 || (language && !LANGUAGE.test(language))) return missing();
  return { page: 'detail', videoId: match[1], language, path: videoPath(match[1], language) };
}

export function readRoute(location = window.location) {
  return parseRoute(location.pathname, location.search || '');
}

// The caller updates React state after this operation; popstate handles back/forward.
export function navigateRoute(history, location, path, { replace = false, state = {} } = {}) {
  if (typeof path !== 'string' || path.includes('#')) throw new Error('只能前往本站的有效頁面。');
  const separator = path.indexOf('?');
  const route = parseRoute(separator < 0 ? path : path.slice(0, separator), separator < 0 ? '' : path.slice(separator));
  if (route.page === 'not-found') throw new Error('只能前往本站的有效頁面。');
  const current = readRoute(location);
  const samePage = current.page !== 'not-found' && current.path === route.path;
  history[replace || samePage ? 'replaceState' : 'pushState'](state, '', route.path);
  return route;
}
