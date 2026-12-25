import { BadRequestException,Controller,Get,Inject,Param,ParseUUIDPipe,Post,Body,Req,UseGuards,UnauthorizedException } from '@nestjs/common';
import { PostgresDatabase } from '@qke/database';
import { DATABASE } from '../database/database.token.js';
import { LicenseReviewGuard } from './license-review.guard.js';
import type { AuthenticatedReviewer } from './auth.service.js';
interface LicenseRequest {reviewer?:AuthenticatedReviewer}
@Controller('v1/admin/morphology/licenses')
@UseGuards(LicenseReviewGuard)
export class MorphologyLicenseController {
 constructor(@Inject(DATABASE) private readonly database:PostgresDatabase){}
 @Get() async datasets(){
  const result=await this.database.query(`SELECT ds.id,ds.source_id,src.title AS source_title,ds.dataset_key,ds.dataset_version,ds.license_status,ds.commercial_use_allowed,ds.redistribution_allowed,ds.license_reviewed_at,ds.license_reviewed_by,ds.license_reviewed_by_user_id,ds.license_review_note,ds.license_review_rationale,ds.terms_url,ds.terms_snapshot,ds.file_sha256,ds.metadata,ds.created_at FROM qke_morphology_source_datasets ds JOIN sources src ON src.id=ds.source_id ORDER BY CASE ds.license_status WHEN 'pending' THEN 0 WHEN 'restricted' THEN 1 ELSE 2 END,ds.created_at,ds.id`);
  return {datasets:result.rows};
 }
 @Get(':datasetId/events') async events(@Param('datasetId',new ParseUUIDPipe()) datasetId:string){
  const result=await this.database.query('SELECT id,dataset_id,previous_status,new_status,commercial_use_allowed,redistribution_allowed,terms_url,terms_snapshot,reviewer_user_id,reviewer_label,rationale,created_at FROM qke_morphology_license_events WHERE dataset_id=$1 ORDER BY created_at DESC,id DESC',[datasetId]);return {datasetId,events:result.rows};
 }
 @Post(':datasetId/decision') async decide(@Param('datasetId',new ParseUUIDPipe()) datasetId:string,@Body() body:{decision?:unknown;commercialUseAllowed?:unknown;redistributionAllowed?:unknown;termsUrl?:unknown;termsSnapshot?:unknown;rationale?:unknown},@Req() request:LicenseRequest){
  const reviewer=request.reviewer;if(!reviewer)throw new UnauthorizedException();
  if(!['approved','restricted','rejected'].includes(String(body?.decision)))throw new BadRequestException('decision must be approved, restricted, or rejected.');
  if(typeof body.commercialUseAllowed!=='boolean'||typeof body.redistributionAllowed!=='boolean')throw new BadRequestException('Both usage rights must be explicit boolean values.');
  if(typeof body.termsUrl!=='string'||body.termsUrl.length>2048)throw new BadRequestException('A valid terms URL is required.');
  let termsUrl:URL;try{termsUrl=new URL(body.termsUrl.trim());}catch{throw new BadRequestException('A valid terms URL is required.');}
  if(termsUrl.protocol!=='https:'||!termsUrl.hostname)throw new BadRequestException('A valid HTTPS terms URL is required.');
  if(typeof body.termsSnapshot!=='string'||body.termsSnapshot.trim().length<20||body.termsSnapshot.length>20000)throw new BadRequestException('A terms snapshot of 20..20000 characters is required.');
  if(typeof body.rationale!=='string'||body.rationale.trim().length<10||body.rationale.trim().length>4000)throw new BadRequestException('rationale must contain 10..4000 characters.');
  if(body.decision==='approved'&&(body.commercialUseAllowed!==true||body.redistributionAllowed!==true))throw new BadRequestException('Approval requires explicit commercial-use and redistribution rights.');
  const client=await this.database.pool.connect();
  try{
   await client.query('BEGIN');const current=await client.query('SELECT id FROM qke_morphology_source_datasets WHERE id=$1 FOR UPDATE',[datasetId]);
   if(!current.rowCount){await client.query('ROLLBACK');throw new BadRequestException('Dataset was not found.');}
   await client.query("SELECT set_config('qke.license_reviewer_user_id',$1,true),set_config('qke.license_reviewer_label',$2,true)",[reviewer.id,reviewer.displayName]);
   const updated=await client.query(`UPDATE qke_morphology_source_datasets SET license_status=$2,commercial_use_allowed=$3,redistribution_allowed=$4,terms_url=$5,terms_snapshot=$6,license_reviewed_at=now(),license_reviewed_by=$7,license_reviewed_by_user_id=$8,license_review_rationale=$9,license_review_note=$9 WHERE id=$1 RETURNING id,license_status,commercial_use_allowed,redistribution_allowed,terms_url,terms_snapshot,license_reviewed_at,license_reviewed_by,license_reviewed_by_user_id,license_review_rationale`,[datasetId,body.decision,body.commercialUseAllowed,body.redistributionAllowed,body.termsUrl.trim(),body.termsSnapshot.trim(),reviewer.displayName,reviewer.id,body.rationale.trim()]);
   await client.query('COMMIT');return {dataset:updated.rows[0],reviewer:{id:reviewer.id,displayName:reviewer.displayName}};
  }catch(error){try{await client.query('ROLLBACK');}catch{/* closed */}if(error instanceof BadRequestException)throw error;const message=error instanceof Error?error.message:'';if(message.includes('license decision requires')||message.includes('approved_rights_check'))throw new BadRequestException('The license decision did not satisfy the evidence and rights requirements.');throw error;}finally{client.release();}
 }
}
