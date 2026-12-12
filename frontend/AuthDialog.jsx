import React, { useEffect, useState } from 'react';
import { BookOpen, X } from 'lucide-react';
import { api } from './client.js';
import { usePreferences } from './preferences.jsx';
import { localizeMessage } from './preferences.js';
export default function AuthDialog({mode,setMode,onClose,onSuccess}) {
  const {t,locale}=usePreferences();
  const [username,setUsername] = useState(''), [password,setPassword] = useState('');
  const [error,setError] = useState(''), [busy,setBusy] = useState(false);
  useEffect(() => { const close = e => {if(e.key === 'Escape' && !busy) onClose();}; document.addEventListener('keydown',close); return () => document.removeEventListener('keydown',close); }, [busy,onClose]);
  async function submit(e) { e.preventDefault();setBusy(true);setError('');try {onSuccess(await api(`/auth/${mode}`, {username,password}));} catch(e) {setError(e.message);} finally {setBusy(false);} }
  return <div className="modal-backdrop"><dialog open aria-modal="true" aria-labelledby="auth-title" onKeyDown={e => {
    if(e.key !== 'Tab') return;
    const nodes = [...e.currentTarget.querySelectorAll('button:not(:disabled),input:not(:disabled)')];
    if(e.shiftKey && document.activeElement === nodes[0]) {e.preventDefault();nodes.at(-1)?.focus();}
    if(!e.shiftKey && document.activeElement === nodes.at(-1)) {e.preventDefault();nodes[0]?.focus();}
  }}><button className="icon-button close" disabled={busy} onClick={onClose} aria-label={t('Close sign in','關閉登入')}><X size={20}/></button><div className="brand-icon"><BookOpen size={24}/></div><h2 id="auth-title">{mode === 'login' ? t('Sign in to DownTube','登入Youtube 字幕閱讀器') : t('Create a DownTube account','建立Youtube 字幕閱讀器帳號')}</h2><p>{t('Sign in to save subtitles and organize categories. Reading, timestamps, search, copying and exports are available without an account.','登入後可收藏字幕並建立分類。閱讀、時間軸、搜尋、複製與匯出皆可免登入使用。')}</p><form onSubmit={submit}><label>{t('Username','使用者名稱')}<input autoFocus value={username} onChange={e => setUsername(e.target.value)} required maxLength={60} autoComplete="username" placeholder={t('Enter your username','輸入使用者名稱')}/></label><label>{t('Password','密碼')}<input type="password" value={password} onChange={e => setPassword(e.target.value)} required minLength={mode === 'register' ? 12 : 1} maxLength={128} autoComplete={mode === 'register' ? 'new-password' : 'current-password'} placeholder={mode === 'register' ? t('At least 12 characters','至少 12 個字元') : t('Enter your password','輸入你的密碼')}/></label>{error && <p className="error" role="alert">{localizeMessage(error,locale)}</p>}<button className="primary full" disabled={busy}>{busy ? t('Working…','處理中…') : mode === 'login' ? t('Sign in','登入') : t('Create account','建立帳號')}</button></form><button className="text-button" disabled={busy} onClick={() => {setMode(mode === 'login' ? 'register' : 'login');setError('');}}>{mode === 'login' ? t('New here? Create an account','還沒有帳號？建立帳號') : t('Already have an account? Sign in','已有帳號？登入')}</button></dialog></div>;
}


