import {normalizeArabic} from '../../normalization/src/arabic.mjs';
export const SEARCH_MODES=Object.freeze(['exact','phrase','contains','word']);
export function buildSearchRequest(params) {
 const query=String(params.q??'').trim(); if(!query)throw new TypeError('Query parameter q is required.');
 const mode=params.mode??'contains'; if(!SEARCH_MODES.includes(mode))throw new TypeError(`Unsupported search mode: ${mode}`);
 const limit=Math.min(100,Math.max(1,Number.parseInt(params.limit??'25',10)||25));
 const offset=Math.max(0,Number.parseInt(params.offset??'0',10)||0);
 const normalize=params.normalize==='true';
 const surah=params.surah===undefined?null:Number.parseInt(params.surah,10);
 const fromAyah=params.fromAyah===undefined?null:Number.parseInt(params.fromAyah,10);
 const toAyah=params.toAyah===undefined?null:Number.parseInt(params.toAyah,10);
 if(surah!==null&&(!Number.isInteger(surah)||surah<1||surah>114))throw new TypeError('surah must be between 1 and 114.');
 if(fromAyah!==null&&(!Number.isInteger(fromAyah)||fromAyah<1))throw new TypeError('fromAyah must be a positive integer.');
 if(toAyah!==null&&(!Number.isInteger(toAyah)||toAyah<1))throw new TypeError('toAyah must be a positive integer.');
 if(fromAyah!==null&&toAyah!==null&&toAyah<fromAyah)throw new TypeError('toAyah must not be less than fromAyah.');
 const searchQuery=normalize?normalizeArabic(query,{removeDiacritics:true,normalizeAlef:true,normalizeYa:false,joinVocativeYa:true}):query;
 return {query,mode,limit,offset,normalize,searchQuery,surah,fromAyah,toAyah};
}
export function searchSql(request) {
 const column=request.normalize?'normalized_text':'text_original'; let predicate; let value=request.searchQuery;
 if(request.mode==='exact')predicate=`${column} = $1`;
 else if(request.mode==='phrase')predicate=`${column} LIKE $1 ESCAPE '\\'`;
 else if(request.mode==='word')predicate=`${column} ~* $1`;
 else predicate=`${column} ILIKE $1 ESCAPE '\\'`;
 if(request.mode==='phrase'||request.mode==='contains')value=`%${value.replace(/[\\%_]/gu,'\\$&')}%`;
 return {text:`SELECT source_record_key,surah_number,ayah_number,text_original,similarity(${column},$4) AS relevance
 FROM qke_search_verse_documents WHERE ${predicate} AND ($5::smallint IS NULL OR surah_number=$5) AND ($6::smallint IS NULL OR ayah_number >= $6) AND ($7::smallint IS NULL OR ayah_number <= $7) ORDER BY relevance DESC,surah_number,ayah_number LIMIT $2 OFFSET $3`,values:[value,request.limit,request.offset,request.searchQuery,request.surah,request.fromAyah,request.toAyah]};
}

export function searchWordsSql(request) {
 const column=request.normalize?'normalized_text':'text_original';
 const predicate=request.mode==='exact'?`d.${column} = $1`:`d.${column} ILIKE $1 ESCAPE '\\'`;
 const value=request.mode==='exact'?request.searchQuery:`%${request.searchQuery.replace(/[\\%_]/gu,'\\$&')}%`;
 return {text:`SELECT d.source_record_key,d.surah_number,d.ayah_number,d.word_position,d.text_original,
 wo.id AS word_occurrence_id,similarity(d.${column},$4) AS relevance
 FROM qke_search_word_documents d LEFT JOIN quran_word_occurrences wo
 ON wo.import_batch_id=d.import_batch_id AND wo.source_record_key=d.source_record_key
 WHERE ${predicate} AND ($5::smallint IS NULL OR d.surah_number=$5) AND ($6::smallint IS NULL OR d.ayah_number >= $6) AND ($7::smallint IS NULL OR d.ayah_number <= $7)
 ORDER BY relevance DESC,d.surah_number,d.ayah_number,d.word_position LIMIT $2 OFFSET $3`,
 values:[value,request.limit,request.offset,request.searchQuery,request.surah,request.fromAyah,request.toAyah]};
}
