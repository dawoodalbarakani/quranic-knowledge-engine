import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { AlertCircle, ShieldCheck } from 'lucide-react';
import { LicenseWorkbench, type LicenseDataset } from '@/components/admin/license-workbench';
const API=process.env.QKE_API_INTERNAL_URL??'http://localhost:3000';
export default async function MorphologyLicenseAdminPage({params}:{params:Promise<{locale:string}>}){
 const {locale}=await params;const ar=locale==='ar';const token=(await cookies()).get('qke_reviewer_session')?.value;
 if(!token)redirect(`/${locale}/review/morphology/login`);
 const headers={Authorization:`Bearer ${token}`};
 let identity:Response,data:Response;
 try{[identity,data]=await Promise.all([fetch(`${API}/v1/auth/me`,{method:'POST',headers,cache:'no-store'}),fetch(`${API}/v1/admin/morphology/licenses`,{headers,cache:'no-store'})]);}
 catch{return <main className="container-shell py-16"><p role="alert">{ar?'تعذر الاتصال بخدمة التراخيص.':'Could not reach the license service.'}</p></main>;}
 if(identity.status===401||data.status===401)redirect(`/${locale}/review/morphology/login`);
 if(identity.status===403||data.status===403)return <main className="container-shell py-16"><div className="mx-auto max-w-xl rounded-2xl border border-border p-8 text-center"><ShieldCheck className="mx-auto size-8 text-muted-foreground"/><h1 className="mt-4 text-xl font-semibold">{ar?'صلاحية إدارية مطلوبة':'Administrator permission required'}</h1><p className="mt-2 text-sm leading-7 text-muted-foreground">{ar?'هذه المساحة متاحة فقط لحساب يحمل صلاحية مراجعة تراخيص المصادر.':'This workspace is restricted to accounts with the morphology license review permission.'}</p></div></main>;
 if(!identity.ok||!data.ok)return <main className="container-shell py-16"><div role="alert" className="flex items-center gap-3 text-sm text-destructive"><AlertCircle/>{ar?'تعذر تحميل سجلات التراخيص.':'Could not load license records.'}</div></main>;
 const result=await data.json() as {datasets:LicenseDataset[]};
 return <LicenseWorkbench locale={locale} initialDatasets={result.datasets??[]}/>;
}