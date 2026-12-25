import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { verifySameOriginMutation } from '@/lib/qke-session-cookie';
const API=process.env.QKE_API_INTERNAL_URL??'http://127.0.0.1:3000';
type Context={params:Promise<{path?:string[]}>};
async function forward(request:Request,context:Context,method:'GET'|'POST'){
 if(method==='POST'&&!verifySameOriginMutation(request))return NextResponse.json({error:'Cross-origin request denied.'},{status:403});
 const token=(await cookies()).get('qke_reviewer_session')?.value;
 if(!token)return NextResponse.json({error:'Authentication required.'},{status:401});
 const {path=[]}=await context.params;
 const suffix=path.map(encodeURIComponent).join('/');
 const target=`${API}/v1/admin/morphology/licenses${suffix?'/'+suffix:''}`;
 try{
  const upstream=await fetch(target,{method,headers:{Authorization:`Bearer ${token}`,...(method==='POST'?{'Content-Type':'application/json'}:{})},...(method==='POST'?{body:await request.text()}:{}),cache:'no-store'});
  const payload=await upstream.json().catch(()=>({error:'Invalid upstream response.'}));
  return NextResponse.json(payload,{status:upstream.status});
 }catch{return NextResponse.json({error:'License review service is unavailable.'},{status:503});}
}
export async function GET(request:Request,context:Context){return forward(request,context,'GET');}
export async function POST(request:Request,context:Context){return forward(request,context,'POST');}
