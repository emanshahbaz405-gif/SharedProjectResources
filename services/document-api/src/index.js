import { extractText } from "unpdf";
const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{"content-type":"application/json; charset=utf-8","cache-control":"no-store"}});
const enc=new TextEncoder();
const hex=b=>[...new Uint8Array(b)].map(x=>x.toString(16).padStart(2,"0")).join("");
const hash=async v=>hex(await crypto.subtle.digest("SHA-256",typeof v==="string"?enc.encode(v):v));
const uuid=()=>crypto.randomUUID();
const chunksOf=s=>{const t=s.replace(/\u0000/g,"").replace(/[ \t]+/g," ").trim(),a=[];let p=0;while(p<t.length){let e=Math.min(t.length,p+1800);if(e<t.length){const b=t.lastIndexOf(" ",e);if(b>p+1100)e=b;}const v=t.slice(p,e).trim();if(v)a.push(v);if(e>=t.length)break;p=Math.max(p+1,e-180);}return a;};
const isAdmin=(r,e)=>!!e.ADMIN_SECRET&&r.headers.get("authorization")==="Bearer "+e.ADMIN_SECRET;
async function getProject(r,e){const token=(r.headers.get("authorization")||"").replace(/^Bearer\s+/i,"");if(!token||token.length>512)return null;return e.DB.prepare("SELECT p.project_id,p.name FROM project_credentials c JOIN projects p ON p.project_id=c.project_id WHERE c.secret_hash=? AND c.revoked_at IS NULL AND p.status='active' LIMIT 1").bind(await hash(token)).first();}
async function ingestArchiveEntry(body,env){
 const filename=String(body.filename||"archive-entry.txt").replaceAll("\\","/").split("/").pop().slice(0,240);
 const channel=String(body.source_channel||"SiteResourcesilianalif").slice(0,128);
 const messageId=String(body.source_message_id||"").slice(0,64)||null;
 const uniqueId=String(body.source_file_unique_id||"").slice(0,240)||null;
 const mime=String(body.mime_type||"text/plain").slice(0,128);
 const byteSize=Math.max(0,Number(body.byte_size)||0);
 const incoming=Array.isArray(body.pages)?body.pages:[];
 if(!messageId||!uniqueId||!incoming.length||incoming.length>100)throw Error("archive_entry_metadata_or_pages_invalid");
 const totalText=incoming.reduce((n,p)=>n+String(p.text||"").length,0);
 if(totalText>5*1024*1024)throw Error("archive_entry_text_too_large");
 const prior=await env.DB.prepare("SELECT d.document_id,d.status,(SELECT COUNT(*) FROM document_chunks c WHERE c.document_id=d.document_id) AS chunk_count FROM documents d WHERE d.source='telegram_archive' AND d.source_file_unique_id=? LIMIT 1").bind(uniqueId).first();
 const docId=prior?.document_id||uuid(),pages=incoming.map((p,i)=>({n:Math.max(1,Number(p.page_number)||i+1),text:String(p.text||"").slice(0,200000),method:String(p.method||"archive_text").slice(0,40)})),parts=[];
 for(const page of pages)for(const content of chunksOf(page.text))parts.push({page:page.n,content});
 if(parts.length>700)throw Error("archive_entry_chunk_limit_exceeded");
 const hasText=pages.some(p=>p.text.trim().length>0),status=hasText?"indexed":"ocr_pending",stmts=[];
 if(prior&&Number(prior.chunk_count)>0)return {document_id:prior.document_id,status:prior.status,duplicate:true,chunks:Number(prior.chunk_count)};
 if(prior){
  stmts.push(env.DB.prepare("DELETE FROM document_chunks WHERE document_id=?").bind(docId));
  stmts.push(env.DB.prepare("DELETE FROM document_pages WHERE document_id=?").bind(docId));
  stmts.push(env.DB.prepare("UPDATE documents SET original_filename=?,mime_type=?,byte_size=?,sha256=?,status=?,page_count=? WHERE document_id=?").bind(filename,mime,byteSize,String(body.sha256||"").slice(0,64)||null,status,pages.length,docId));
 }else{
  stmts.push(env.DB.prepare("INSERT INTO documents (document_id,source,source_channel,source_message_id,source_file_unique_id,original_filename,mime_type,byte_size,sha256,status,page_count) VALUES (?,?,?,?,?,?,?,?,?,?,?)").bind(docId,"telegram_archive",channel,messageId,uniqueId,filename,mime,byteSize,String(body.sha256||"").slice(0,64)||null,status,pages.length));
 }
 for(const p of pages)stmts.push(env.DB.prepare("INSERT INTO document_pages (document_id,page_number,text_content,extraction_method) VALUES (?,?,?,?)").bind(docId,p.n,p.text,p.method));
 for(let i=0;i<parts.length;i++)stmts.push(env.DB.prepare("INSERT INTO document_chunks (chunk_id,document_id,page_start,page_end,chunk_index,content,content_hash) VALUES (?,?,?,?,?,?,?)").bind(uuid(),docId,parts[i].page,parts[i].page,i,parts[i].content,await hash(parts[i].content)));
 for(const pid of ["ilianalift","tesltec"])stmts.push(env.DB.prepare("INSERT OR IGNORE INTO project_document_grants (project_id,document_id,granted_by) VALUES (?,?, 'channel-policy')").bind(pid,docId));
 stmts.push(env.DB.prepare("INSERT INTO ingestion_events (event_id,document_id,event_type,details_json) VALUES (?,?,?,?)").bind(uuid(),docId,prior?"telegram_archive_file_reindexed":"telegram_archive_file_indexed",JSON.stringify({filename,bytes:byteSize,pages:pages.length,chunks:parts.length,sha256:body.sha256||null,recovered_empty_index:!!prior})));
 await env.DB.batch(stmts);
 return {document_id:docId,filename,bytes:byteSize,pages:pages.length,chunks:parts.length,status,reindexed:!!prior,projects_granted:["ilianalift","tesltec"],original_retained_in:"Telegram channel"};
}

