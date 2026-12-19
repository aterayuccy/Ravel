import React, { useState } from 'react';
import { AccountModal, NewPasswordInput } from './AccountModal.jsx';
import { api } from './client.js';
import { usePreferences } from './preferences.jsx';
import { localizeMessage } from './preferences.js';

export default function AuthDialog({mode='login',setMode,onClose,onSuccess}) {
  const {t,locale}=usePreferences();
  const [username,setUsername]=useState(''), [password,setPassword]=useState('');
  const [error,setError]=useState(''), [busy,setBusy]=useState(false);
  const registering=mode==='register';
  const title=registering ? t('Sign up','註冊') : t('Sign in','登入');

  async function submit(event) {
    event.preventDefault();
    if(busy) return;
    setBusy(true);setError('');
    try {onSuccess(await api(`/auth/${mode}`,{username,password}));}
    catch(cause) {setError(cause.message);}
    finally {setBusy(false);}
  }
  function toggleMode() {
    setPassword('');setError('');
    setMode(registering ? 'login' : 'register');
  }

  return <AccountModal title={title} mode={mode} busy={busy} onClose={onClose}>
    <div className="auth-content">
      <h2 id="auth-title">{title}</h2>
      <form onSubmit={submit}>
        <label>{t('Username','使用者名稱')}
          <input required maxLength={60} autoComplete="username" autoCapitalize="none" spellCheck={false}
            placeholder={t('Enter your username','輸入使用者名稱')} value={username}
            disabled={busy} onChange={event=>setUsername(event.target.value)}/>
        </label>
        <label>{t('Password','密碼')}
          {registering ? <NewPasswordInput value={password} onChange={setPassword} disabled={busy}/> :
            <input type="password" required maxLength={128} autoComplete="current-password"
              placeholder={t('Enter your password','輸入你的密碼')} value={password}
              disabled={busy} onChange={event=>setPassword(event.target.value)}/>}
        </label>
        {error && <p className="error" role="alert">{localizeMessage(error,locale)}</p>}
        <button type="submit" className="primary" disabled={busy}>{busy ? t('Working…','處理中…') : title}</button>
      </form>
      <button type="button" className="auth-switch" disabled={busy} onClick={toggleMode}>
        {registering ? t('Sign in','登入') : t('Sign up','註冊')}
      </button>
    </div>
  </AccountModal>;
}
