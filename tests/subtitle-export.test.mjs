import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeSrt, buildSubtitleExport, supportsSrt } from '../frontend/subtitle-export.js';

const source = { videoId: 'Y-lawBXkuJI', title: '字幕測試', language: 'zh-Hant', captions: [
  { start: 0, duration: 1.2, text: '你好，世界' },
  { start: 1.5, duration: 2, text: '第二行\n另一段 "引號"' }
] };
const build = (format, overrides = {}) => buildSubtitleExport({ ...source, format, ...overrides });

test('TXT contains every original caption without metadata or filtering', () => {
  const file = build('txt');
  assert.equal(file.content, '你好，世界\n第二行\n另一段 "引號"');
  assert.equal(file.filename, '字幕測試_zh-Hant_Y-lawBXkuJI.txt');
  assert.equal(file.mimeType, 'text/plain;charset=utf-8');
});

test('SRT rounds milliseconds with carry across minutes and hours', () => {
  const file = build('srt', { captions: [
    { start: 59.9996, duration: 0.001, text: '分鐘' },
    { start: 3599.9996, duration: 1.25, text: '小時' },
    { start: 360000.123, duration: 1, text: '長影片' }
  ] });
  assert.equal(file.content, '1\n00:01:00,000 --> 00:01:00,001\n分鐘\n\n2\n01:00:00,000 --> 01:00:01,250\n小時\n\n3\n100:00:00,123 --> 100:00:01,123\n長影片\n');
});

test('SRT preserves explicit overlapping cues and infers only a known later end', () => {
  const captions = [{ start: 0, duration: 3, text: '一' }, { start: 1, duration: null, text: '二' }, { start: 2, duration: 1, text: '三' }];
  assert.equal(supportsSrt(captions), true);
  const content = build('srt', { captions }).content;
  assert.match(content, /00:00:00,000 --> 00:00:03,000/);
  assert.match(content, /00:00:01,000 --> 00:00:02,000/);
});

test('SRT normalizes line breaks and avoids empty lines inside a cue', () => {
  const content = build('srt', { captions: [{ start: 0, duration: 1, text: '甲\r\n\r\n \r\n乙\r丙' }] }).content;
  assert.equal(content, '1\n00:00:00,000 --> 00:00:01,000\n甲\n乙\n丙\n');
});

test('SRT refuses missing, invalid, zero-length and unrepresentable timing', () => {
  for (const cue of [
    { start: null, duration: 2 }, { start: -1, duration: 2 }, { start: 0, duration: null },
    { start: 0, duration: -1 }, { start: 0, duration: 0 }, { start: 0, duration: 0.0001 },
    { start: Infinity, duration: 1 }, { start: 0, duration: Infinity }, { start: Number.MAX_SAFE_INTEGER, duration: 1 }
  ]) {
    const captions = [{ ...cue, text: '字幕' }];
    assert.equal(supportsSrt(captions), false);
    assert.throws(() => build('srt', { captions }), /SRT/);
  }
  assert.equal(supportsSrt([{ start: 0, duration: 1, text: '\n  ' }]), false);
});

test('JSON round trips raw caption text and nullable timing with metadata', () => {
  const captions = [{ start: null, duration: null, text: '🙂\r\n"字幕"' }];
  const result = JSON.parse(build('json', { captions }).content);
  assert.deepEqual(result.captions, captions);
  assert.equal(result.url, 'https://www.youtube.com/watch?v=Y-lawBXkuJI');
  assert.equal(result.language, 'zh-Hant');
  assert.deepEqual(JSON.parse(build('json', { title: null, language: null, videoId: null }).content), {
    title: null, language: null, videoId: null, url: null, captions: source.captions
  });
});

test('CSV has UTF-8 BOM, timing columns, RFC 4180 quotes and multiline cells', () => {
  assert.equal(build('csv').content,
    '\uFEFFindex,start_seconds,end_seconds,duration_seconds,text\r\n1,0,1.2,1.2,"你好，世界"\r\n2,1.5,3.5,2,"第二行\n另一段 ""引號"""\r\n');
  const missing = build('csv', { captions: [{ start: null, duration: null, text: '缺時間' }] });
  assert.match(missing.content, /1,,,,"缺時間"\r\n$/);
});

test('CSV guards formula-like cells including leading whitespace without modifying JSON/TXT', () => {
  for (const text of ['=1+1', '+SUM(A1)', '-1+2', '@SUM(A1)', '\t=HYPERLINK("url")', ' \r\n+1']) {
    const captions = [{ start: 0, duration: 1, text }];
    assert.ok(build('csv', { captions }).content.includes('"\'' + text.replaceAll('"', '""') + '"'));
    assert.equal(build('txt', { captions }).content, text);
    assert.equal(JSON.parse(build('json', { captions }).content).captions[0].text, text);
  }
});

