const VIDEO_ID = /^[a-zA-Z0-9_-]{11}$/;
const LANGUAGE = /^[a-zA-Z0-9_-]{1,30}$/;

export function videoPath(id) {
  if (typeof id !== 'string' || !VIDEO_ID.test(id)) throw new Error('影片網址格式不正確。');
  return `/videos/${id}`;
}

export function parseRoute(pathname, search = '', state = null) {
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
  // Older bookmarks used ?lang=. New entries keep the selected subtitle track in browser history.
  const language = languages[0] ?? state?.track ?? '';
  if (languages.length > 1 || typeof language !== 'string' || (language && !LANGUAGE.test(language))) return missing();
  return { page: 'detail', videoId: match[1], language, path: videoPath(match[1]) };
}

export function readRoute(location = window.location, state = globalThis.history?.state) {
  return parseRoute(location.pathname, location.search || '', state);
}

export function restoreRoute(history, location) {
  const route = readRoute(location, history.state);
  if (route.page === 'detail' && new URLSearchParams(location.search).has('lang')) {
    history.replaceState({...history.state, track:route.language}, '', route.path);
  }
  return route;
}

// The caller updates React state after this operation; popstate handles back/forward.
export function navigateRoute(history, location, path, { replace = false, state = {} } = {}) {
  if (typeof path !== 'string' || path.includes('#')) throw new Error('只能前往本站的有效頁面。');
  const separator = path.indexOf('?');
  const route = parseRoute(separator < 0 ? path : path.slice(0, separator), separator < 0 ? '' : path.slice(separator), state);
  if (route.page === 'not-found') throw new Error('只能前往本站的有效頁面。');
  if (route.language) state = {...state, track:route.language};
  const current = readRoute(location, history.state);
  const samePage = current.page !== 'not-found' && current.path === route.path && current.language === route.language;
  history[replace || samePage ? 'replaceState' : 'pushState'](state, '', route.path);
  return route;
}
