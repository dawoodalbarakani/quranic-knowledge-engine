#!/usr/bin/env node
import pg from 'pg';
import {normalizeArabic} from '../packages/normalization/src/arabic.mjs';
const {Pool}=pg;
export async function indexSearchProjection({databaseUrl=process.env.DATABASE_URL,batchId}={}) {
 if(!databaseUrl)throw new Error('DATABASE_URL is required.'); const pool=new Pool({connectionString:databaseUrl}); const client=await pool.connect();
 try {
  await client.query('BEGIN');
  const batches=batchId?await client.query("SELECT id FROM import_batches WHERE id=$1 AND status='imported'",[batchId]):await client.query("SELECT id FROM import_batches WHERE status='imported' ORDER BY completed_at DESC NULLS LAST LIMIT 1");
  if(!batches.rowCount)throw new Error('No imported batch found to index.'); const id=batches.rows[0].id;
  const verses=await client.query('SELECT source_record_key,surah_number,ayah_number,source_text FROM qke_staging_verse_records WHERE import_batch_id=$1 ORDER BY surah_number,ayah_number',[id]);
  for(let offset=0;offset<verses.rows.length;offset+=500){const rows=verses.rows.slice(offset,offset+500),values=[];const tuples=rows.map(row=>{const n=values.length;values.push(id,row.source_record_key,row.surah_number,row.ayah_number,row.source_text,normalizeArabic(row.source_text,{normalizeAlef:true}),'qke-arabic-search-0.1.0');return `($${n+1},$${n+2},$${n+3},$${n+4},$${n+5},$${n+5},$${n+6},$${n+7})`;});await client.query(`INSERT INTO qke_search_verse_documents(import_batch_id,source_record_key,surah_number,ayah_number,text_original,text_search,normalized_text,normalization_version) VALUES ${tuples.join(',')} ON CONFLICT(import_batch_id,source_record_key) DO UPDATE SET text_original=EXCLUDED.text_original,text_search=EXCLUDED.text_search,normalized_text=EXCLUDED.normalized_text,normalization_version=EXCLUDED.normalization_version,indexed_at=now()`,values);}
  const words=await client.query('SELECT source_record_key,surah_number,ayah_number,word_position,source_text FROM qke_staging_word_records WHERE import_batch_id=$1 ORDER BY surah_number,ayah_number,word_position',[id]);
  for(let offset=0;offset<words.rows.length;offset+=500){const rows=words.rows.slice(offset,offset+500),values=[];const tuples=rows.map(row=>{const n=values.length;values.push(id,row.source_record_key,row.surah_number,row.ayah_number,row.word_position,row.source_text,normalizeArabic(row.source_text,{normalizeAlef:true}),'qke-arabic-search-0.1.0');return `($${n+1},$${n+2},$${n+3},$${n+4},$${n+5},$${n+6},$${n+7},$${n+8})`;});await client.query(`INSERT INTO qke_search_word_documents(import_batch_id,source_record_key,surah_number,ayah_number,word_position,text_original,normalized_text,normalization_version) VALUES ${tuples.join(',')} ON CONFLICT(import_batch_id,source_record_key) DO UPDATE SET text_original=EXCLUDED.text_original,normalized_text=EXCLUDED.normalized_text,normalization_version=EXCLUDED.normalization_version,indexed_at=now()`,values);}
  await client.query('COMMIT'); return {batchId:id,verseDocuments:verses.rowCount,wordDocuments:words.rowCount};
 } catch(error){await client.query('ROLLBACK');throw error;} finally{client.release();await pool.end();}
}
if(process.argv[1]&&import.meta.url===new URL(process.argv[1],'file:').href){const i=process.argv.indexOf('--batch');indexSearchProjection({batchId:i>=0?process.argv[i+1]:undefined}).then(r=>console.log(JSON.stringify(r,null,2))).catch(e=>{console.error(e.message);process.exit(1);});}
