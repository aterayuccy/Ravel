import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const base='https://downtube.alwaysdata.net';
test('The public homepage exposes DownTube as its search and sharing title', async () => {
  const html = await readFile(new URL('../frontend/index.html', import.meta.url), 'utf8');
  assert.match(html, /<title>DownTube<\/title>/);
  for (const property of ['og:title', 'og:site_name']) {
    const tag = html.match(new RegExp('<meta\\b[^>]*property="' + property + '"[^>]*>'))?.[0];
    assert.ok(tag, property);
    assert.match(tag, /content="DownTube"/);
  }
});

test('Both public guides introduce guest and account access, then the six reader features', async () => {
  const xml = await readFile(new URL('../frontend/public/sitemap.xml', import.meta.url), 'utf8');
  const paths = ['/', '/guide/en/', '/guide/zh-TW/'];
  assert.deepEqual([...xml.matchAll(/<loc>(.*?)<\/loc>/g)].map(match => match[1]), paths.map(path => base + path));

  const languages = [
    {
      lang: 'en',
      brand: 'DownTube',
      heading: 'How it works',
      guestAccess: [/free/i, /without an account|no account|without signing in|no sign[ -]?in/i],
      memberAccess: [/sign[ -]?in|log[ -]?in/i, /save/i, /organiz|categor/i],
      features: ['Read captions', 'Timeline', 'Search captions', 'Copy captions', 'Export files', 'Save and organize']
    },
    {
      lang: 'zh-TW',
      brand: 'Youtube 字幕閱讀器',
      heading: '使用說明',
      guestAccess: [/免費/, /免登入/],
      memberAccess: [/登入/, /收藏/, /分類/],
      features: ['讀取字幕', '時間軸', '搜尋字幕', '複製字幕', '匯出檔案', '收藏與分類']
    }
  ];

  for (const {lang, brand, heading, guestAccess, memberAccess, features} of languages) {
    const html = await readFile(new URL(`../frontend/guide/${lang}/index.html`, import.meta.url), 'utf8');
    assert.ok(html.includes(`<html lang="${lang}">`));
    assert.ok(html.includes(`${base}/guide/${lang}/`));
    assert.ok(html.includes('hreflang="en"') && html.includes('hreflang="zh-Hant"'));
    const headerScript = html.match(/<script\b[^>]*\bsrc="\/guide-header\.jsx"[^>]*>/)?.[0];
    assert.match(headerScript ?? '', /\btype="module"/);

    const header = html.match(/<header\b[^>]*>([\s\S]*?)<\/header>/)?.[1];
    const homeLink = header?.match(/<a\b[^>]*\bhref="\/"[^>]*>([\s\S]*?)<\/a>/)?.[1];
    assert.ok(homeLink?.includes(brand), `${lang} logo links to the homepage`);
    const main = html.match(/<main\b[^>]*>([\s\S]*?)<\/main>/)?.[1];
    assert.ok(main, `${lang} guide content`);
    assert.doesNotMatch(main, /<a\b[^>]*\bhref="\/"/, 'Home link belongs in the header');
    const headings = [...main.matchAll(/<h([12])\b[^>]*>([\s\S]*?)<\/h\1>/g)];
    assert.deepEqual(headings.map(match => match[1]), ['1', ...features.map(() => '2')]);
    const headingText = match => match[2].replace(/<[^>]+>/g, ' ').trim();
    assert.equal(headingText(headings[0]), heading);
    assert.match(headings[0][0], /<h1 class="sr-only">/);
    const intro = main.slice(headings[0].index + headings[0][0].length, headings[1].index);
    const list = intro.match(/<ul\b[^>]*>([\s\S]*?)<\/ul>/)?.[1];
    assert.ok(list, `${lang} access summary list`);
    const items = [...list.matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/g)];
    assert.equal(items.length, 2);
    for (const term of guestAccess) assert.match(items[0][1], term);
    for (const term of memberAccess) assert.match(items[1][1], term);
    assert.deepEqual(headings.slice(1).map(headingText), features);
    for (const format of ['TXT', 'SRT', 'JSON', 'CSV']) assert.ok(main.includes(format));
  }
});
// Opt-in, localhost only: never run abuse/regression probes against the public host.
const local=process.env.SECURITY_BASE_URL;
test('HTTP boundary: noindex, real 404, CSRF, protected data and cookie/IP-spoof-resistant quota',{skip:!local},async()=>{
 const url=new URL(local);assert.ok(['127.0.0.1','localhost','[::1]'].includes(url.hostname));
 for(const path of ['/guide/en/','/guide/zh-TW/']) {const guide=await fetch(local+path);assert.equal(guide.status,200);assert.match(await guide.text(),/<h1\b[^>]*>/);}
 let r=await fetch(local+'/favorites');assert.equal(r.status,200);assert.match(r.headers.get('x-robots-tag'),/noindex/);assert.match(await r.text(),/name="robots" content="noindex, nofollow"/);
 for(const path of ['/videos/dQw4w9WgXcQ','/api/health']) {r=await fetch(local+path);assert.match(r.headers.get('x-robots-tag'),/noindex/);}
 for(const path of ['/missing-path','/assets/missing.js','/.env','/backend/appsettings.Development.json','/videos/bad-id','/api/no-such-route']){r=await fetch(local+path);assert.equal(r.status,404,path);}
 r=await fetch(local+'/api/subtitles');assert.equal(r.status,401);assert.equal(r.headers.get('cache-control'),'no-store');
 r=await fetch(local+'/api/auth/logout',{method:'POST',headers:{Origin:'https://evil.example'}});assert.equal(r.status,403);assert.equal(r.headers.get('access-control-allow-origin'),null);
 for(let i=0;i<130;i++){
 r=await fetch(local+'/api/no-such-route',{headers:{Cookie:`caption.guest=changed-${i}`,'X-Forwarded-For':`192.0.2.${i%250}`,'X-Real-IP':`198.51.100.${i%250}`}});
 if(r.status===429)break;assert.equal(r.status,404);
 }
 assert.equal(r.status,429);assert.ok(Number(r.headers.get('retry-after'))>0);
 assert.equal((await fetch(local+'/api/health')).status,200,'health stays available during quota exhaustion');
});
