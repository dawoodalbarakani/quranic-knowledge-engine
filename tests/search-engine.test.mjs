import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeArabic,tokenizeArabic} from '../packages/normalization/src/arabic.mjs';
import {buildSearchRequest,searchSql,searchWordsSql} from '../packages/search/src/search.mjs';
test('Arabic normalization is configurable and search-only',()=>{
 assert.equal(normalizeArabic('الْحَمْدُ لِلَّٰهِ'),'الحمد لله');
 assert.equal(normalizeArabic('إِنَّ',{normalizeAlef:true}),'ان');
 assert.equal(normalizeArabic('إِنَّ',{removeDiacritics:false}),'إِنَّ');
 assert.equal(normalizeArabic('يا أيها الذين آمنوا',{normalizeAlef:true}),'يايها الذين امنوا');
 assert.equal(normalizeArabic('يَـٰٓأَيُّهَا ٱلَّذِينَ ءَامَنُوا۟',{normalizeAlef:true}),'يايها الذين امنوا');
 assert.equal(normalizeArabic('يَـٰٓأَيُّهَا ٱلَّذِينَ',{normalizeAlef:true}),'يايها الذين');
});
test('Arabic tokenizer preserves token spelling',()=>assert.deepEqual(tokenizeArabic('يا أيها الذين آمنوا، اتقوا الله'),['يا','أيها','الذين','آمنوا','اتقوا','الله']));
test('search request validates mode and bounds pagination',()=>{
 assert.deepEqual(buildSearchRequest({q:'الحمد',mode:'exact',limit:'500'}),{query:'الحمد',mode:'exact',limit:100,offset:0,normalize:false,searchQuery:'الحمد',surah:null,fromAyah:null,toAyah:null});
 assert.throws(()=>buildSearchRequest({q:' '}),/required/);assert.throws(()=>buildSearchRequest({q:'x',mode:'bad'}),/Unsupported/);
});
test('search SQL is parameterized and selects correct projection',()=>{
 const exact=searchSql(buildSearchRequest({q:'الحمد',mode:'exact'}));assert.match(exact.text,/text_original = \$1/);assert.deepEqual(exact.values,['الحمد',25,0,'الحمد',null,null,null]);
 const phrase=searchSql(buildSearchRequest({q:'يا أيها',mode:'phrase',normalize:'true'}));assert.match(phrase.text,/normalized_text LIKE \$1/);assert.equal(phrase.values[0],'%يايها%');assert.equal(phrase.values[3],'يايها');assert.doesNotMatch(phrase.text,/يا أيها/);
});
test('contains mode escapes SQL wildcard characters',()=>{const q=searchSql(buildSearchRequest({q:'100%_'}));assert.equal(q.values[0],'%100\\%\\_%');});

test('word search targets token documents with exact token matching',()=>{const q=searchWordsSql(buildSearchRequest({q:'الْحَمْدُ',mode:'exact'}));assert.match(q.text,/qke_search_word_documents/);assert.match(q.text,/text_original = \$1/);assert.deepEqual(q.values,['الْحَمْدُ',25,0,'الْحَمْدُ',null,null,null]);});

test('normalized search enables Alef normalization by default',()=>{assert.equal(buildSearchRequest({q:'يا أيها الذين آمنوا',normalize:'true'}).searchQuery,'يايها الذين امنوا');});
test('validates Quran location filters',()=>{const request=buildSearchRequest({q:'الله',surah:'2',fromAyah:'10',toAyah:'20'});assert.equal(request.surah,2);assert.equal(request.fromAyah,10);assert.equal(request.toAyah,20);assert.throws(()=>buildSearchRequest({q:'x',surah:'115'}),/surah/);assert.throws(()=>buildSearchRequest({q:'x',fromAyah:'20',toAyah:'10'}),/toAyah/);});
