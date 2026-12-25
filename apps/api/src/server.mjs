import http from 'node:http';
import pg from 'pg';
import {buildSearchRequest,searchSql,searchWordsSql} from '../../../packages/search/src/search.mjs';
const {Pool}=pg;
const send=(res,status,body)=>{res.writeHead(status,{'content-type':'application/json; charset=utf-8','cache-control':'no-store'});res.end(JSON.stringify(body));};
function createSafePool(){
 try{if(!process.env.DATABASE_URL)throw new Error('DATABASE_URL unset');return new Pool({connectionString:process.env.DATABASE_URL});}
 catch{console.warn('[qke-api] DB not connected — mock active');return {query:async()=>({rows:[],rowCount:0}),connect:async()=>({query:async()=>({rows:[],rowCount:0}),release:()=>{}})};}
}
export function createApiServer({pool=createSafePool()}={}) {
 return http.createServer(async(req,res)=>{
  const url=new URL(req.url??'/','http://localhost');
  try {
   if(req.method==='GET'&&url.pathname==='/health')return send(res,200,{status:'ok'});
   if(req.method!=='GET')return send(res,405,{error:'method_not_allowed'});
   if(url.pathname==='/v1/search/words'){
    const request=buildSearchRequest(Object.fromEntries(url.searchParams));const result=await pool.query(searchWordsSql(request));
    return send(res,200,{query:request.query,mode:request.mode,normalized:request.normalize,pagination:{limit:request.limit,offset:request.offset},results:result.rows});
   }
   if(url.pathname==='/v1/search'){
    const request=buildSearchRequest(Object.fromEntries(url.searchParams));const result=await pool.query(searchSql(request));
    return send(res,200,{query:request.query,mode:request.mode,normalized:request.normalize,pagination:{limit:request.limit,offset:request.offset},results:result.rows});
   }
   const verseWords=url.pathname.match(/^\/v1\/verses\/(\d+)\/(\d+)\/words$/);
   if(verseWords){const surah=Number(verseWords[1]),ayah=Number(verseWords[2]);if(surah<1||surah>114||ayah<1)return send(res,400,{error:'invalid_verse_coordinates'});const result=await pool.query(`SELECT d.source_record_key,d.word_position,d.text_original,wo.id AS word_occurrence_id FROM qke_search_word_documents d LEFT JOIN quran_word_occurrences wo ON wo.import_batch_id=d.import_batch_id AND wo.source_record_key=d.source_record_key WHERE d.import_batch_id=(SELECT id FROM import_batches WHERE status='imported' ORDER BY completed_at DESC LIMIT 1) AND d.surah_number=$1 AND d.ayah_number=$2 ORDER BY d.word_position`,[surah,ayah]);return send(res,200,{surah,ayah,words:result.rows});}
   const word=url.pathname.match(/^\/v1\/words\/([0-9a-f-]{36})\/analyses$/i);
   if(word){const result=await pool.query(`SELECT wa.id AS analysis_id,wa.part_of_speech,wa.features,wa.review_status,wa.source_claim_id,r.id AS root_id,r.root_text,l.id AS lemma_id,l.lemma_text FROM word_analyses wa LEFT JOIN roots r ON r.id=wa.root_id LEFT JOIN lemmas l ON l.id=wa.lemma_id WHERE wa.word_occurrence_id=$1 ORDER BY CASE wa.review_status WHEN 'reviewed' THEN 0 WHEN 'suggested' THEN 1 ELSE 2 END,wa.id`,[word[1]]);return send(res,200,{wordOccurrenceId:word[1],analyses:result.rows});}
   const root=url.pathname.match(/^\/v1\/roots\/([0-9a-f-]{36})\/occurrences$/i);
   if(root){const result=await pool.query(`SELECT root_id,root_text,word_occurrence_id,word_text,word_position,surah_number,ayah_number,part_of_speech,features FROM qke_reviewed_root_occurrences WHERE root_id=$1 ORDER BY surah_number,ayah_number,word_position`,[root[1]]);return send(res,200,{root:result.rows[0]?.root_text??null,total:result.rowCount,occurrences:result.rows});}
   if(url.pathname==='/v1/collections'){
    const result=await pool.query(`SELECT id,slug,title_ar,title_en,description,collection_kind,matching_strategy,pattern_original,review_status FROM qke_pattern_collections WHERE review_status IN ('approved','published') ORDER BY title_ar`);return send(res,200,{collections:result.rows});
   }
   const collection=url.pathname.match(/^\/v1\/collections\/([0-9a-f-]{36})\/verses$/i);
   if(collection){const result=await pool.query(`SELECT cv.surah_number,cv.ayah_number,cv.match_excerpt,d.text_original FROM qke_pattern_collection_verses cv JOIN qke_search_verse_documents d USING(import_batch_id,source_record_key) WHERE cv.collection_id=$1 ORDER BY cv.position`,[collection[1]]);return send(res,200,{verses:result.rows});}
   return send(res,404,{error:'not_found'});
  }catch(error){const status=error instanceof TypeError?400:500;return send(res,status,{error:status===400?'invalid_request':'internal_error',message:status===400?error.message:'Request could not be completed.'});}
 });
}
if(process.argv[1]&&import.meta.url===new URL(process.argv[1],'file:').href){const server=createApiServer();const port=Number(process.env.PORT??3000);server.listen(port,'0.0.0.0',()=>console.log(`QKE API listening on ${port}`));}
