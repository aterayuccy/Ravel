import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {fileURLToPath,pathToFileURL} from 'node:url';
const require=createRequire(new URL('../frontend/package.json',import.meta.url));
const React=require('react'),{renderToStaticMarkup}=require('react-dom/server');
const {createServer}=await import(pathToFileURL(require.resolve('vite')).href);
const server=await createServer({root:fileURLToPath(new URL('../frontend',import.meta.url)),server:{middlewareMode:true},appType:'custom',logLevel:'silent'});
after(()=>server.close());
const {default:Reader}=await server.ssrLoadModule('/SubtitleReader.jsx');
const {PreferencesProvider}=await server.ssrLoadModule('/preferences.jsx');
const {savePreference}=await server.ssrLoadModule('/preferences.js');
const {default:AuthDialog}=await server.ssrLoadModule('/AuthDialog.jsx');
const {default:SiteHeader}=await server.ssrLoadModule('/SiteHeader.jsx');
const captions=[{start:0,duration:0,text:'First subtitle'},{start:0,duration:0,text:' '},{start:0,duration:1,text:'Same start, separate text'},{start:2,duration:null,text:'Uses blank boundary'},{start:4,duration:null,text:'\n '},{start:6,duration:1,text:'Final subtitle'}];
function render(data,locale='en'){
 savePreference('locale',locale);
 return renderToStaticMarkup(React.createElement(PreferencesProvider,null,React.createElement(Reader,{entry:{info:{id:'dQw4w9WgXcQ',title:'Timing test',tracks:[]},source:'en',captions:data},query:'',onQueryChange:()=>{},locked:false,saving:false})));
}
test('Reader hides blank rows without removing different captions with equal starts',()=>{
 const html=render(captions);
 assert.equal((html.match(/class="caption"/g)||[]).length,4);
 assert.ok(html.includes('Hidden 2 empty subtitle segments.'));
 assert.ok(html.includes('Same start, separate text'));
 assert.ok(html.includes('4 subtitle segments in chronological order'));
});
test('Recoverable timings keep the SRT option enabled and explain skipped/inferred segments',()=>{
 const html=render(captions), option=html.match(/<option value="srt"([^>]*)>/);
 assert.ok(option);assert.ok(!option[1].includes('disabled'));
 assert.ok(html.includes('SRT export skips 2 empty subtitle segments.'));
 assert.ok(html.includes('the end time for 2 segments'));
 assert.ok(!html.includes('timing unavailable'));
});
test('An unresolved last caption disables SRT and identifies its original segment and cause',()=>{
 const html=render([...captions,{start:8,duration:null,text:'Missing final end'}]);
 assert.match(html,/<option value="srt"[^>]*disabled/);
 assert.ok(html.includes('Segment 7: '));
 assert.ok(html.includes('No duration or later timestamp is available to determine the end time.'));
 assert.ok(html.includes('1 subtitle segments need timing correction'));
});
test('Timing diagnostics and empty-only subtitles explain the actual problem in Traditional Chinese',()=>{
 const html=render([...captions,{start:8,duration:null,text:'Missing final end'}],'zh-TW');
 assert.ok(html.includes('第 7 段：'));assert.ok(html.includes('無法確定結束時間'));
 const empty=render([{start:0,duration:0,text:' '}],'zh-TW');
 assert.ok(empty.includes('沒有可匯出為 SRT 的非空白字幕'));
 assert.equal((empty.match(/class="caption"/g)||[]).length,0);
});

test('Both languages use Ravel and only registration enforces the new password rule',()=>{
  const renderComponent=(component,props)=>renderToStaticMarkup(React.createElement(PreferencesProvider,null,React.createElement(component,props)));
  for (const [lang,login,register] of [['zh-TW','登入','註冊'],['en','Sign in','Sign up']]) {
    savePreference('locale',lang);
    assert.ok(renderComponent(SiteHeader,{}).includes('<strong>Ravel</strong>'));
    const initial=renderComponent(AuthDialog,{});
    assert.ok(initial.includes('<h2 id="auth-title">'+login+'</h2>'));
    for(const [mode,title,other] of [['login',login,register],['register',register,login]]) {
      const html=renderComponent(AuthDialog,{mode});
      assert.ok(html.includes('<dialog class="account-dialog"'));
      assert.ok(html.includes('<h2 id="auth-title">'+title+'</h2>'));
      assert.ok(html.includes('</form><button type="button" class="auth-switch">'+other+'</button>'));
      const password=html.match(/<input type="password"[^>]*>/)[0];
      if(mode==='login') assert.doesNotMatch(password,/pattern=|minlength=/i);
      else {
        assert.match(password,/minlength="10"/i);
        const rule=new RegExp(password.match(/pattern="([^"]+)"/)[1]);
        assert.ok(rule.test('abc1234567') && rule.test('abc123456!'));
        assert.ok(!rule.test('1234567890') && !rule.test('abcdefghij'));
      }
    }
  }
});
