import test from 'node:test';
import assert from 'node:assert/strict';
import { canUseVideoEntry, loadVideoRoute } from '../frontend/video-route.js';

test('Private reader caches cannot cross account boundaries or survive sign-out',()=>{
  const owned={ownerId:'account-a',isLibrary:true,savedId:'saved-1'};
  assert.equal(canUseVideoEntry(owned,{id:'account-a'}),true);
  assert.equal(canUseVideoEntry(owned,{id:'account-b'}),false);
  assert.equal(canUseVideoEntry(owned,null),false);
  assert.equal(canUseVideoEntry({isLibrary:true},null),false);
  assert.equal(canUseVideoEntry({savedId:'saved-1'},{id:'account-a'}),false);
  assert.equal(canUseVideoEntry({isLibrary:false,savedId:null},null),true);
  assert.equal(canUseVideoEntry({isLibrary:false,savedId:null},{id:'account-a'}),true);
});

const id='Y-lawBXkuJI';
const videoUrl=`https://www.youtube.com/watch?v=${id}`;
const captions=[{start:0,duration:2,text:'字幕內容'}];
const info={id,title:'測試影片',channelName:'測試頻道',thumbnailUrl:`https://i.ytimg.com/vi/${id}/hqdefault.jpg`,tracks:[{code:'zh-Hant'},{code:'en'}]};
const saved={id:'saved-1',videoId:id,title:'收藏影片',sourceLanguage:'zh-Hant',captions,channelName:'收藏頻道',thumbnailUrl:info.thumbnailUrl};

test('An authenticated video route restores matching saved subtitles without YouTube calls',async()=>{
  const calls=[];
  const signal=new AbortController().signal;
  const entry=await loadVideoRoute({videoId:id,language:'zh-Hant'},{user:{id:'owner'},signal,api:async(path,body,method,receivedSignal)=>{
    calls.push(path);assert.equal(method,'GET');assert.equal(body,undefined);assert.equal(receivedSignal,signal);
    if(path==='/subtitles') return [saved];
    assert.equal(path,'/subtitles/saved-1');return saved;
  }});
  assert.deepEqual(calls,['/subtitles','/subtitles/saved-1']);
  assert.equal(entry.isLibrary,true);assert.equal(entry.savedId,'saved-1');assert.equal(entry.draftId,null);
  assert.equal(entry.source,'zh-Hant');assert.deepEqual(entry.captions,captions);assert.equal(entry.info.channelName,'收藏頻道');
  assert.deepEqual(entry.info.tracks,[]);assert.equal(entry.url,videoUrl);
});

test('A saved match requires the requested language and selects the matching saved id',async()=>{
  const english={...saved,id:'english-save',sourceLanguage:'en'};
  const calls=[];
  const entry=await loadVideoRoute({videoId:id,language:'en'},{user:{id:'owner'},api:async path=>{
    calls.push(path);return path==='/subtitles' ? [saved,english] : english;
  }});
  assert.deepEqual(calls,['/subtitles','/subtitles/english-save']);assert.equal(entry.source,'en');
});

test('A guest direct link loads the requested public caption language',async()=>{
  const calls=[];
  const entry=await loadVideoRoute({videoId:id,language:'en'},{user:null,api:async(path,body,method)=>{
    calls.push(path);assert.equal(method,'POST');assert.equal(body.url,videoUrl);
    if(path==='/videos/inspect') return info;
    assert.equal(body.sourceLanguage,'en');return {captions,draftId:'guest-draft'};
  }});
  assert.deepEqual(calls,['/videos/inspect','/videos/captions']);
  assert.equal(entry.source,'en');assert.equal(entry.isLibrary,false);assert.equal(entry.savedId,null);assert.equal(entry.draftId,'guest-draft');
});

test('No matching save falls back to public captions and an omitted language uses the first track',async()=>{
  const calls=[];
  const entry=await loadVideoRoute({videoId:id},{user:{id:'owner'},api:async(path,body)=>{
    calls.push(path);
    if(path==='/subtitles') return [{...saved,videoId:'F7WEN5wOGZs'}];
    if(path==='/videos/inspect') return info;
    assert.equal(body.sourceLanguage,'zh-Hant');return {captions,draftId:'new-draft'};
  }});
  assert.deepEqual(calls,['/subtitles','/videos/inspect','/videos/captions']);assert.equal(entry.source,'zh-Hant');
});

test('Saved list and detail failures propagate rather than fetching YouTube',async()=>{
  for(const failingPath of ['/subtitles','/subtitles/saved-1']) {
    const failure=Object.assign(new Error('收藏暫時無法讀取'),{status:503});const calls=[];
    await assert.rejects(loadVideoRoute({videoId:id},{user:{id:'owner'},api:async path=>{
      calls.push(path);if(path===failingPath) throw failure;return [saved];
    }}),error=>error===failure);
    assert.ok(calls.every(path=>!path.startsWith('/videos')));
  }
});

test('A canceled route ignores late list, detail, inspect and caption responses',async()=>{
  for(const cancelAt of ['/subtitles','/subtitles/saved-1','/videos/inspect','/videos/captions']) {
    const controller=new AbortController();const calls=[];
    const useSaved=cancelAt.startsWith('/subtitles');
    await assert.rejects(loadVideoRoute({videoId:id},{user:useSaved ? {id:'owner'} : null,signal:controller.signal,api:async path=>{
      calls.push(path);if(path===cancelAt) controller.abort();
      if(path==='/subtitles') return [saved];if(path==='/subtitles/saved-1') return saved;
      return path==='/videos/inspect' ? info : {captions,draftId:'late'};
    }}),{name:'AbortError'});
    assert.equal(calls.at(-1),cancelAt);
  }
  const aborted=new AbortController();aborted.abort();
  await assert.rejects(loadVideoRoute({videoId:id},{signal:aborted.signal,api:()=>assert.fail('Aborted request must not start')}),{name:'AbortError'});
});

test('Unavailable languages and missing or empty captions fail without displaying another language',async()=>{
  let calls=0;
  await assert.rejects(loadVideoRoute({videoId:id,language:'ja'},{api:async()=>{calls++;return info;}}),/指定語言/);
  assert.equal(calls,1);
  await assert.rejects(loadVideoRoute({videoId:id},{api:async()=>({...info,tracks:[]})}),/沒有可讀取的字幕/);
  for(const empty of [[],undefined]) {
    await assert.rejects(loadVideoRoute({videoId:id},{api:async path=>path==='/videos/inspect' ? info : {captions:empty}}),/字幕沒有內容/);
    await assert.rejects(loadVideoRoute({videoId:id},{user:{id:'owner'},api:async path=>path==='/subtitles' ? [saved] : {...saved,captions:empty}}),/字幕沒有內容/);
  }
});

test('A mismatched saved detail cannot be displayed as the requested video',async()=>{
  await assert.rejects(loadVideoRoute({videoId:id},{user:{id:'owner'},api:async path=>path==='/subtitles' ? [saved] : {...saved,videoId:'F7WEN5wOGZs'}}),/收藏內容已變更/);
  await assert.rejects(loadVideoRoute({videoId:'invalid'},{api:()=>assert.fail('Invalid video must not load')}),/影片網址不正確/);
});
