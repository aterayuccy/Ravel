import React, { useEffect, useId, useRef, useState } from 'react';
import { ChevronRight, FolderOpen, KeyRound, Languages, LogIn, LogOut, Menu, Palette, Trash2, UserRound } from 'lucide-react';
import { AccountModal, NewPasswordInput } from './AccountModal.jsx';
import { api } from './client.js';
import { usePreferences } from './preferences.jsx';
import { localizeMessage } from './preferences.js';

export default function AccountMenu({user,disabled=false,onLogin,onLibrary,onUserUpdated,onLogout,onSessionEnded}) {
  const {locale,setLocale,theme,setTheme,t}=usePreferences();
  const [open,setOpen]=useState(false), [managing,setManaging]=useState(false);
  const container=useRef(null), trigger=useRef(null), panel=useRef(null);
  const panelId=useId();
  const username=user?.name || user?.username || '';
  function closeMenu(restoreFocus=false) {
    setOpen(false);
    if(restoreFocus) trigger.current?.focus();
  }
  useEffect(()=>{
    if(!open) return;
    panel.current?.querySelector('button:not(:disabled),select:not(:disabled)')?.focus();
    const outside=event=>{if(!container.current?.contains(event.target)) setOpen(false);};
    document.addEventListener('pointerdown',outside);
    document.addEventListener('focusin',outside);
    return ()=>{document.removeEventListener('pointerdown',outside);document.removeEventListener('focusin',outside);};
  },[open]);
  useEffect(()=>{if(disabled) setOpen(false);},[disabled]);
  useEffect(()=>{setOpen(false);setManaging(false);},[user?.id]);
  function keyboard(event) {
    if(event.key==='Escape') {event.preventDefault();closeMenu(true);return;}
    if(!['ArrowDown','ArrowUp','Home','End'].includes(event.key) || event.target.tagName==='SELECT') return;
    const controls=[...panel.current.querySelectorAll('button:not(:disabled),select:not(:disabled)')];
    if(!controls.length) return;
    event.preventDefault();
    const index=controls.indexOf(document.activeElement);
    const next=event.key==='Home' ? 0 : event.key==='End' ? controls.length-1 : (index+(event.key==='ArrowDown' ? 1 : -1)+controls.length)%controls.length;
    controls[next]?.focus();
  }
  return <div className="account-menu" ref={container}>
    <button ref={trigger} className={user ? 'account-menu-trigger' : 'icon-button account-settings-trigger'} disabled={disabled} aria-label={user ? t('Open account menu','開啟帳號選單') : t('Open menu','開啟選單')} aria-expanded={open} aria-controls={panelId} aria-haspopup="dialog" onClick={()=>setOpen(value=>!value)} onKeyDown={event=>{if(event.key==='ArrowDown') {event.preventDefault();if(open) panel.current?.querySelector('button:not(:disabled),select:not(:disabled)')?.focus();else setOpen(true);}}}>
      {user ? <><span className="avatar" aria-hidden="true">{Array.from(username)[0]?.toLocaleUpperCase()}</span></> : <Menu size={24}/>}
    </button>
    {open && <div className="account-menu-panel" id={panelId} ref={panel} role="dialog" aria-label={t('Account menu','帳號選單')} onKeyDown={keyboard}>
      {!user && <button className="account-menu-row account-menu-action" onClick={()=>{closeMenu();onLogin();}}><LogIn size={18}/><span>{t('Sign in','登入')}</span><ChevronRight size={16}/></button>}
      {user && <button className="account-menu-row account-menu-action" onClick={()=>{closeMenu();onLibrary();}}><FolderOpen size={18}/><span>{t('My library','我的收藏')}</span><ChevronRight size={16}/></button>}
      {user && <button className="account-menu-row account-menu-action" onClick={()=>{closeMenu();setManaging(true);}}><UserRound size={18}/><span>{t('Account management','帳號管理')}</span><ChevronRight size={16}/></button>}
      <label className="account-menu-row account-menu-setting"><Languages size={18}/><span>{t('Language','語言選擇')}</span><select aria-label={t('Interface language','介面語言')} value={locale} onChange={event=>setLocale(event.target.value)}><option value="en">English</option><option value="zh-TW">繁體中文</option></select></label>
      <label className="account-menu-row account-menu-setting"><Palette size={18}/><span>{t('Theme','色系')}</span><select aria-label={t('Color theme','介面色系')} value={theme} onChange={event=>setTheme(event.target.value)}><option value="light">{t('Light','淺色')}</option><option value="dark">{t('Dark','深色')}</option></select></label>
      {user && <button className="account-menu-row account-menu-action account-signout" onClick={()=>{closeMenu();onLogout();}}><LogOut size={18}/><span>{t('Sign out','登出')}</span></button>}
    </div>}
    {managing && user && <AccountDialog user={user} onClose={()=>{setManaging(false);trigger.current?.focus();}} onUserUpdated={onUserUpdated} onSessionEnded={onSessionEnded}/>}
  </div>;
}

