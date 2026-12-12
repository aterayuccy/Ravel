import test from 'node:test';
import assert from 'node:assert/strict';
import {getLocale,getTheme,normalizeLocale,normalizeTheme,savePreference,translate,localizeMessage,registerMessagePair} from '../frontend/preferences.js';

test('Interface defaults to English and light without saved preferences',()=>{
  assert.equal(getLocale(),'en');assert.equal(getTheme(),'light');
  assert.equal(normalizeLocale('unknown'),'en');assert.equal(normalizeTheme('unknown'),'light');
});
test('Preference switches work even when browser storage is unavailable',()=>{
  assert.equal(savePreference('locale','zh-TW'),'zh-TW');
  assert.equal(translate('Search','搜尋'),'搜尋');
  assert.equal(savePreference('theme','dark'),'dark');
  savePreference('locale','en');savePreference('theme','light');
});
test('Interpolated content stays literal and messages can switch after being stored',()=>{
  const value='{count} <script>caption</script>';
  const english=translate('Saved {title}','已儲存 {title}',{title:value},'en');
  assert.equal(english,`Saved ${value}`);
  assert.equal(localizeMessage(english,'zh-TW'),`已儲存 ${value}`);
  assert.equal(localizeMessage(english,'en'),english);
});
test('API bilingual errors and pure helper errors follow the selected language',()=>{
  registerMessagePair('Current password is incorrect.','目前密碼不正確。');
  assert.equal(localizeMessage('目前密碼不正確。','en'),'Current password is incorrect.');
  assert.equal(localizeMessage('請輸入有效的 HTTPS YouTube 影片網址。','en'),'Enter a valid HTTPS YouTube video URL.');
  assert.equal(localizeMessage('User-provided subtitle','zh-TW'),'User-provided subtitle');
});
