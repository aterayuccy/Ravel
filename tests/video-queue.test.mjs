import test from 'node:test';
import assert from 'node:assert/strict';
import { MAX_QUEUE_SIZE, parseVideoUrl, addQueueItem, loadQueuedVideos } from '../frontend/video-queue.js';

const ids = ['Y-lawBXkuJI', 'F7WEN5wOGZs', 'fB0xtVVADmQ'];
const url = id => `https://www.youtube.com/watch?v=${id}`;
const queue = () => ids.reduce((entries, id) => addQueueItem(entries, url(id)), []);
const info = id => ({ id, title: `影片 ${id}`, channelName: '測試頻道', thumbnailUrl: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`, tracks: [{ code: 'zh-Hant', name: '繁體中文' }] });
const captions = { captions: [{ start: 0, duration: 2, text: '完整字幕' }], draftId: 'draft-1' };
function updatesFor(entries) {
  const state = structuredClone(entries);
  const updates = [];
  return { state, updates, onUpdate: (id, patch) => {
    updates.push({ id, ...patch });
    Object.assign(state.find(entry => entry.id === id), patch);
  } };
}

test('YouTube URL variants normalize to one video without timestamp or tracking parameters', () => {
  for (const input of [
    ` ${url(ids[0])}&t=22s `,
    `https://youtu.be/${ids[0]}?si=abc`,
    `https://youtube.com:443/watch?v=${ids[0]}#caption`,
    `https://m.youtube.com/shorts/${ids[0]}`,
    `https://www.youtube.com/live/${ids[0]}/`,
    `https://youtube.com/embed/${ids[0]}`
  ]) assert.deepEqual(parseVideoUrl(input), { id: ids[0], url: url(ids[0]) });
});

test('Invalid URLs, unsafe hosts, credentials and non-default ports are rejected', () => {
  for (const input of [
    '', null, 'not a url', `http://youtube.com/watch?v=${ids[0]}`,
    `https://youtube.com.attacker.test/watch?v=${ids[0]}`,
    `https://youtube.com@attacker.test/watch?v=${ids[0]}`,
    `https://person:password@youtube.com/watch?v=${ids[0]}`,
    `https://youtube.com:8443/watch?v=${ids[0]}`,
    `https://www.youtu.be/${ids[0]}`, 'https://youtube.com/playlist?list=abc',
    'https://youtube.com/watch?v=short', `https://youtube.com/watch/?v=${ids[0]}`,
    `https://youtu.be/${ids[0]}/extra`, `https://youtube.com/watch?v=${ids[0]}%22`
  ]) assert.throws(() => parseVideoUrl(input), /YouTube/);
});

test('Adding entries rejects duplicate videos and protects the existing queue', () => {
  const entries = addQueueItem([], url(ids[0]));
  const before = structuredClone(entries);
  assert.throws(() => addQueueItem(entries, `https://youtu.be/${ids[0]}?t=9`), /重複/);
  const next = addQueueItem(entries, url(ids[1]));
  assert.equal(next.length, 2);
  assert.deepEqual(entries, before);
  assert.deepEqual(next[1], { id: ids[1], url: url(ids[1]), status: 'waiting', info: null, source: '', captions: null, draftId: null, savedId: null, error: '' });
  const full = Array.from({ length: MAX_QUEUE_SIZE }, (_, index) => ({ id: `test${index}` }));
  assert.throws(() => addQueueItem(full, url(ids[0])), /10 支/);
});