function AccountDialog({user,onClose,onUserUpdated,onSessionEnded}) {
  const {locale,t}=usePreferences();
  const mounted=useRef(true);
  const [mode,setMode]=useState('overview'), [busy,setBusy]=useState(false);
  const [currentPassword,setCurrentPassword]=useState(''), [newPassword,setNewPassword]=useState(''), [repeatPassword,setRepeatPassword]=useState(''), [confirmUsername,setConfirmUsername]=useState('');
  const [error,setError]=useState(''), [validation,setValidation]=useState('');
  const [newUsername,setNewUsername]=useState('');
  const username=user.name || user.username;
  useEffect(()=>{
    mounted.current=true;
    return ()=>{mounted.current=false;};
  },[]);
  function changeMode(value) {
    setMode(value);setNewUsername('');setError('');setValidation('');setCurrentPassword('');setNewPassword('');setRepeatPassword('');setConfirmUsername('');
  }
  async function submit(event) {
    event.preventDefault();
    if(busy) return;
    setError('');setValidation('');
    if(mode==='password' && newPassword!==repeatPassword) {setValidation('mismatch');return;}
    if(mode==='delete' && confirmUsername!==username) {setValidation('username');return;}
    setBusy(true);
    try {
      if(mode==='username') {onUserUpdated(await api('/account/username',{username:newUsername,currentPassword},'POST'));changeMode('overview');return;}
      if(mode==='password') await api('/account/password',{currentPassword,newPassword},'POST');
      else await api('/account',{currentPassword,confirmUsername},'DELETE');
      setCurrentPassword('');setNewPassword('');setRepeatPassword('');
      onSessionEnded(mode==='password' ? 'passwordChanged' : 'accountDeleted');
    } catch(cause) {if(mounted.current) {if(cause.status===401) onSessionEnded('sessionExpired'); else setError(cause.message);}}
    finally {if(mounted.current) setBusy(false);}
  }
  const deleteLabel=t('Delete','刪除');
  const title=mode==='username' ? t('Change username','修改使用者名稱') : mode==='password' ? t('Change password','修改密碼') : mode==='delete' ? t('Delete account','刪除帳號') : t('Account management','帳號管理');
  return <AccountModal title={title} mode={mode} busy={busy} onClose={onClose}>
    <div className="account-identity">
      <span className="avatar" aria-hidden="true">{Array.from(username)[0]?.toLocaleUpperCase()}</span>
      <strong>{username}</strong>
    </div>
    {mode==='overview' ? <div className="account-management-actions">
      <button className="account-management-action" onClick={()=>changeMode('username')}><UserRound size={19}/><span>{t('Change username','修改使用者名稱')}</span><ChevronRight size={17}/></button>
      <button className="account-management-action" onClick={()=>changeMode('password')}><KeyRound size={19}/><span>{t('Change password','修改密碼')}</span><ChevronRight size={17}/></button>
      <button className="account-management-action account-delete-action" aria-label={t('Delete account','刪除帳號')} onClick={()=>changeMode('delete')}><Trash2 size={19}/><span>{deleteLabel}</span><ChevronRight size={17}/></button>
    </div> : <form onSubmit={submit}>
      {mode==='delete' && <p className="account-delete-warning">{t('This permanently deletes your account, saved subtitles and categories. This cannot be undone.','這將永久刪除你的帳號、已收藏字幕與分類，刪除後無法復原。')}</p>}
      <label>{t('Current password','目前密碼')}
        <input type="password" required maxLength={128} autoComplete="current-password"
          disabled={busy} value={currentPassword} onChange={event=>setCurrentPassword(event.target.value)}/>
      </label>
      {mode==='username' ? <label>{t('New username','新使用者名稱')}
        <input required maxLength={60} autoComplete="username" autoCapitalize="none" spellCheck={false}
          disabled={busy} value={newUsername} onChange={event=>setNewUsername(event.target.value)}/>
      </label> : mode==='password' ? <>
        <label>{t('New password','新密碼')}
          <NewPasswordInput value={newPassword} onChange={setNewPassword} disabled={busy}/>
        </label>
        <label>{t('Confirm new password','再次輸入新密碼')}
          <input type="password" required minLength={10} maxLength={128} autoComplete="new-password"
            disabled={busy} value={repeatPassword} onChange={event=>setRepeatPassword(event.target.value)}/>
        </label>
      </> : <label>{t('Type your username to confirm','輸入使用者名稱以確認')}
        <input required maxLength={60} autoComplete="off" spellCheck={false} disabled={busy}
          value={confirmUsername} onChange={event=>setConfirmUsername(event.target.value)} placeholder={username}/>
      </label>}
      {(error || validation) && <p className="error" role="alert">{validation==='mismatch' ? t('The new passwords do not match.','兩次輸入的新密碼不一致。') : validation==='username' ? t('Enter your username exactly as shown.','請輸入與上方相同的使用者名稱。') : localizeMessage(error,locale)}</p>}
      <div className="dialog-actions">
        <button type="button" className="outline" disabled={busy} onClick={()=>changeMode('overview')}>{t('Cancel','取消')}</button>
        <button type="submit" className={mode==='delete' ? 'danger' : 'primary'} disabled={busy || (mode==='delete' && confirmUsername!==username)}>
          {busy ? t('Working…','處理中…') : mode==='delete' ? deleteLabel : t('Update','更新')}
        </button>
      </div>
    </form>}
  </AccountModal>;
}
