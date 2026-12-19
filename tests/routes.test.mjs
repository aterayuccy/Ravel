import test from 'node:test';
import assert from 'node:assert/strict';
import { parseRoute, videoPath, readRoute, restoreRoute, navigateRoute } from '../frontend/routes.js';

const id = 'Y-lawBXkuJI';
const video = `/videos/${id}`;

test('Home, favorites and video pages have distinct canonical URLs', () => {
  assert.deepEqual(parseRoute('/'), { page:'workspace', videoId:null, language:'', path:'/' });
  for (const path of ['/favorites', '/favorites/']) {
    assert.deepEqual(parseRoute(path, '?tracking=ignored'), { page:'library', videoId:null, language:'', path:'/favorites' });
  }
  assert.deepEqual(parseRoute(`${video}/`), { page:'detail', videoId:id, language:'', path:video });
});

test('Old video URLs restore the track but canonical video URLs are language-neutral', () => {
  assert.deepEqual(parseRoute(video, '?tracking=1&lang=zh%2DHant'), {
    page:'detail', videoId:id, language:'zh-Hant', path:video
  });
  assert.equal(videoPath(id), video);
  assert.equal(parseRoute(video, '?lang=').path, video);
  assert.equal(readRoute({ pathname:video, search:'?lang=en' }).language, 'en');
});

test('Malformed and ambiguous language parameters are rejected', () => {
  for (const search of ['?lang=en&lang=zh', '?lang=en%2Fzh', '?lang=%E0%A4%A', '?lang=hello+world', `?lang=${'x'.repeat(31)}`]) {
    assert.equal(parseRoute(video, search).page, 'not-found', search);
  }
  for (const track of [123, 'en/zh', 'a b', 'x'.repeat(31)]) assert.throws(() => navigateRoute({}, {}, video, {state:{track}}));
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
    history.state=state;
    const url = new URL(path, 'https://caption.test');
    location.pathname=url.pathname;location.search=url.search;
  };
  const history={pushState:record('push'),replaceState:record('replace'),state:null};
  return { location, calls, history };
}

test('Navigation pushes distinct pages and retains caller history state', () => {
  const browser=fakeBrowser();
  assert.equal(navigateRoute(browser.history, browser.location, '/favorites').page, 'library');
  const state={from:'favorites', savedId:'owned-record'};
  const route=navigateRoute(browser.history, browser.location, `${video}?lang=en`, {state});
  assert.equal(route.page, 'detail');
  assert.deepEqual(browser.calls, [
    {method:'push',state:{},title:'',path:'/favorites'},
    {method:'push',state:{...state,track:'en'},title:'',path:video}
  ]);
  assert.deepEqual(readRoute(browser.location,browser.history.state), route);
});

test('Replace navigation and same-page navigation do not add history entries', () => {
  const browser=fakeBrowser('/favorites/');
  navigateRoute(browser.history,browser.location,'/favorites');
  navigateRoute(browser.history,browser.location,video,{replace:true});
  navigateRoute(browser.history,browser.location,video,{state:{from:'workspace'}});
  assert.deepEqual(browser.calls.map(call=>call.method), ['replace','replace','replace']);
  assert.equal(browser.location.pathname, video);
});

test('Track changes survive refresh and Back without a language in the URL', () => {
  const {history,location,calls}=fakeBrowser(video);
  location.search='?lang=zh-TW';
  history.state={fromFavorites:true};
  assert.equal(restoreRoute(history,location).language,'zh-TW');
  assert.equal(location.search,'');
  assert.equal(history.state.fromFavorites,true);
  navigateRoute(history,location,video,{state:{track:'en'}});
  assert.equal(restoreRoute(history,location).language,'en');
  assert.equal(readRoute(location,calls[0].state).language,'zh-TW');
  assert.deepEqual(calls.map(c=>[c.method,c.path]),[['replace',video],['push',video]]);
});

test('Navigation cannot push external, API, unknown or hash-only destinations', () => {
  const browser=fakeBrowser();
  for(const path of ['https://attacker.test/', '//attacker.test/', '/api/subtitles', '/missing', `${video}#caption`, '#x', null]) {
    assert.throws(()=>navigateRoute(browser.history,browser.location,path));
  }
  assert.equal(browser.calls.length,0);
});
