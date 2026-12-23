import { extractText } from "unpdf";
const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{"content-type":"application/json; charset=utf-8","cache-control":"no-store"}});
const enc=new TextEncoder();
const hex=b=>[...new Uint8Array(b)].map(x=>x.toString(16).padStart(2,"0")).join("");
const hash=async v=>hex(await crypto.subtle.digest("SHA-256",typeof v==="string"?enc.encode(v):v));
const uuid=()=>crypto.randomUUID();
const chunksOf=s=>{const t=s.replace(/\u0000/g,"").replace(/[ \t]+/g," ").trim(),a=[];let p=0;while(p<t.length){let e=Math.min(t.length,p+1800);if(e<t.length){const b=t.lastIndexOf(" ",e);if(b>p+1100)e=b;}const v=t.slice(p,e).trim();if(v)a.push(v);if(e>=t.length)break;p=Math.max(p+1,e-180);}return a;};
const isAdmin=(r,e)=>!!e.ADMIN_SECRET&&r.headers.get("authorization")==="Bearer "+e.ADMIN_SECRET;
async function getProject(r,e){const token=(r.headers.get("authorization")||"").replace(/^Bearer\s+/i,"");if(!token||token.length>512)return null;return e.DB.prepare("SELECT p.project_id,p.name FROM project_credentials c JOIN projects p ON p.project_id=c.project_id WHERE c.secret_hash=? AND c.revoked_at IS NULL AND p.status='active' LIMIT 1").bind(await hash(token)).first();}
async function ingest(body,env){
 if(!env.TELEGRAM_BOT_TOKEN||!body.file_id)throw Error("telegram_credentials_or_file_id_missing");
 const mr=await fetch("https://api.telegram.org/bot"+env.TELEGRAM_BOT_TOKEN+"/getFile?file_id="+encodeURIComponent(body.file_id)),mj=await mr.json();
 if(!mj.ok||!mj.result?.file_path)throw Error("telegram_file_unavailable");
 const fr=await fetch("https://api.telegram.org/file/bot"+env.TELEGRAM_BOT_TOKEN+"/"+mj.result.file_path);if(!fr.ok)throw Error("telegram_download_failed");
 const bytes=new Uint8Array(await fr.arrayBuffer()),limit=Number(env.MAX_PDF_BYTES||20971520);
 if(!bytes.length||bytes.length>limit)throw Error("file_size_out_of_range");
 if(String.fromCharCode(...bytes.slice(0,5))!=="%PDF-")throw Error("invalid_pdf_signature");
 const result=await extractText(bytes,{mergePages:false}),texts=Array.isArray(result.text)?result.text:[String(result.text||"")];
 const docId=uuid(),name=String(body.file_name||"telegram-document.pdf").slice(0,240),pages=texts.map((t,i)=>({n:i+1,text:String(t||"").slice(0,200000)})),all=pages.map(p=>p.text).join("\n\n"),parts=chunksOf(all),stmts=[];
 stmts.push(env.DB.prepare("INSERT INTO documents (document_id,source,source_channel,source_message_id,source_file_unique_id,original_filename,mime_type,byte_size,sha256,status,page_count) VALUES (?,?,?,?,?,?,?,?,?,'indexed',?)").bind(docId,"telegram",body.channel||null,body.message_id==null?null:String(body.message_id),body.file_unique_id||null,name,"application/pdf",bytes.length,await hash(bytes),pages.length));
 for(const p of pages)stmts.push(env.DB.prepare("INSERT INTO document_pages (document_id,page_number,text_content,extraction_method) VALUES (?,?,?,'text')").bind(docId,p.n,p.text));
 for(let i=0;i<parts.length;i++)stmts.push(env.DB.prepare("INSERT INTO document_chunks (chunk_id,document_id,page_start,page_end,chunk_index,content,content_hash) VALUES (?,?,?,?,?,?,?)").bind(uuid(),docId,1,pages.length,i,parts[i],await hash(parts[i])));
 const grants=[...new Set((body.project_ids||[]).filter(x=>typeof x==="string"))];
 for(const pid of grants)stmts.push(env.DB.prepare("INSERT OR IGNORE INTO project_document_grants (project_id,document_id,granted_by) VALUES (?,?, 'admin-ingestion')").bind(pid,docId));
 stmts.push(env.DB.prepare("INSERT INTO ingestion_events (event_id,document_id,event_type,details_json) VALUES (?,?,?,?)").bind(uuid(),docId,"telegram_pdf_indexed",JSON.stringify({pages:pages.length,chunks:parts.length,bytes:bytes.length})));
 await env.DB.batch(stmts);
 return {document_id:docId,filename:name,bytes:bytes.length,pages:pages.length,chunks:parts.length,projects_granted:grants.length,original_retained_in:"Telegram channel"};
}
export default {async fetch(request,env){
 const u=new URL(request.url);
 if(request.method==="GET"&&u.pathname==="/health")return json({ok:true,service:"shared-project-resources-api",storage_mode:"telegram-source+d1-index"});
 if(request.method==="POST"&&u.pathname==="/internal/projects/provision"){
  if(!isAdmin(request,env))return json({ok:false,error:"unauthorized"},401);
  const b=await request.json().catch(()=>({}));if(!["ilianalift","tesltec"].includes(b.project_id)||!b.name)return json({ok:false,error:"valid_project_id_and_name_required"},400);
  const token="spr_"+hex(crypto.getRandomValues(new Uint8Array(32)));
  await env.DB.prepare("INSERT INTO projects (project_id,name) VALUES (?,?) ON CONFLICT(project_id) DO UPDATE SET name=excluded.name,status='active'").bind(b.project_id,b.name).run();
  await env.DB.prepare("INSERT INTO project_credentials (credential_id,project_id,secret_hash,label) VALUES (?,?,?,?)").bind(uuid(),b.project_id,await hash(token),"initial-service-key").run();
  return json({ok:true,project_id:b.project_id,project_token:token,warning:"Store securely; shown only once."},201);
 }
 if(request.method==="POST"&&u.pathname==="/internal/telegram/ingest"){
  if(!isAdmin(request,env))return json({ok:false,error:"unauthorized"},401);
  try{return json({ok:true,document:await ingest(await request.json(),env)},201);}catch(e){return json({ok:false,error:e.message||"ingestion_failed"},422);}
 }
 const project=await getProject(request,env);if(!project)return json({ok:false,error:"unauthorized"},401);
 if(request.method==="GET"&&u.pathname==="/v1/documents"){
  const r=await env.DB.prepare("SELECT d.document_id,d.original_filename,d.mime_type,d.byte_size,d.page_count,d.status,d.created_at FROM documents d JOIN project_document_grants g ON g.document_id=d.document_id WHERE g.project_id=? ORDER BY d.created_at DESC LIMIT 100").bind(project.project_id).all();
  return json({ok:true,project:project.name,documents:r.results||[]});
 }
 if(request.method==="GET"&&u.pathname==="/v1/search"){
  const q=(u.searchParams.get("q")||"").trim().slice(0,200);if(q.length<2)return json({ok:false,error:"query_too_short"},400);
  const r=await env.DB.prepare("SELECT c.document_id,d.original_filename,c.page_start,c.page_end,c.content FROM document_chunks c JOIN documents d ON d.document_id=c.document_id JOIN project_document_grants g ON g.document_id=d.document_id WHERE g.project_id=? AND c.content LIKE ? ESCAPE '\\' ORDER BY d.created_at DESC LIMIT 30").bind(project.project_id,"%"+q.replace(/[\\%_]/g,"\\$&")+"%").all();
  return json({ok:true,query:q,results:r.results||[]});
 }
 if(request.method==="GET"&&u.pathname.startsWith("/v1/documents/")){
  const docId=u.pathname.split("/").pop(),grant=await env.DB.prepare("SELECT 1 FROM project_document_grants WHERE project_id=? AND document_id=?").bind(project.project_id,docId).first();
  if(!grant)return json({ok:false,error:"not_found"},404);
  const [p,d]=await Promise.all([env.DB.prepare("SELECT page_number,text_content,extraction_method FROM document_pages WHERE document_id=? ORDER BY page_number").bind(docId).all(),env.DB.prepare("SELECT document_id,original_filename,page_count,status,source,source_channel,source_message_id FROM documents WHERE document_id=?").bind(docId).first()]);
  return json({ok:true,document:d,pages:p.results||[]});
 }
 return json({ok:false,error:"not_found"},404);
}};
