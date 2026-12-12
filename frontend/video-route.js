function checkAbort(signal) {
  if(signal?.aborted) throw new DOMException('Aborted','AbortError');
}

export function canUseVideoEntry(entry,user) {
  if(!entry) return false;
  if(entry.ownerId) return entry.ownerId===user?.id;
  return !entry.isLibrary && !entry.savedId;
}

function requireCaptions(captions) {
  if(!Array.isArray(captions) || !captions.length) throw new Error('這支影片的字幕沒有內容，請選擇其他有字幕的影片。');
  return captions;
}

// Route loading never writes the URL; its caller commits only the current request.
export async function loadVideoRoute(route,{user,api,signal}) {
  checkAbort(signal);
  const {videoId,language=''}=route;
  if(!/^[a-zA-Z0-9_-]{11}$/.test(videoId || '')) throw new Error('影片網址不正確，請回首頁重新加入影片。');
  const url=`https://www.youtube.com/watch?v=${videoId}`;
  if(user) {
    const savedItems=await api('/subtitles',undefined,'GET',signal);
    checkAbort(signal);
    const saved=savedItems.find(item=>item.videoId===videoId && (!language || item.sourceLanguage===language));
    if(saved) {
      const data=await api(`/subtitles/${saved.id}`,undefined,'GET',signal);
      checkAbort(signal);
      if(data.videoId!==videoId || (language && data.sourceLanguage!==language)) throw new Error('收藏內容已變更，請回到收藏頁重新開啟。');
      return {
        id:videoId,url,
        info:{id:videoId,title:data.title,channelName:data.channelName,thumbnailUrl:data.thumbnailUrl,tracks:[]},
        source:data.sourceLanguage,captions:requireCaptions(data.captions),draftId:null,savedId:saved.id,isLibrary:true,notice:''
      };
    }
  }
  const info=await api('/videos/inspect',{url},'POST',signal);
  checkAbort(signal);
  const tracks=Array.isArray(info.tracks) ? info.tracks : [];
  if(!tracks.length) throw new Error('這支影片沒有可讀取的字幕，請換一支有字幕的影片。');
  const source=language || tracks[0].code;
  if(!tracks.some(track=>track.code===source)) throw new Error('這支影片沒有提供指定語言的字幕，請回首頁重新讀取並選擇影片提供的語言。');
  const data=await api('/videos/captions',{url,sourceLanguage:source},'POST',signal);
  checkAbort(signal);
  return {id:videoId,url,info,source,captions:requireCaptions(data.captions),draftId:data.draftId,savedId:null,isLibrary:false,notice:''};
}
