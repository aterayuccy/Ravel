import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import AuthDialog from './AuthDialog.jsx';
import SiteHeader from './SiteHeader.jsx';
import { api } from './client.js';
import { getTheme, localizeMessage, savePreference } from './preferences.js';
import { PreferencesProvider, usePreferences } from './preferences.jsx';
import './site.css';

function GuideHeader() {
  const {locale, t} = usePreferences();
  const [user, setUser] = useState(null);
  const [busy, setBusy] = useState(true);
  const [auth, setAuth] = useState(null);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    const request = new AbortController();
    api('/auth/me', undefined, 'GET', request.signal)
      .then(setUser)
      .catch(cause => {
        if (!request.signal.aborted && cause.status !== 401) setError(cause.message);
      })
      .finally(() => { if (!request.signal.aborted) setBusy(false); });
    return () => request.abort();
  }, []);

  function sessionEnded(reason) {
    setUser(null);
    setError('');
    setNotice(reason === 'passwordChanged'
      ? t('Password changed. Please sign in with your new password.', '密碼已更新，請使用新密碼重新登入。')
      : reason === 'accountDeleted'
        ? t('Your account and saved data have been deleted.', '你的帳號與收藏資料已刪除。')
        : t('Your session has expired. Please sign in again.', '登入已到期，請重新登入後繼續。'));
    if (reason !== 'accountDeleted') setAuth('login');
  }

  async function logout() {
    setBusy(true);
    setError('');
    try {
      await api('/auth/logout', {});
      setUser(null);
      setNotice('');
    } catch (cause) {
      setError(cause.message);
    } finally {
      setBusy(false);
    }
  }

  return <>
    <SiteHeader user={user} disabled={busy} onLogin={() => setAuth('login')}
      onLibrary={() => window.location.assign('/favorites')} onUserUpdated={setUser}
      onLogout={logout} onSessionEnded={sessionEnded}/>
    {notice && <p className="notice" role="status">{localizeMessage(notice, locale)}</p>}
    {error && <p className="error" role="alert">{localizeMessage(error, locale)}</p>}
    {auth && <AuthDialog mode={auth} setMode={setAuth} onClose={() => setAuth(null)}
      onSuccess={account => { setUser(account); setAuth(null); setNotice(''); setError(''); }}/>}
  </>;
}

const pageLocale = savePreference('locale', document.documentElement.lang);
document.documentElement.dataset.theme = getTheme();
window.addEventListener('pageshow', event => {
  // A restored guide must use its own URL language and the current account.
  if (event.persisted) window.location.reload();
});
function openLocalizedGuide(locale) {
  if (locale !== pageLocale) {
    window.location.assign('/guide/' + locale + '/' + window.location.search + window.location.hash);
  }
}
createRoot(document.getElementById('guide-header')).render(
  <PreferencesProvider onLocaleChange={openLocalizedGuide}><GuideHeader/></PreferencesProvider>
);
