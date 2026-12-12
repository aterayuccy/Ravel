import React from 'react';
import { BookOpen } from 'lucide-react';
import AccountMenu from './AccountMenu.jsx';
import { usePreferences } from './preferences.jsx';

export default function SiteHeader({onHome, homeDisabled = false, ...menuProps}) {
  const {t} = usePreferences();
  const label = t('DownTube home', 'Youtube 字幕閱讀器首頁');
  const logo = <>
    <span className="brand-icon"><BookOpen size={23} aria-hidden="true"/></span>
    <strong>{t('DownTube', 'Youtube 字幕閱讀器')}</strong>
  </>;

  return <header className="topbar">
    {onHome
      ? <button type="button" className="brand" disabled={homeDisabled} aria-label={label} onClick={onHome}>{logo}</button>
      : <a className="brand" href="/" aria-label={label}>{logo}</a>}
    <div className="account"><AccountMenu {...menuProps}/></div>
  </header>;
}
