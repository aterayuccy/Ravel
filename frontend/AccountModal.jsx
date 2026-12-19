import React, { useEffect, useRef } from 'react';
import { X } from 'lucide-react';
import { usePreferences } from './preferences.jsx';

export function AccountModal({title, mode, busy, onClose, children}) {
  const {t}=usePreferences();
  const dialog=useRef(null);
  useEffect(()=>{
    const element=dialog.current;
    element.showModal();
    return ()=>element.close();
  },[]);
  useEffect(()=>{
    const element=dialog.current;
    element.scrollTop=0;
    element.querySelector('form input, .account-management-action')?.focus({preventScroll:true});
  },[mode]);

  return <dialog className="account-dialog" ref={dialog} aria-label={title}
      onCancel={event=>{event.preventDefault();if(!busy) onClose();}}>
    <button className="icon-button close" disabled={busy} aria-label={t('Close','關閉')} onClick={onClose}><X size={20}/></button>
    {children}
  </dialog>;
}

export function NewPasswordInput({value,onChange,disabled}) {
  const {t}=usePreferences();
  const rule=t('Use 10–128 characters with an English letter and a digit.','10–128 碼，須包含英文字母與數字');
  return <input type="password" required minLength={10} maxLength={128} autoComplete="new-password"
    pattern="(?=.*[A-Za-z])(?=.*[0-9]).*" title={rule}
    placeholder={t('10–128 characters, letters and digits','10–128 碼，含英文字母及數字')}
    value={value} disabled={disabled}
    onChange={event=>{event.target.setCustomValidity('');onChange(event.target.value);}}
    onInvalid={event=>{
      const input=event.target;
      if(input.validity.tooShort || input.validity.patternMismatch) input.setCustomValidity(rule);
    }}/>;
}