test('Filenames are safe for Windows while retaining Chinese and bounded Unicode titles', () => {
  const file = build('txt', { title: '../CON:<bad>"/\\|?*\u0000', language: 'zh/../', videoId: 'a:b' });
  assert.ok(!/[<>:"/\\|?*\u0000-\u001f]/.test(file.filename));
  assert.ok(!build('txt', { title: 'CON' }).filename.startsWith('CON'));
  assert.equal(build('txt', { title: '...', language: '', videoId: null }).filename, '字幕_und_video.txt');
  const long = build('srt', { title: '好🙂'.repeat(150) }).filename;
  assert.ok(Array.from(long).length < 130);
  assert.ok(new TextEncoder().encode(long).length < 255);
  assert.ok(!/[\uD800-\uDBFF]$/.test(long.split('_')[0]));
  const allLong = build('json', { title: '🙂'.repeat(70), language: '繁體中文'.repeat(20), videoId: '🙂'.repeat(20) }).filename;
  assert.ok(new TextEncoder().encode(allLong).length < 255);
  assert.ok(new TextEncoder().encode(allLong.slice(0, -5)).length <= 240);
  assert.ok(allLong.endsWith('.json'));
});

test('Exports do not mutate source data and reject empty/unknown formats', () => {
  const before = structuredClone(source);
  for (const format of ['txt', 'srt', 'json', 'csv']) build(format);
  assert.deepEqual(source, before);
  assert.throws(() => build('html'), /不支援/);
  assert.throws(() => build('txt', { captions: [] }), /沒有/);
  assert.throws(() => build('txt', { captions: [{ text: null }] }), /格式不正確/);
  assert.equal(supportsSrt([]), false);
});


test('Blank rows cannot disable a valid SRT and emitted blocks are numbered consecutively',()=>{
  const captions=[{start:0,duration:0,text:'  '},{start:0,duration:1,text:'A'},{start:null,duration:null,text:'\n'},{start:2,duration:1,text:'B'},{start:3,duration:null,text:''}];
  const before=structuredClone(captions), result=analyzeSrt(captions), output=build('srt',{captions});
  assert.equal(result.supported,true);assert.equal(result.blankCount,3);assert.equal(output.segmentCount,2);
  assert.equal(output.content,'1\n00:00:00,000 --> 00:00:01,000\nA\n\n2\n00:00:02,000 --> 00:00:03,000\nB\n');
  assert.deepEqual(captions,before);assert.equal(build('txt',{captions}).content,captions.map(c=>c.text).join('\n'));
  assert.deepEqual(JSON.parse(build('json',{captions}).content).captions,captions);
});

test('Missing and zero durations use the next later millisecond across equal starts',()=>{
  const captions=[{start:0,duration:0,text:'A'},{start:0,duration:null,text:'B'},{start:0.0001,duration:1,text:'C'},{start:2,duration:1,text:'D'}];
  const result=analyzeSrt(captions);assert.equal(result.supported,true);assert.equal(result.inferredCount,2);
  assert.deepEqual(result.cues.slice(0,2).map(c=>c.endMs),[2000,2000]);
  assert.equal(result.cues[2].endMs,1000); // Explicit overlap is retained.
  assert.match(build('csv',{captions}).content,/1,0,2,0,"A"/);
});

test('A trailing blank timestamp can bound a prior cue without inventing a final end',()=>{
  const captions=[{start:1,duration:0,text:'A'},{start:4,duration:null,text:' '}];
  assert.equal(analyzeSrt(captions).supported,true);
  assert.match(build('srt',{captions}).content,/00:00:01,000 --> 00:00:04,000/);
  const missing=analyzeSrt([{start:1,duration:0,text:'A'}]);
  assert.equal(missing.supported,false);assert.equal(missing.issues[0].reason,'missing_end');
});

test('Timing diagnostics retain original segment indexes and distinguish failure reasons',()=>{
  const captions=[{text:' '},{start:null,duration:1,text:'A'},{start:0,duration:-1,text:'B'},{start:0,duration:0.0001,text:'C'},{start:2,duration:null,text:'D'}];
  const result=analyzeSrt(captions);assert.equal(result.supported,false);
  assert.deepEqual(result.issues.map(({index,reason})=>({index,reason})),[
    {index:2,reason:'missing_start'},{index:3,reason:'invalid_duration'},
    {index:4,reason:'invalid_range'},{index:5,reason:'missing_end'}]);
  assert.throws(()=>build('srt',{captions}),/SRT/); // Never silently discard non-empty broken cues.
  assert.equal(analyzeSrt([{text:' \n ',start:0,duration:1}]).reason,'no_text');
  assert.equal(analyzeSrt([{text:null}]).reason,'invalid_data');
});

test('Next-later timing handles nonchronological data and large repeated-start groups',()=>{
  const result=analyzeSrt([{start:0,duration:0,text:'A'},{start:5,duration:1,text:'B'},{start:2,duration:1,text:'C'}]);
  assert.equal(result.cues[0].endMs,5000);
  const captions=Array.from({length:10000},()=>({start:0,duration:0,text:'A'}));
  captions.push({start:10,duration:1,text:'B'});
  const large=analyzeSrt(captions);assert.equal(large.supported,true);assert.equal(large.inferredCount,10000);assert.equal(large.cues.length,10001);
});