test('A failed video does not prevent later videos from loading; requests stay sequential', async () => {
  const entries = queue();
  const before = structuredClone(entries);
  const observed = updatesFor(entries);
  const calls = [];
  let active = 0;
  const api = async (path, body, method, signal) => {
    assert.equal(method, 'POST');
    assert.equal(signal, undefined);
    assert.equal(active++, 0);
    await Promise.resolve();
    active--;
    const id = parseVideoUrl(body.url).id;
    calls.push([path, id]);
    if (path === '/videos/inspect') return info(id);
    assert.equal(body.sourceLanguage, 'zh-Hant');
    if (id === ids[1]) throw new Error('YouTube 暫時限制流量');
    return captions;
  };
  assert.deepEqual(await loadQueuedVideos(entries, { api, onUpdate: observed.onUpdate }), { completed: 2, failed: 1, cancelled: false });
  assert.deepEqual(calls, ids.flatMap(id => [['/videos/inspect', id], ['/videos/captions', id]]));
  assert.deepEqual(observed.state.map(entry => entry.status), ['ready', 'error', 'ready']);
  assert.equal(observed.state[1].info.channelName, '測試頻道');
  assert.equal(observed.state[1].error, 'YouTube 暫時限制流量');
  assert.deepEqual(entries, before);
});

test('A retry processes only waiting or failed entries and preserves completed captions', async () => {
  const entries = queue();
  entries[0] = { ...entries[0], status: 'ready', ...captions, savedId: 'saved-1' };
  entries[1].status = 'error';
  const observed = updatesFor(entries);
  const called = [];
  const api = async (path, body) => {
    const id = parseVideoUrl(body.url).id;
    called.push(id);
    return path === '/videos/inspect' ? info(id) : captions;
  };
  assert.deepEqual(await loadQueuedVideos(entries, { api, onUpdate: observed.onUpdate }), { completed: 2, failed: 0, cancelled: false });
  assert.deepEqual(called, [ids[1], ids[1], ids[2], ids[2]]);
  assert.deepEqual(observed.state[0], entries[0]);
});

test('Missing tracks and empty transcripts show per-video errors without ready cards', async () => {
  const entries = queue().slice(0, 2);
  const observed = updatesFor(entries);
  const api = async (path, body) => {
    const id = parseVideoUrl(body.url).id;
    if (path === '/videos/inspect') return { ...info(id), tracks: id === ids[0] ? [] : info(id).tracks };
    return { captions: [], draftId: 'empty' };
  };
  assert.deepEqual(await loadQueuedVideos(entries, { api, onUpdate: observed.onUpdate }), { completed: 0, failed: 2, cancelled: false });
  assert.match(observed.state[0].error, /沒有可讀取的字幕/);
  assert.match(observed.state[1].error, /沒有內容/);
  assert.ok(observed.state.every(entry => entry.status === 'error' && entry.info));
});

test('Cancelling an in-flight video keeps completed results and leaves the rest waiting', async () => {
  const entries = queue();
  const observed = updatesFor(entries);
  const controller = new AbortController();
  const calls = [];
  const api = async (path, body, method, signal) => {
    const id = parseVideoUrl(body.url).id;
    calls.push([path, id]);
    if (id === ids[1] && path === '/videos/captions') {
      return new Promise((resolve, reject) => {
        signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true });
        controller.abort();
      });
    }
    return path === '/videos/inspect' ? info(id) : captions;
  };
  assert.deepEqual(await loadQueuedVideos(entries, { api, signal: controller.signal, onUpdate: observed.onUpdate }), { completed: 1, failed: 0, cancelled: true });
  assert.deepEqual(observed.state.map(entry => entry.status), ['ready', 'waiting', 'waiting']);
  assert.equal(observed.state[0].captions[0].text, '完整字幕');
  assert.equal(observed.state[1].info.id, ids[1]);
  assert.equal(observed.state[1].error, '');
  assert.ok(calls.every(([, id]) => id !== ids[2]));
});

test('Late responses after cancellation cannot publish a ready card or launch another request', async () => {
  const entries = queue();
  const observed = updatesFor(entries);
  const controller = new AbortController();
  let calls = 0;
  const api = async () => { calls++; controller.abort(); return info(ids[0]); };
  assert.deepEqual(await loadQueuedVideos(entries, { api, signal: controller.signal, onUpdate: observed.onUpdate }), { completed: 0, failed: 0, cancelled: true });
  assert.equal(calls, 1);
  assert.ok(observed.state.every(entry => entry.status === 'waiting'));
});
