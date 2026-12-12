import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { ArrowLeft, BookOpen, Check, FileText, Link, ListVideo, LoaderCircle, Plus, X } from 'lucide-react';
import AuthDialog from './AuthDialog.jsx';
import SubtitleLibrary from './SubtitleLibrary.jsx';
import SubtitleReader from './SubtitleReader.jsx';
import VideoCard from './VideoCard.jsx';
import SiteHeader from './SiteHeader.jsx';
import { PreferencesProvider, usePreferences } from './preferences.jsx';
import { getLocale, getTheme, localizeMessage } from './preferences.js';
import { api } from './client.js';
import { addQueueItem, loadQueuedVideos, MAX_QUEUE_SIZE } from './video-queue.js';
import { readRoute, navigateRoute, videoPath } from './routes.js';
import { canUseVideoEntry, loadVideoRoute } from './video-route.js';
import './site.css';

function App() {
  const {locale,t}=usePreferences();
  const siteName=t('DownTube','Youtube 字幕閱讀器');
  const [accountNotice,setAccountNotice]=useState('');
  const [user,setUser]=useState(null), [authLoading,setAuthLoading]=useState(true), [auth,setAuth]=useState(null);
  const [url,setUrl]=useState(''), [queue,setQueue]=useState([]), [queueBusy,setQueueBusy]=useState(false), [queueNotice,setQueueNotice]=useState(''), [queueError,setQueueError]=useState('');
  const [route,setRoute]=useState(()=>readRoute()), [routeRetry,setRouteRetry]=useState(0), [detailEntry,setDetailEntry]=useState(null);
  const page=route.page, selectedId=route.videoId;
  const [busy,setBusy]=useState(false), [saving,setSaving]=useState(false), [error,setError]=useState('');
  const [items,setItems]=useState([]), [categories,setCategories]=useState([]);
  const [captionSearch,setCaptionSearch]=useState({key:'',query:''});
  const urlInput=useRef(null), contentHeading=useRef(null), focusContent=useRef(false);
  const controller=useRef(null), routeController=useRef(null), pending=useRef(null), readerCache=useRef(new Map());
  const routeRef=useRef(route), queueRef=useRef(queue);routeRef.current=route;queueRef.current=queue;
  const entry=canUseVideoEntry(detailEntry,user) && detailEntry.id===selectedId && (!route.language || detailEntry.source===route.language) ? detailEntry : null;
  const captionSearchKey=entry ? `${user?.id || 'guest'}:${entry.id}:${entry.source}` : '';
  const captionQuery=captionSearch.key===captionSearchKey ? captionSearch.query : '';
  const changeCaptionQuery=query=>setCaptionSearch({key:captionSearchKey,query});
  const locked=busy || saving, operationLocked=locked || queueBusy;
  const ready=queue.filter(row=>row.status==='ready');
  const waiting=queue.filter(row=>row.status==='waiting' || row.status==='error');
  const finished=queue.filter(row=>row.status==='ready' || row.status==='error').length;

  useEffect(()=>{
    api('/auth/me').then(setUser).catch(()=>{}).finally(()=>setAuthLoading(false));
    const pop=()=>acceptRoute(readRoute());
    window.addEventListener('popstate',pop);
    return ()=>{controller.current?.abort();routeController.current?.abort();window.removeEventListener('popstate',pop);};
  },[]);
  useEffect(()=>{
    const request=new AbortController();routeController.current=request;
    setError('');setBusy(false);
    const cleanup=()=>request.abort();
    if(authLoading) return cleanup;
    if(page==='workspace' || page==='not-found') {setDetailEntry(null);return cleanup;}
    if(page==='library' && !user) {setItems([]);setCategories([]);navigate('/',{replace:true});return cleanup;}
    if(page==='detail') {
      const candidate=readerCache.current.get(route.path);
      const stored=canUseVideoEntry(candidate,user) ? candidate : null;
      const cached=window.history.state?.fromFavorites
        ? stored?.isLibrary ? stored : null
        : stored || queueRef.current.find(row=>canUseVideoEntry(row,user) && row.status==='ready' && row.id===route.videoId && (!route.language || row.source===route.language));
      if(cached) {
        setDetailEntry(cached);
        if(!route.language) navigate(videoPath(cached.id,cached.source),{replace:true});
        return cleanup;
      }
      setDetailEntry(null);
      // Opening a public reader link must not trigger upstream work for crawlers.
      if(!user && routeRetry===0) return cleanup;
    }
    setBusy(true);
    void (async()=>{
      try {
        if(page==='library') {
          const [savedItems,folders]=await Promise.all([api('/subtitles',undefined,'GET',request.signal),api('/categories',undefined,'GET',request.signal)]);
          if(request.signal.aborted) return;
          setItems(savedItems);setCategories(folders);
        } else {
          const loaded={...await loadVideoRoute(route,{user,api,signal:request.signal}),ownerId:user?.id || null};
          if(request.signal.aborted) return;
          readerCache.current.set(videoPath(loaded.id,loaded.source),loaded);setDetailEntry(loaded);
          if(!loaded.isLibrary) setQueue(previous=>{
            const exists=previous.some(row=>row.id===loaded.id);
            if(!exists && previous.length>=MAX_QUEUE_SIZE) return previous;
            const readyEntry={...loaded,status:'ready',error:''};
            return exists ? previous.map(row=>row.id===loaded.id ? readyEntry : row) : [...previous,readyEntry];
          });
          if(!route.language) navigate(videoPath(loaded.id,loaded.source),{replace:true});
        }
      } catch(e) {
        if(request.signal.aborted || e.name==='AbortError') return;
        setError(e.message);
        if(e.status===401) forgetIdentity();
      } finally {if(!request.signal.aborted) setBusy(false);}
    })();
    return cleanup;
  },[route.path,user?.id,authLoading,routeRetry]);
  useEffect(()=>{
    const pageTitle = page==='library' ? t('My library','我的收藏')
      : page==='detail' ? entry?.info.title || t('Video captions','影片字幕')
      : page==='not-found' ? t('Page not found','找不到頁面') : '';
    document.title = pageTitle ? pageTitle + ' · ' + siteName : 'DownTube';
    document.querySelector('meta[name=robots]')?.setAttribute('content',page==='workspace' ? 'index, follow' : 'noindex, nofollow');
  },[page,entry?.info.title,siteName,t]);
  useLayoutEffect(()=>{
    const field=urlInput.current;if(!field) return;
    const resize=()=>{field.style.height='0px';field.style.height=`${Math.max(48,field.scrollHeight)}px`;};
    resize();let width=field.clientWidth;
    const observer=new ResizeObserver(()=>{if(field.clientWidth!==width) {width=field.clientWidth;resize();}});
    observer.observe(field);return ()=>observer.disconnect();
  },[url,page]);
  useEffect(()=>{if(focusContent.current && contentHeading.current) {contentHeading.current.focus();focusContent.current=false;}},[route.path,entry?.savedId,busy]);
  function acceptRoute(next) {
    if(routeRef.current.path!==next.path) {routeController.current?.abort();setBusy(false);setError('');setAuth(null);pending.current=null;}
    setRoute(next);focusContent.current=true;
  }
  function navigate(path,options) {acceptRoute(navigateRoute(window.history,window.location,path,options));}
  function showResults() {navigate('/');}
  function forgetIdentity() {
    readerCache.current.clear();setDetailEntry(null);setItems([]);setCategories([]);setUser(null);
    setQueue(previous=>previous.filter(row=>canUseVideoEntry(row,null)));
  }
  function addUrl(e) {
    e.preventDefault();if(operationLocked) return;
    try {setQueue(addQueueItem(queue,url));setUrl('');setQueueError('');setQueueNotice('');urlInput.current?.focus();}
    catch(e) {setQueueError(e.message);}
  }
  function removeQueueItem(id) {
    if(operationLocked) return;
    setQueue(previous=>previous.filter(row=>row.id!==id));setQueueNotice('');setQueueError('');
    if(selectedId===id && !entry?.isLibrary) showResults();
  }
  async function readQueue() {
    if(operationLocked || controller.current || !waiting.length) return;
    const request=new AbortController();controller.current=request;
    setQueueBusy(true);setQueueNotice('');setQueueError('');setError('');showResults();
    try {
      const result=await loadQueuedVideos(queue,{api,signal:request.signal,onUpdate:(id,patch)=>setQueue(previous=>previous.map(row=>row.id===id ? {...row,...patch,...(patch.status==='ready' ? {ownerId:user?.id || null} : {})} : row))});
      setQueueNotice(result.cancelled ? t('Stopped. Completed videos are kept. Select Read captions to continue.','已停止讀取，完成的影片仍保留；可再次按「讀取字幕」繼續。') : result.failed ? '' : t('{count} videos ready. Select a card to read its captions.','本次完成 {count} 部影片，點選卡片即可閱讀字幕。',{count:result.completed}));
    } finally {if(controller.current===request) controller.current=null;setQueueBusy(false);}
  }
  function openQueueItem(row) {
    readerCache.current.set(videoPath(row.id,row.source),row);
    navigate(videoPath(row.id,row.source));
  }
  function changeSource(source) {
    if(operationLocked || source===entry?.source) return;
    navigate(videoPath(entry.id,source));
  }
  async function logout() {
    setBusy(true);setError('');
    try {await api('/auth/logout',{});readerCache.current.clear();setUser(null);setQueue([]);setItems([]);setCategories([]);setDetailEntry(null);setQueueNotice('');navigate('/',{replace:true});}
    catch(e) {setError(e.message);} finally {setBusy(false);}
  }
  function accountSessionEnded(reason) {
    routeController.current?.abort();readerCache.current.clear();pending.current=null;
    setUser(null);setQueue([]);setItems([]);setCategories([]);setDetailEntry(null);setQueueNotice('');setCaptionSearch({key:'',query:''});
    setBusy(false);setSaving(false);navigate('/',{replace:true});
    setAccountNotice(reason==='passwordChanged' ? t('Password changed. Please sign in with your new password.','密碼已更新，請使用新密碼重新登入。') : reason==='accountDeleted' ? t('Your account and saved data have been deleted.','你的帳號與收藏資料已刪除。') : t('Your session has expired. Please sign in again.','登入已到期，請重新登入後繼續。'));
    if(reason!=='accountDeleted') setAuth('login');
  }
  function library() {navigate('/favorites');}
  async function save(knownUser=user,target=entry) {
    if(!target?.draftId || saving || target.savedId) return;
    if(!knownUser) {pending.current={action:'save',target};setAuth('login');return;}
    if(target.ownerId && target.ownerId!==knownUser.id) return;
    setSaving(true);setError('');
    try {
      const data=await api('/subtitles',{draftId:target.draftId});
      const markSaved=row=>row?.id===target.id && row.source===target.source ? {...row,savedId:data.id,ownerId:knownUser.id,notice:''} : row;
      setQueue(previous=>previous.map(markSaved));setDetailEntry(markSaved);
      for(const [key,row] of readerCache.current) readerCache.current.set(key,markSaved(row));
    }
    catch(e) {setError(e.message);if(e.status===401) {forgetIdentity();pending.current={action:'save',target};setAuth('login');}}
    finally {setSaving(false);}
  }
  async function removeSavedSubtitle(id) {
    try {
      const data=await api(`/subtitles/${id}`,undefined,'DELETE');
      const patch={savedId:null,draftId:data.draftId,notice:t('Removed from your library. You can keep reading or save these captions again.','已取消儲存，字幕仍保留於目前畫面，可繼續閱讀或重新儲存。')};
      setItems(previous=>previous.filter(row=>row.id!==id));
      setQueue(previous=>previous.map(row=>row.savedId===id ? {...row,...patch} : row));
      setDetailEntry(previous=>previous?.savedId===id ? {...previous,...patch} : previous);
      for(const [key,row] of readerCache.current) if(row.savedId===id) readerCache.current.set(key,{...row,...patch});
    } catch(e) {if(e.status===401) {forgetIdentity();setError(e.message);pending.current=null;setAuth('login');}throw e;}
  }
  async function unsave() {
    if(!entry?.savedId || operationLocked) return;
    setSaving(true);setError('');
    try {await removeSavedSubtitle(entry.savedId);} catch(e) {setError(e.message);} finally {setSaving(false);}
  }
  function openSubtitle(id) {
    const item=items.find(row=>row.id===id);if(!item) return;
    // Resolve the saved content from the account rather than a stale public draft.
    readerCache.current.delete(videoPath(item.videoId,item.sourceLanguage));
    navigate(videoPath(item.videoId,item.sourceLanguage),{state:{fromFavorites:true}});
  }
  async function completeLogin(knownUser) {
    setAccountNotice('');
    const next=pending.current;pending.current=null;setAuth(null);
    // Wait for a resumed save before resolving this account's route again.
    if(next?.action==='save') {
      setAuthLoading(true);setUser(knownUser);
      try {await save(knownUser,next.target);} finally {setAuthLoading(false);}
    } else setUser(knownUser);
  }
  return <>
    <SiteHeader onHome={showResults} homeDisabled={locked} user={user} disabled={authLoading || operationLocked}
      onLogin={()=>setAuth('login')} onLibrary={library} onUserUpdated={setUser} onLogout={logout} onSessionEnded={accountSessionEnded}/>
    <main className="workspace subtitle-workspace queue-workspace">
      {accountNotice && <p className="notice" role="status">{localizeMessage(accountNotice,locale)}<button className="icon-button" aria-label={t('Dismiss message','關閉訊息')} onClick={()=>setAccountNotice('')}><X size={16}/></button></p>}
      {page==='not-found' ? <section className="empty"><h1 ref={contentHeading} tabIndex={-1}>{t('Page not found','找不到這個頁面')}</h1><p>{t('This URL may be incomplete. Return home and open the video again.','網址可能不完整，請回首頁重新開啟影片。')}</p><button className="primary" onClick={showResults}>{t('Go home','回首頁')}</button></section> : page==='library' ? user ? <section ref={contentHeading} tabIndex={-1} aria-label={t('Library page','收藏頁面')}>
        {error && <ErrorNotice error={error} clear={()=>setError('')}/>}
        <SubtitleLibrary key={user?.id || 'guest'} user={user} authLoading={authLoading} onLogin={()=>setAuth('login')} items={items} setItems={setItems} categories={categories} setCategories={setCategories} busy={busy || queueBusy} onOpen={openSubtitle} onWorking={setSaving} onRemove={removeSavedSubtitle}/>{user && error && <button className="outline" onClick={()=>setRouteRetry(value=>value+1)}>{t('Reload library','重新讀取收藏')}</button>}
      </section> : null : <div className={page === 'workspace' && !ready.length ? 'queue-layout queue-intro' : 'queue-layout'}>
        <aside className="queue-sidebar" aria-label={t('Video queue','影片佇列')}>
          <div className="queue-heading"><h2><ListVideo size={20}/>{t('Video queue','影片佇列')}</h2><span className="queue-count">{queue.length} / {MAX_QUEUE_SIZE}</span></div>
          <form className="queue-form" onSubmit={addUrl}>
            <label className="sr-only" htmlFor="url">{t('YouTube video URL','YouTube 影片網址')}</label>
            <div className="url-field"><Link size={17}/><textarea ref={urlInput} id="url" rows={1} required value={url} disabled={operationLocked} spellCheck={false} autoCapitalize="none" inputMode="url" enterKeyHint="done" placeholder={t('Paste a YouTube URL','貼上 YouTube 網址')} onChange={e=>{setUrl(e.target.value);setQueueError('');}} onKeyDown={e=>{if(e.key==='Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {e.preventDefault();e.currentTarget.form.requestSubmit();}}}/>{url && <button type="button" className="icon-button clear-url" disabled={operationLocked} aria-label={t('Clear URL','清除網址')} onClick={()=>{setUrl('');setQueueError('');urlInput.current?.focus();}}><X size={16}/></button>}</div>
            <button className="outline full" disabled={operationLocked || !url.trim()}><Plus size={17}/>{t('Add to queue','加入佇列')}</button>
          </form>
          {queueError && <p className="error" role="alert">{localizeMessage(queueError,locale)}</p>}
          {!queue.length ? <div className="queue-empty"><ListVideo size={26}/><p>{t('Add the videos you want to read, then load their captions together.','先加入想讀的影片，再一次讀取字幕。')}</p></div> : <ol className="queue-list">{queue.map((row,index)=><li key={row.id} className="queue-item" data-status={row.status}><div className="queue-item-info"><span className="queue-number">{row.status==='loading' ? <LoaderCircle className="spin" size={14}/> : row.status==='ready' ? <Check size={14}/> : String(index+1).padStart(2,'0')}</span><div><strong className="queue-item-title">{row.info?.title || t('Video {number}','影片 {number}',{number:index+1})}</strong><span className="queue-item-url">{row.url}</span><small className="queue-item-status">{{waiting:t('Waiting','等待讀取'),loading:t('Loading…','正在讀取…'),ready:t('Ready','已完成'),error:t('Failed','讀取失敗')}[row.status]}</small></div><button className="icon-button" disabled={operationLocked} aria-label={t('Remove queued video {number}','移除佇列影片 {number}',{number:index+1})} onClick={()=>removeQueueItem(row.id)}><X size={15}/></button></div>{row.error && <p className="queue-item-error">{localizeMessage(row.error,locale)}</p>}</li>)}</ol>}
          {queueNotice && <p className="notice queue-notice" role="status">{localizeMessage(queueNotice,locale)}</p>}
          <div className="queue-bottom"><p className="queue-progress" role="status">{queueBusy ? t('Loading · {finished} / {count} processed','正在讀取 · 已處理 {finished} / {count} 部',{finished,count:queue.length}) : queue.length ? t('{ready} ready, {waiting} waiting','{ready} 部完成，{waiting} 部待讀取',{ready:ready.length,waiting:waiting.length}) : t('Add up to {count} videos at a time','一次最多加入 {count} 部影片',{count:MAX_QUEUE_SIZE})}</p><button className="primary full" disabled={operationLocked || !waiting.length} onClick={readQueue}>{queueBusy ? <LoaderCircle className="spin" size={17}/> : <FileText size={17}/>} {queueBusy ? t('Loading…','讀取中…') : t('Read captions','讀取字幕')}{!queueBusy && waiting.length>0 && ` (${waiting.length})`}</button>{queueBusy && <button className="outline full" onClick={()=>controller.current?.abort()}>{t('Stop loading','停止讀取')}</button>}<p className="hint">{t('Read, copy and export without an account.','免登入即可閱讀、複製及匯出。')}<br/>{t('Sign in to save and organize captions.','登入後可收藏並分類。')}</p></div>
        </aside>
        <div className="queue-main">
          {error && <ErrorNotice error={error} clear={()=>setError('')}/>}
          {page==='detail' ? <>
            <button className="back-to-results" disabled={saving} onClick={()=>entry?.isLibrary || window.history.state?.fromFavorites ? library() : showResults()}><ArrowLeft size={17}/>{entry?.isLibrary || window.history.state?.fromFavorites ? t('Back to my library','返回我的收藏') : t('Back to videos','返回影片列表')}</button><h1 className="sr-only" ref={contentHeading} tabIndex={-1}>{t('Read video captions','閱讀影片字幕')}</h1>
            {entry?.captions ? <SubtitleReader key={`${entry.isLibrary ? 'library' : 'queue'}:${entry.id}:${entry.source}`} entry={entry} user={user} locked={operationLocked} saving={saving} onSave={()=>save()} onUnsave={unsave} onSource={changeSource} query={captionQuery} onQueryChange={changeCaptionQuery}/> : <section className="queue-welcome" aria-label={t('Video loading status','影片載入狀態')}>
              {busy || authLoading ? <><LoaderCircle size={30} className="spin"/><h2 role="status">{authLoading ? t('Checking your session…','正在確認登入狀態…') : t('Loading video captions…','正在讀取影片字幕…')}</h2><p>{t('Saved captions will open from your library first.','已收藏的字幕會優先從收藏中開啟。')}</p>{busy && <button className="outline" onClick={()=>{routeController.current?.abort();setBusy(false);setError(t('Loading stopped. You can try again later.','已停止讀取，可稍後重試。'));}}>{t('Stop loading','停止讀取')}</button>}</> : <><h2>{t('Captions have not loaded','尚未載入字幕')}</h2><p>{t('Select Read captions to load this video.','按下讀取字幕以載入這支影片。')}</p><button className="primary" onClick={()=>setRouteRetry(value=>value+1)}>{t('Read captions','讀取字幕')}</button></>}
            </section>}
          </> : <>
            <h1 className="sr-only" ref={contentHeading} tabIndex={-1}>{t('Videos','影片列表')}</h1>
            {ready.length>0 ? <div className="results-grid" aria-label={t('Loaded videos','已讀取的影片')}>{ready.map(row=><VideoCard key={row.id} info={row.info} disabled={locked} onOpen={()=>openQueueItem(row)}/>)}</div> : <div className="queue-welcome"><BookOpen size={34}/><h2>{queueBusy ? t('Preparing your videos','正在準備你的影片') : queue.length ? t('Your queue is ready','佇列已準備好') : t('Start with a video','從一支影片開始')}</h2><p>{queueBusy ? t('Videos appear as they finish. You can start reading before the whole queue is done.','完成的影片會顯示在這裡，不必等整批結束。') : queue.length ? t('Select Read captions below the queue. Your videos will appear here.','按左側下方「讀取字幕」，完成後就會出現影片卡片。') : t('Add a URL, load its captions and open the video. Keep the moments worth revisiting.','加入網址、讀取字幕，再點進影片。把值得回看的內容留在手邊。')}</p></div>}
          </>}
        </div>
      </div>}

      <p className="guide-link"><a href={locale==='en' ? '/guide/en/' : '/guide/zh-TW/'}>{t('How it works','使用說明')}</a></p>
    </main>
    {auth && <AuthDialog mode={auth} setMode={setAuth} onClose={()=>{setAuth(null);pending.current=null;}} onSuccess={completeLogin}/>}
  </>;
}
function ErrorNotice({error,clear}) {const {locale,t}=usePreferences();return <div className="error" role="alert"><span>{localizeMessage(error,locale)}</span><button className="icon-button" onClick={clear} aria-label={t('Dismiss error','關閉錯誤')}><X size={18}/></button></div>;}
document.documentElement.lang=getLocale();
document.documentElement.dataset.theme=getTheme();
createRoot(document.getElementById('root')).render(<PreferencesProvider><App/></PreferencesProvider>);
