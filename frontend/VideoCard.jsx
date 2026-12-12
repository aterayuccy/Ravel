import React, { useEffect, useState } from 'react';
import { Image } from 'lucide-react';
import { usePreferences } from './preferences.jsx';

export default function VideoCard({info,disabled=false,onOpen,children,cardRef}) {
  const {t}=usePreferences();
  const [failed,setFailed]=useState(false);
  useEffect(()=>setFailed(false),[info.thumbnailUrl]);
  return <article className="video-card" ref={cardRef} data-disabled={disabled ? 'true' : undefined}>
    <button className="video-card-open" disabled={disabled} onClick={onOpen} aria-label={t('Read subtitles for “{title}”','閱讀「{title}」的字幕',{title:info.title})}>
      <div className="video-card-image">{info.thumbnailUrl && !failed ? <img src={info.thumbnailUrl} alt="" loading="lazy" onError={()=>setFailed(true)}/> : <div className="thumbnail-fallback" aria-label={t('Video thumbnail unavailable','無法載入影片縮圖')}><Image size={36}/></div>}</div>
      <div className="video-card-info"><h2>{info.title}</h2><p>{info.channelName || t('Channel name unavailable','頻道名稱未提供')}</p></div>
    </button>
    {children}
  </article>;
}
