#!/usr/bin/env node
import pg from 'pg';
import crypto from 'node:crypto';
import {tokenizeArabic,normalizeArabic} from '../packages/normalization/src/arabic.mjs';
const {Pool}=pg;
const slugify=s=>`pattern-${crypto.createHash('sha1').update(s).digest('hex').slice(0,16)}`;
export async function generatePatternCollections({databaseUrl=process.env.DATABASE_URL,batchId,minOccurrences=2}={}) {
 if(!databaseUrl)throw new Error('DATABASE_URL is required.');const pool=new Pool({connectionString:databaseUrl});const client=await pool.connect();
 try {
  await client.query('BEGIN');
  const batches=batchId?await client.query("SELECT id FROM import_batches WHERE id=$1 AND status='imported'",[batchId]):await client.query("SELECT id FROM import_batches WHERE status='imported' ORDER BY completed_at DESC NULLS LAST LIMIT 1");
  if(!batches.rowCount)throw new Error('No imported batch found.');const id=batches.rows[0].id;
  const docs=await client.query('SELECT source_record_key,surah_number,ayah_number,text_original FROM qke_search_verse_documents WHERE import_batch_id=$1 ORDER BY surah_number,ayah_number',[id]);
  const groups=new Map();
  const add=(kind,strategy,pattern,originalPattern,row)=>{const key=[kind,pattern].join('|');if(!groups.has(key))groups.set(key,{kind,strategy,pattern,originalPattern,rows:[]});groups.get(key).rows.push(row);};
  const bySurah=new Map();
  for(const row of docs.rows){const tokens=tokenizeArabic(row.text_original,{normalizeAlef:true});const original=tokenizeArabic(row.text_original,{removeDiacritics:false,normalizeAlef:false,removeTatweel:false});if(!tokens.length)continue;for(const n of [2,3,4,5]){if(tokens.length>=n&&original.length>=n){add('verse_opening','prefix',tokens.slice(0,n).join(' '),original.slice(0,n).join(' '),row);add('verse_ending','suffix',tokens.slice(-n).join(' '),original.slice(-n).join(' '),row);}}if(!bySurah.has(row.surah_number))bySurah.set(row.surah_number,[]);bySurah.get(row.surah_number).push(row);}
  for(const rows of bySurah.values()){const row=rows.at(-1);const tokens=tokenizeArabic(row.text_original,{normalizeAlef:true});const original=tokenizeArabic(row.text_original,{removeDiacritics:false,normalizeAlef:false,removeTatweel:false});for(const n of [2,3,4,5])if(tokens.length>=n&&original.length>=n)add('surah_ending','suffix',tokens.slice(-n).join(' '),original.slice(-n).join(' '),row);}
  let created=0,items=0;const activeSlugs=[];
  for(const group of groups.values()){
   if(group.rows.length<minOccurrences)continue;
   const slug=slugify(`${group.kind}|${group.pattern}`);const title=group.originalPattern;activeSlugs.push(slug);
   const inserted=await client.query(`INSERT INTO qke_pattern_collections(slug,title_ar,description,collection_kind,matching_strategy,pattern_original,pattern_normalized,token_count,generation_method,generation_version,review_status,metadata)
    VALUES($1,$2,$3,$4,$5,$2,$6,$7,'prefix_suffix_scan','qke-patterns-0.1.0','draft',$8::jsonb)
    ON CONFLICT(slug) DO UPDATE SET title_ar=EXCLUDED.title_ar,pattern_original=EXCLUDED.pattern_original,pattern_normalized=EXCLUDED.pattern_normalized,metadata=EXCLUDED.metadata,review_status=CASE WHEN qke_pattern_collections.review_status IN ('draft','retired') THEN 'draft' ELSE qke_pattern_collections.review_status END,updated_at=now() RETURNING id`,
    [slug,title,`Generated candidate group: ${group.kind}`,group.kind,group.strategy,normalizeArabic(group.pattern,{normalizeAlef:true}),group.pattern.split(' ').length,JSON.stringify({sourceBatch:id,occurrenceCount:group.rows.length,reviewRequired:true})]);
   const collectionId=inserted.rows[0].id;
   await client.query('DELETE FROM qke_pattern_collection_verses WHERE collection_id=$1',[collectionId]);
   const params=[];const tuples=group.rows.map((row,i)=>{const n=params.length;params.push(collectionId,id,row.source_record_key,row.surah_number,row.ayah_number,row.text_original,i+1,JSON.stringify({pattern:group.pattern,match:group.strategy}));return `($${n+1},$${n+2},$${n+3},$${n+4},$${n+5},$${n+6},$${n+7},$${n+8}::jsonb)`;});
   await client.query(`INSERT INTO qke_pattern_collection_verses(collection_id,import_batch_id,source_record_key,surah_number,ayah_number,match_excerpt,position,match_metadata) VALUES ${tuples.join(',')}`,params);items+=group.rows.length;
   created++;
  }
  const retired=await client.query(`UPDATE qke_pattern_collections SET review_status='retired',updated_at=now() WHERE generation_method='prefix_suffix_scan' AND metadata->>'sourceBatch'=$1 AND review_status='draft' AND NOT (slug=ANY($2::text[]))`,[id,activeSlugs]);
  await client.query('COMMIT');
  return {batchId:id,collections:created,collectionItems:items,candidates:groups.size,retiredStaleDrafts:retired.rowCount,reviewStatus:'draft'};
 }catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();await pool.end();}
}
if(process.argv[1]&&import.meta.url===new URL(process.argv[1],'file:').href){generatePatternCollections().then(r=>console.log(JSON.stringify(r,null,2))).catch(e=>{console.error(e.message);process.exit(1);});}
