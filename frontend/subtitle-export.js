const FORMATS = {
  txt: 'text/plain;charset=utf-8',
  srt: 'application/x-subrip;charset=utf-8',
  json: 'application/json;charset=utf-8',
  csv: 'text/csv;charset=utf-8'
};
const SRT_ERROR = '部分字幕缺少有效的時間或文字，無法匯出 SRT；請改用 TXT、JSON 或 CSV。';
const validSeconds = value => typeof value === 'number' && Number.isFinite(value) && value >= 0;

function validateCaptions(captions) {
  if (!Array.isArray(captions) || !captions.length) throw new Error('目前沒有可匯出的字幕。');
  if (captions.some(cue => !cue || typeof cue.text !== 'string')) throw new Error('字幕內容格式不正確，請重新讀取字幕。');
}

// Blank cues remain usable timestamp boundaries. This stack avoids repeated scans.
function followingEnds(captions) {
  const ends=Array(captions.length).fill(null), stack=[];
  for(let index=captions.length-1;index>=0;index--) {
    const start=captions[index].start;
    if(!validSeconds(start)) continue;
    const ms=Math.round(start*1000);
    if(!Number.isSafeInteger(ms)) continue;
    while(stack.length && Math.round(stack.at(-1)*1000)<=ms) stack.pop();
    ends[index]=stack.at(-1) ?? null;
    stack.push(start);
  }
  return ends;
}

function endSeconds(cue, followingEnd) {
  if(!validSeconds(cue.start)) return null;
  if(cue.duration == null || cue.duration === 0) return followingEnd;
  if(!validSeconds(cue.duration) || cue.duration<=0) return null;
  const end=cue.start+cue.duration;
  return Number.isFinite(end) ? end : null;
}

export function analyzeSrt(captions) {
  const result={supported:false,cues:[],blankCount:0,inferredCount:0,issues:[],reason:null};
  try {validateCaptions(captions);} catch {return {...result,reason:'invalid_data'};}
  const ends=followingEnds(captions);
  captions.forEach((cue,index)=>{
    const text=cue.text.replace(/\r\n?/g,'\n').split('\n').filter(line=>line.trim()).join('\n');
    if(!text) {result.blankCount++;return;}
    const end=endSeconds(cue,ends[index]);
    const startMs=validSeconds(cue.start) ? Math.round(cue.start*1000) : null, endMs=Math.round(end*1000);
    let reason=null;
    if(!validSeconds(cue.start)) reason='missing_start';
    else if(cue.duration != null && cue.duration !== 0 && (!validSeconds(cue.duration) || end===null)) reason='invalid_duration';
    else if(end===null) reason='missing_end';
    else if(!Number.isSafeInteger(startMs) || !Number.isSafeInteger(endMs) || endMs<=startMs) reason='invalid_range';
    if(reason) {result.issues.push({index:index+1,start:cue.start,reason});return;}
    if(cue.duration == null || cue.duration === 0) result.inferredCount++;
    result.cues.push({startMs,endMs,text});
  });
  result.supported=result.cues.length>0 && result.issues.length===0;
  if(!result.supported) result.reason=result.issues.length ? 'timing' : 'no_text';
  return result;
}

export function supportsSrt(captions) {return analyzeSrt(captions).supported;}

function timestamp(ms) {
  const hours = Math.floor(ms / 3600000);
  const minutes = Math.floor(ms / 60000) % 60;
  const seconds = Math.floor(ms / 1000) % 60;
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')},${String(ms % 1000).padStart(3, '0')}`;
}

function safeName(value, fallback, limit, byteLimit) {
  const cleaned = String(value ?? '').replace(/[<>:"/\\|?*\u0000-\u001f\u007f]/g, '_').trim().replace(/[. ]+$/g, '');
  const characters = Array.from(cleaned).slice(0, limit);
  const encoder = new TextEncoder();
  while (encoder.encode(characters.join('')).length > byteLimit) characters.pop();
  const shortened = characters.join('').replace(/[. ]+$/g, '');
  const name = shortened || fallback;
  return /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(name) ? `_${name}` : name;
}

function filename({ title, language, videoId }, format) {
  return `${safeName(title, '字幕', 70, 174)}_${safeName(language, 'und', 20, 30)}_${safeName(videoId, 'video', 20, 30)}.${format}`;
}

function csvText(text) {
  // Quoting alone does not stop spreadsheets from interpreting formulas.
  const safe = /^[\s\u0000-\u001f]*[=+@-]/u.test(text) ? "'" + text : text;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function buildSubtitleExport({ format, videoId, title, language, captions }) {
  if (!Object.hasOwn(FORMATS, format)) throw new Error('不支援的匯出格式。');
  validateCaptions(captions);
  let content, segmentCount=captions.length;
  if (format === 'txt') content = captions.map(cue => cue.text).join('\n');
  if (format === 'srt') {
    const analysis=analyzeSrt(captions);
    if(!analysis.supported) throw new Error(SRT_ERROR);
    segmentCount=analysis.cues.length;
  content = analysis.cues.map((cue, index) => `${index + 1}\n${timestamp(cue.startMs)} --> ${timestamp(cue.endMs)}\n${cue.text}\n`).join('\n');
  }
  if (format === 'json') content = JSON.stringify({
    videoId: videoId ?? null,
    title: title ?? null,
    language: language ?? null,
    url: videoId ? `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}` : null,
    captions: captions.map(cue => ({ start: cue.start ?? null, duration: cue.duration ?? null, text: cue.text }))
  }, null, 2);
  if (format === 'csv') {
    const ends=followingEnds(captions);
    const rows = captions.map((cue, index) => [
      index + 1,
      validSeconds(cue.start) ? cue.start : '',
      endSeconds(cue, ends[index]) ?? '',
      validSeconds(cue.duration) ? cue.duration : '',
      csvText(cue.text)
    ].join(','));
    content = '\uFEFFindex,start_seconds,end_seconds,duration_seconds,text\r\n' + rows.join('\r\n') + '\r\n';
  }
  return { content, segmentCount, mimeType: FORMATS[format], filename: filename({ title, language, videoId }, format) };
}