async function ingest(request,env){
 const filename=decodeURIComponent(request.headers.get("x-file-name")||"telegram-document.pdf").slice(0,240);
 const channel=request.headers.get("x-telegram-channel")||null;
 const messageId=request.headers.get("x-telegram-message-id")||null;
 const uniqueId=request.headers.get("x-telegram-file-unique-id")||null;
 const prior=await env.DB.prepare("SELECT document_id,status FROM documents WHERE source='telegram' AND ((? IS NOT NULL AND source_channel=? AND source_message_id=?) OR (? IS NOT NULL AND source_file_unique_id=?)) LIMIT 1").bind(messageId,channel,messageId,uniqueId,uniqueId).first();
 if(prior)return {document_id:prior.document_id,status:prior.status,duplicate:true};
 const bytes=new Uint8Array(await request.arrayBuffer()),limit=Number(env.MAX_PDF_BYTES||20971520);
 const byteSize=bytes.byteLength;
 if(!byteSize||byteSize>limit)throw Error("file_size_out_of_range");
 if(String.fromCharCode(...bytes.slice(0,5))!=="%PDF-")throw Error("invalid_pdf_signature");
 const contentHash=await hash(bytes);
 // unpdf may transfer/detach the supplied ArrayBuffer; parse a copy and retain original metadata.
 const result=await extractText(bytes.slice(),{mergePages:false}),texts=Array.isArray(result.text)?result.text:[String(result.text||"")];
 const docId=uuid(),pages=texts.map((t,i)=>({n:i+1,text:String(t||"").slice(0,200000)})),parts=[];
 for(const page of pages)for(const content of chunksOf(page.text))parts.push({page:page.n,content});
 const hasText=pages.some(p=>p.text.trim().length>0),status=hasText?"indexed":"ocr_pending",stmts=[];
 stmts.push(env.DB.prepare("INSERT INTO documents (document_id,source,source_channel,source_message_id,source_file_unique_id,original_filename,mime_type,byte_size,sha256,status,page_count) VALUES (?,?,?,?,?,?,?,?,?,?,?)").bind(docId,"telegram",channel,messageId,uniqueId,filename,"application/pdf",byteSize,contentHash,status,pages.length));
 for(const p of pages)stmts.push(env.DB.prepare("INSERT INTO document_pages (document_id,page_number,text_content,extraction_method) VALUES (?,?,?,?)").bind(docId,p.n,p.text,hasText?"text":"ocr_pending"));
 for(let i=0;i<parts.length;i++)stmts.push(env.DB.prepare("INSERT INTO document_chunks (chunk_id,document_id,page_start,page_end,chunk_index,content,content_hash) VALUES (?,?,?,?,?,?,?)").bind(uuid(),docId,parts[i].page,parts[i].page,i,parts[i].content,await hash(parts[i].content)));
 const grants=["ilianalift","tesltec"];
 for(const pid of grants)stmts.push(env.DB.prepare("INSERT OR IGNORE INTO project_document_grants (project_id,document_id,granted_by) VALUES (?,?, 'channel-policy')").bind(pid,docId));
 stmts.push(env.DB.prepare("INSERT INTO ingestion_events (event_id,document_id,event_type,details_json) VALUES (?,?,?,?)").bind(uuid(),docId,"telegram_pdf_indexed",JSON.stringify({pages:pages.length,chunks:parts.length,bytes:byteSize})));
 await env.DB.batch(stmts);
 return {document_id:docId,filename,bytes:byteSize,pages:pages.length,chunks:parts.length,status,projects_granted:grants,original_retained_in:"Telegram channel"};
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
 if(request.method==="POST"&&u.pathname==="/internal/telegram/archive-index"){
  if(!isAdmin(request,env))return json({ok:false,error:"unauthorized"},401);
  try{
   const body=await request.json();
   return json({ok:true,document:await ingestArchiveEntry(body,env)},201);
  }catch(e){return json({ok:false,error:e.message||"archive_index_failed"},422);}
 }
 if(request.method==="POST"&&u.pathname==="/internal/telegram/ingest"){
  if(!isAdmin(request,env))return json({ok:false,error:"unauthorized"},401);
  if((request.headers.get("content-type")||"").split(";")[0]!=="application/pdf")return json({ok:false,error:"application_pdf_required"},415);
  try{return json({ok:true,document:await ingest(request,env)},201);}catch(e){return json({ok:false,error:e.message||"ingestion_failed"},422);}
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
