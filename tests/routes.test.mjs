import test from 'node:test';
import assert from 'node:assert/strict';
import { parseRoute, videoPath, readRoute, navigateRoute } from '../frontend/routes.js';

const id = 'Y-lawBXkuJI';
const video = `/videos/${id}`;

test('Home, favorites and video pages have distinct canonical URLs', () => {
  assert.deepEqual(parseRoute('/'), { page:'workspace', videoId:null, language:'', path:'/' });
  for (const path of ['/favorites', '/favorites/']) {
    assert.deepEqual(parseRoute(path, '?tracking=ignored'), { page:'library', videoId:null, language:'', path:'/favorites' });
  }
  assert.deepEqual(parseRoute(`${video}/`), { page:'detail', videoId:id, language:'', path:video });
});

test('Video URLs preserve the selected language while discarding unrelated parameters', () => {
  assert.deepEqual(parseRoute(video, '?tracking=1&lang=zh%2DHant'), {
    page:'detail', videoId:id, language:'zh-Hant', path:`${video}?lang=zh-Hant`
  });
  assert.equal(videoPath(id, 'en_US'), `${video}?lang=en_US`);
  assert.equal(parseRoute(video, '?lang=').path, video);
  assert.equal(readRoute({ pathname:video, search:'?lang=en' }).language, 'en');
});

test('Malformed and ambiguous language parameters are rejected', () => {
  for (const search of ['?lang=en&lang=zh', '?lang=en%2Fzh', '?lang=%E0%A4%A', '?lang=hello+world', `?lang=${'x'.repeat(31)}`]) {
    assert.equal(parseRoute(video, search).page, 'not-found', search);
  }
  for (const language of [null, 123, 'en/zh', 'a b', 'x'.repeat(31)]) assert.throws(() => videoPath(id, language));
});

test('Unknown, unsafe, incomplete and malformed encoded paths remain not-found', () => {
  for (const path of [
    null, '', '/other', '/videos', '/videos/short', `${video}/extra`, `${video}//`, '/favorites//',
    '//attacker.test/favorites', 'https://attacker.test/favorites', '/\\attacker.test/favorites',
    '/videos/../favorites', '/videos/%2FY-lawBXkuJI', '/favorites%2f', '/%5cfavorites', '/%252ffavorites',
    '/%E0%A4%A', '/favorites%00', '/favorites?ignored', '/favorites#x', '/favorites\n'
  ]) assert.equal(parseRoute(path).page, 'not-found', String(path));
  for (const value of [null, 123, 'short', `${id}/extra`]) assert.throws(() => videoPath(value));
  assert.equal(parseRoute('/videos/%59-lawBXkuJI').path, video);
});

function fakeBrowser(initial = '/') {
  const location = { pathname:initial, search:'' };
  const calls = [];
  const record = method => (state, title, path) => {
    calls.push({ method, state, title, path });
    const url = new URL(path, 'https://caption.test');
    location.pathname=url.pathname;location.search=url.search;
  };
  return { location, calls, history:{pushState:record('push'),replaceState:record('replace')} };
}

test('Navigation pushes distinct pages and retains caller history state', () => {
  const browser=fakeBrowser();
  assert.equal(navigateRoute(browser.history, browser.location, '/favorites').page, 'library');
  const state={from:'favorites', savedId:'owned-record'};
  const route=navigateRoute(browser.history, browser.location, `${video}?lang=en`, {state});
  assert.equal(route.page, 'detail');
  assert.deepEqual(browser.calls, [
    {method:'push',state:{},title:'',path:'/favorites'},
    {method:'push',state,title:'',path:`${video}?lang=en`}
  ]);
  assert.deepEqual(readRoute(browser.location), route);
});

test('Replace navigation and same-page navigation do not add history entries', () => {
  const browser=fakeBrowser('/favorites/');
  navigateRoute(browser.history,browser.location,'/favorites');
  navigateRoute(browser.history,browser.location,video,{replace:true});
  navigateRoute(browser.history,browser.location,video,{state:{from:'workspace'}});
  assert.deepEqual(browser.calls.map(call=>call.method), ['replace','replace','replace']);
  assert.equal(browser.location.pathname, video);
});

test('Navigation cannot push external, API, unknown or hash-only destinations', () => {
  const browser=fakeBrowser();
  for(const path of ['https://attacker.test/', '//attacker.test/', '/api/subtitles', '/missing', `${video}#caption`, '#x', null]) {
    assert.throws(()=>navigateRoute(browser.history,browser.location,path));
  }
  assert.equal(browser.calls.length,0);
});
