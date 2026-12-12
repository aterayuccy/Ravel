import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Bookmark, BookmarkMinus, Folder, FolderOpen, Layers, MoreHorizontal, Pencil, Plus, Search, Trash2, X } from 'lucide-react';
import { api } from './client.js';
import VideoCard from './VideoCard.jsx';
import { usePreferences } from './preferences.jsx';
import { localizeMessage } from './preferences.js';

export default function SubtitleLibrary({items,setItems,categories,setCategories,busy,onOpen,onWorking,onRemove,user,authLoading,onLogin}) {
  const {t,locale}=usePreferences();
  const [query,setQuery]=useState(''), [selected,setSelected]=useState('all');
  const [working,setWorking]=useState(false), [error,setError]=useState(''), [notice,setNotice]=useState('');
  const [editor,setEditor]=useState(null), [name,setName]=useState(''), [managedId,setManagedId]=useState(null);
  const locked=busy || working || authLoading || !user;
  const managed=user ? items.find(item=>item.id===managedId) : null;
  const active=categories.find(c=>c.id===selected);
  const heading=selected==='all' ? t('All favorites','全部收藏') : active?.name || t('All favorites','全部收藏');
  const inCategory=user ? items.filter(item=>selected==='all' || item.categoryId===selected) : [];
  const visible=inCategory.filter(item=>item.title.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()));
  const [metadataStatus,setMetadataStatus]=useState({});
  const visibleItems=useRef(visible);visibleItems.current=visible;
  const metadataWorker=useRef(null);
  useEffect(()=>{
    const worker={queue:[],seen:new Set(),running:false,paused:false,lastStarted:0,controller:new AbortController()};
    metadataWorker.current=worker;
    return ()=>{worker.controller.abort();worker.queue=[];};
  },[user?.id]);
  useEffect(()=>{setSelected('all');setQuery('');setEditor(null);setManagedId(null);setError('');setNotice('');setMetadataStatus({});},[user?.id]);
  const requestMetadata=useCallback(item=>{
    const worker=metadataWorker.current;
    if(!user || !worker || worker.controller.signal.aborted || item.channelName?.trim() || worker.seen.has(item.id)) return;
    if(worker.paused) {setMetadataStatus(previous=>({...previous,[item.id]:'failed'}));return;}
    worker.seen.add(item.id);worker.queue.push(item.id);
    setMetadataStatus(previous=>({...previous,[item.id]:'loading'}));
    if(worker.running) return;
    worker.running=true;
    void (async()=>{
      const signal=worker.controller.signal;
      try {
        while(worker.queue.length && !signal.aborted && !worker.paused) {
          const id=worker.queue.shift();
          const original=visibleItems.current.find(row=>row.id===id);
          if(!original || original.channelName?.trim()) {worker.seen.delete(id);continue;}
          try {
            // Fetch old metadata gently; subtitle content and the library stay usable.
            await pauseMetadata(Math.max(0,worker.lastStarted+2100-Date.now()),signal);
            worker.lastStarted=Date.now();
            const metadata=await api(`/subtitles/${id}/metadata`,{},'POST',signal);
            if(signal.aborted) break;
            setItems(previous=>previous.map(row=>row.id===id && row.videoId===original.videoId ? {
              ...row,
              channelName:row.channelName || metadata.channelName,
              thumbnailUrl:row.thumbnailUrl===original.thumbnailUrl ? metadata.thumbnailUrl || row.thumbnailUrl : row.thumbnailUrl
            } : row));
            setMetadataStatus(previous=>({...previous,[id]:metadata.channelName ? 'ready' : 'failed'}));
          } catch(e) {
            if(signal.aborted || e.name==='AbortError') break;
            setMetadataStatus(previous=>({...previous,[id]:'failed'}));
            if(e.status===401 || e.status===429) {
              worker.paused=true;
              setMetadataStatus(previous=>({...previous,...Object.fromEntries(worker.queue.map(queuedId=>[queuedId,'failed']))}));
              worker.queue=[];
            }
          }
        }
      } finally {worker.running=false;}
    })();
  },[setItems,user?.id]);
  const count=id=>items.filter(item=>id==='all' || item.categoryId===id).length;
  const categoryName=id=>categories.find(c=>c.id===id)?.name || '';
  function choose(id) {setSelected(id);setQuery('');setError('');setNotice('');}
  function edit(mode,category=null) {setEditor({mode,category});setName(category?.name || '');setError('');}
  async function operation(action) {
    if(!user) return;
    setWorking(true);onWorking(true);setError('');setNotice('');
    try {await action();} catch(e) {setError(e.message);} finally {setWorking(false);onWorking(false);}
  }
  async function assign(item,categoryId) {
    await operation(async()=>{
      await api(`/subtitles/${item.id}/category`,{categoryId:categoryId || null},'PUT');
      setItems(previous=>previous.map(row=>row.id===item.id ? {...row,categoryId:categoryId || null} : row));
      setNotice(categoryId ? ['Moved “{title}” to “{category}”.','「{title}」已移至「{category}」。',{title:item.title,category:categoryName(categoryId)}] : ['Category removed. The subtitles remain in All favorites.','已取消分類，字幕仍保留在「全部收藏」。']);
    });
  }
  async function remove(item) {
    await operation(async()=>{
      await onRemove(item.id);
      setManagedId(null);
      setNotice(['Removed “{title}” from favorites.','已取消儲存「{title}」。',{title:item.title}]);
    });
  }
  async function submit(e) {
    e.preventDefault();
    await operation(async()=>{
      if(editor.mode==='delete') {
        await api(`/categories/${editor.category.id}`,undefined,'DELETE');
        setCategories(previous=>previous.filter(c=>c.id!==editor.category.id));
        setItems(previous=>previous.map(row=>row.categoryId===editor.category.id ? {...row,categoryId:null} : row));
        choose('all');setNotice(['Category deleted. Its subtitles remain in All favorites.','分類已刪除，原有字幕仍保留在「全部收藏」。']);
      } else {
        const category=await api(editor.mode==='create' ? '/categories' : `/categories/${editor.category.id}`,{name:name.trim()},editor.mode==='create' ? 'POST' : 'PUT');
        setCategories(previous=>[...previous.filter(c=>c.id!==category.id),category].sort((a,b)=>a.name.localeCompare(b.name,locale)));
        setEditor(null);

        choose(category.id);setNotice(editor.mode==='create' ? ['Created category “{name}”.','已新增「{name}」分類。',{name:category.name}] : ['Category name updated.','分類名稱已更新。']);
      }
      setEditor(null);
    });
  }
  return <section className="queue-layout collection-layout" aria-label={t('My favorites','我的收藏')}>
    <aside className="queue-sidebar collection-sidebar" aria-label={t('Favorite categories','收藏分類')}>
      <div className="queue-heading"><h2><Bookmark size={20}/>{t('My favorites','我的收藏')}</h2><span className="queue-count">{t('{count} saved','{count} 份',{count:user ? items.length : 0})}</span></div>
      <div className="collection-search-field"><label className="sr-only" htmlFor="collection-search">{t('Search favorites','搜尋收藏')}</label><div className="search-box collection-search"><Search size={18}/><input id="collection-search" aria-label={t('Search favorite titles','搜尋收藏標題')} placeholder={user ? t('Search titles in {category}…','搜尋{category}的影片標題…',{category:heading}) : t('Sign in to search favorites','登入後搜尋收藏影片')} value={query} disabled={!user || authLoading} onChange={e=>setQuery(e.target.value)}/>{query && <button className="icon-button" onClick={()=>setQuery('')} aria-label={t('Clear favorite search','清除收藏搜尋')}><X size={16}/></button>}</div></div>
      {active && user && <div className="folder-actions"><button className="icon-button" disabled={locked} onClick={()=>edit('rename',active)} aria-label={t('Rename “{name}”','重新命名「{name}」',{name:active.name})}><Pencil size={17}/></button><button className="icon-button" disabled={locked} onClick={()=>edit('delete',active)} aria-label={t('Delete category “{name}”','刪除分類「{name}」',{name:active.name})}><Trash2 size={17}/></button></div>}
      <nav aria-label={t('Category list','分類清單')}>{[['all',t('All favorites','全部收藏'),Layers],...(user ? categories.map(c=>[c.id,c.name,Folder]) : [])].map(([id,label,Icon])=><button key={id} className="folder-button" disabled={locked} aria-current={selected===id ? 'page' : undefined} onClick={()=>choose(id)}><Icon size={17}/><span>{label}</span><small>{user ? count(id) : 0}</small></button>)}</nav>
      <button className="new-folder" disabled={locked} onClick={()=>edit('create')}><Plus size={16}/>{t('New category','新增分類')}</button>
      <p className="collection-sidebar-hint">{user ? t('Select a video to read subtitles. Use “⋯” on the card to manage favorites.','點選影片閱讀字幕，按卡片右上角「⋯」管理收藏。') : t('Sign in to save videos and organize them into categories.','登入後可收藏影片，並依主題建立分類。')}</p>
    </aside>
    <div className="queue-main collection-content">
      <h1 className="sr-only">{heading}</h1>
      {error && !editor && !managed && <p className="error" role="alert">{localizeMessage(error,locale)}</p>}{notice && !managed && <p className="notice" role="status">{t(...notice)}</p>}
      {authLoading ? <div className="queue-welcome"><Bookmark size={34}/><h2 role="status">{t('Checking sign-in status…','正在確認登入狀態…')}</h2></div> : !user ? <div className="queue-welcome collection-empty"><Bookmark size={34}/><h2>{t('Keep videos worth revisiting','把值得回看的影片留在這裡')}</h2><p>{t('Sign in to save subtitles and create your own categories.','登入後，即可儲存字幕並建立你的收藏分類。')}</p><button className="primary" onClick={onLogin}>{t('Sign in to view favorites','登入查看收藏')}</button></div> : busy ? <div className="queue-welcome"><Bookmark size={34}/><h2 role="status">{t('Loading favorites…','正在讀取收藏…')}</h2></div> : <><div className="results-grid collection-grid" aria-label={t('Saved videos','已收藏的影片')}>{visible.map(item=><SavedVideoCard key={item.id} item={item} locked={locked} onOpen={onOpen} onManage={()=>{setManagedId(item.id);setError('');setNotice('');}} onMetadata={requestMetadata} metadataStatus={metadataStatus[item.id]}/>)}</div>{!visible.length && <div className="queue-welcome collection-empty"><FolderOpen size={34}/><h2>{query ? t('No matching videos','找不到符合的影片') : t('No subtitles here yet','這裡還沒有字幕')}</h2><p>{query ? t('Try another keyword or clear your search.','換個關鍵字，或清除搜尋試試看。') : selected==='all' ? t('Load a video, then select Save subtitles to add it here.','讀取影片後，按「儲存字幕」就能收藏。') : t('Choose a video in All favorites, then use “⋯” to move it into this category.','到「全部收藏」選擇影片，再按卡片右上角「⋯」移入這個分類。')}</p>{query ? <button className="outline" onClick={()=>setQuery('')}>{t('Clear search','清除搜尋')}</button> : selected!=='all' && <button className="outline" onClick={()=>choose('all')}>{t('View all favorites','查看全部收藏')}</button>}</div>}</>}
    </div>
    {editor && <CategoryDialog editor={editor} name={name} setName={setName} working={working} error={error} onClose={()=>{setEditor(null);setError('');}} onSubmit={submit}/>}
    {managed && <SavedVideoDialog item={managed} categories={categories} working={working} error={error} notice={notice} onClose={()=>{setManagedId(null);setError('');}} onAssign={assign} onRemove={remove}/>}
  </section>;
}
function SavedVideoCard({item,locked,onOpen,onManage,onMetadata,metadataStatus}) {
  const {t}=usePreferences();
  const card=useRef(null);
  const thumbnail=item.thumbnailUrl || (/^[a-zA-Z0-9_-]{11}$/.test(item.videoId || '') ? `https://i.ytimg.com/vi/${item.videoId}/hqdefault.jpg` : null);
  useEffect(()=>{
    if(item.channelName?.trim()) return;
    if(!('IntersectionObserver' in window)) {onMetadata(item);return;}
    const observer=new IntersectionObserver(entries=>{
      if(entries.some(entry=>entry.isIntersecting)) {onMetadata(item);observer.disconnect();}
    },{rootMargin:'120px'});
    observer.observe(card.current);
    return ()=>observer.disconnect();
  },[item.id,item.channelName,onMetadata]);
  return <VideoCard cardRef={card} info={{title:item.title,thumbnailUrl:thumbnail,channelName:item.channelName || (metadataStatus==='failed' ? t('Channel details temporarily unavailable','頻道資訊暫時無法取得') : t('Loading channel name…','正在讀取頻道名稱…'))}} disabled={locked} onOpen={()=>onOpen(item.id)}><button className="saved-card-manage" disabled={locked} onClick={onManage} aria-label={t('Manage favorite “{title}”','管理「{title}」的收藏',{title:item.title})} title={t('Manage favorite','管理收藏')}><MoreHorizontal size={21}/></button></VideoCard>;
}
function SavedVideoDialog({item,categories,working,error,notice,onClose,onAssign,onRemove}) {
  const {t,locale}=usePreferences();
  const ref=useRef(null), trigger=useRef(document.activeElement);
  useEffect(()=>{ref.current.showModal();return ()=>trigger.current?.isConnected && trigger.current.focus();},[]);
  return <dialog className="saved-video-dialog" ref={ref} aria-labelledby="saved-video-dialog-title" onCancel={e=>{e.preventDefault();if(!working)onClose();}}><button className="icon-button close" disabled={working} aria-label={t('Close favorite manager','關閉收藏管理')} onClick={onClose}><X size={19}/></button><span className="eyebrow">{t('Manage favorite','收藏管理')}</span><h2 id="saved-video-dialog-title">{item.title}</h2><p className="saved-video-details">{item.sourceLanguage} · {t('Saved {date}','{date} 收藏',{date:new Date(item.createdAt).toLocaleDateString(locale)})}</p><label className="saved-category-field">{t('Category','分類')}<select aria-label={t('Category for “{title}”','「{title}」的分類',{title:item.title})} disabled={working} value={item.categoryId || ''} onChange={e=>onAssign(item,e.target.value)}><option value="">{t('No category','不指定分類')}</option>{categories.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label>{error && <p className="error" role="alert">{localizeMessage(error,locale)}</p>}{notice && <p className="notice" role="status">{t(...notice)}</p>}<div className="saved-video-dialog-actions"><button className="outline cancel-save" disabled={working} onClick={()=>onRemove(item)} aria-label={t('Remove “{title}” from favorites','取消儲存「{title}」',{title:item.title})}><BookmarkMinus size={17}/>{working ? t('Working…','處理中…') : t('Remove from favorites','取消儲存')}</button><button className="primary" disabled={working} onClick={onClose}>{t('Done','完成')}</button></div></dialog>;
}
function pauseMetadata(ms,signal) {
  if(signal.aborted) return Promise.reject(new DOMException('Aborted','AbortError'));
  if(ms<=0) return Promise.resolve();
  return new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>{signal.removeEventListener('abort',abort);resolve();},ms);
    function abort() {clearTimeout(timer);signal.removeEventListener('abort',abort);reject(new DOMException('Aborted','AbortError'));}
    signal.addEventListener('abort',abort,{once:true});
  });
}
function CategoryDialog({editor,name,setName,working,error,onClose,onSubmit}) {
  const {t,locale}=usePreferences();
  const ref=useRef(null), trigger=useRef(document.activeElement);
  useEffect(()=>{ref.current.showModal();return ()=>trigger.current?.focus();},[]);
  const removing=editor.mode==='delete';
  return <dialog className="category-dialog" ref={ref} aria-labelledby="category-dialog-title" onCancel={e=>{e.preventDefault();if(!working)onClose();}}><form onSubmit={onSubmit}><h2 id="category-dialog-title">{removing ? t('Delete category?','刪除分類？') : editor.mode==='rename' ? t('Rename category','重新命名分類') : t('New category','新增分類')}</h2><p>{removing ? t('Subtitles in “{name}” will stay in All favorites. No subtitles will be deleted.','「{name}」中的字幕仍會保留在「全部收藏」，不會刪除字幕。',{name:editor.category.name}) : t('Organize by topic, purpose or learning plan, such as investing or programming.','依主題、用途或學習計畫整理，例如：投資、程式學習。')}</p>{!removing && <label>{t('Category name','分類名稱')}<input autoFocus required maxLength={40} value={name} disabled={working} onChange={e=>setName(e.target.value)} placeholder={t('For example: Programming','例如：程式學習')}/></label>}{error && <p className="error" role="alert">{localizeMessage(error,locale)}</p>}<div className="dialog-actions"><button type="button" className="outline" disabled={working} onClick={onClose}>{t('Cancel','取消')}</button><button className={removing ? 'danger' : 'primary'} disabled={working || (!removing && !name.trim())}>{working ? t('Working…','處理中…') : removing ? t('Delete category','刪除分類') : editor.mode==='rename' ? t('Save name','儲存名稱') : t('Create category','建立分類')}</button></div></form></dialog>;
}



