import React, { useEffect, useMemo, useState } from 'react';
import { Download } from 'lucide-react';
import { analyzeSrt, buildSubtitleExport } from './subtitle-export.js';
import { usePreferences } from './preferences.jsx';
import { localizeMessage } from './preferences.js';

export default function SubtitleExport({ video, language, captions }) {
  const {t,locale}=usePreferences();
  const [format,setFormat] = useState('txt');
  const [notice,setNotice] = useState(''), [error,setError] = useState('');
  useEffect(()=>{setNotice('');setError('');},[captions,format]);
  const analysis=useMemo(()=>analyzeSrt(captions),[captions]);
  const hasTiming=analysis.supported;
  function timingReason(reason) {
    const messages={
      missing_start:['Missing or invalid start time.','缺少有效的起始時間。'],
      missing_end:['No duration or later timestamp is available to determine the end time.','沒有有效時長或下一個較晚時間，無法確定結束時間。'],
      invalid_duration:['The supplied duration is invalid.','原始時長資料無效。'],
      invalid_range:['The time range cannot form a positive interval in milliseconds.','時間範圍無法構成有效的毫秒區間。']
    };
    return t(...messages[reason]);
  }
  function download() {
    setNotice('');setError('');
    try {
      const output = buildSubtitleExport({format,videoId:video.id,title:video.title,language,captions});
      const url = URL.createObjectURL(new Blob([output.content], {type:output.mimeType}));
      const link = document.createElement('a');
      try {
        link.href=url;link.download=output.filename;document.body.appendChild(link);link.click();
      } finally {
        link.remove();
        // Allow the browser to begin consuming the blob before releasing it.
        setTimeout(()=>URL.revokeObjectURL(url),60000);
      }
      setNotice(['Your {format} download includes all {count} subtitle segments.','已送出 {format} 下載，共 {count} 段字幕。',{format:format.toUpperCase(),count:output.segmentCount}]);
    } catch(e) {setError(e.message || t('Export failed. Please try again.','匯出失敗，請稍後再試。'));}
  }
  return <div className="subtitle-export">
    <div className="export-bar">
      <div><strong>{t('Export subtitles','匯出字幕')}</strong><p>{format==='srt' ? t('Export {count} non-empty subtitle segments.','匯出 {count} 段非空白字幕。',{count:captions.length-analysis.blankCount}) : t('Download all {count} segments, regardless of search filters.','下載全部 {count} 段，不受搜尋篩選影響。',{count:captions.length})}</p></div>
      <div className="export-controls">
        <label htmlFor="export-format">{t('Format','格式')}</label>
        <select id="export-format" aria-label={t('Export format','匯出格式')} value={format} onChange={e=>setFormat(e.target.value)}>
          <option value="txt">{t('TXT · Plain text','TXT · 純文字')}</option>
          <option value="srt" disabled={!hasTiming}>{t('SRT · Timed subtitles','SRT · 時間軸字幕')}{!hasTiming ? t(' (see details below)','（請看下方說明）') : ''}</option>
          <option value="json">{t('JSON · Structured data','JSON · 結構化資料')}</option>
          <option value="csv">{t('CSV · Spreadsheet','CSV · 試算表')}</option>
        </select>
        <button className="outline" disabled={!captions.length || (format==='srt' && !hasTiming)} onClick={download}><Download size={17}/>{t('Export subtitles','匯出字幕')}</button>
      </div>
    </div>
    {analysis.blankCount>0 && <p className="hint">{t('SRT export skips {count} empty subtitle segments.','SRT 匯出會略過 {count} 段純空白字幕。',{count:analysis.blankCount})}</p>}
    {analysis.inferredCount>0 && <p className="hint">{t('SRT uses the next later timestamp as the end time for {count} segments.','SRT 會以後方較晚的時間，補足 {count} 段字幕的結束時間。',{count:analysis.inferredCount})}</p>}
    {!hasTiming && <div className="hint" role="status">
      <p>{analysis.reason==='no_text' ? t('There is no non-empty subtitle text to export as SRT.','沒有可匯出為 SRT 的非空白字幕。') : analysis.reason==='invalid_data' ? t('The subtitle data could not be read. Reload the captions.','無法讀取字幕資料，請重新載入。') : t('SRT is unavailable: {count} subtitle segments need timing correction. TXT, JSON and CSV remain available.','有 {count} 段字幕的時間仍無法確定，暫不能匯出 SRT；仍可使用 TXT、JSON 或 CSV。',{count:analysis.issues.length})}</p>
      {analysis.issues.length>0 && <ul>{analysis.issues.slice(0,3).map(issue=><li key={issue.index}>{t('Segment {index}: ','第 {index} 段：',{index:issue.index})}{timingReason(issue.reason)}</li>)}</ul>}
      {analysis.issues.length>3 && <p>{t('Plus {count} more affected segments.','另有 {count} 段需要處理。',{count:analysis.issues.length-3})}</p>}
    </div>}
    {notice && <p className="notice" role="status">{t(...notice)}</p>}
    {error && <p className="error" role="alert">{localizeMessage(error,locale)}</p>}
  </div>;
}
