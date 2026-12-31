let githubJwksCache=null,githubJwksFetchedAt=0;
const b64urlBytes=value=>{const s=value.replace(/-/g,"+").replace(/_/g,"/");const p=s+"=".repeat((4-s.length%4)%4);const raw=atob(p);return Uint8Array.from(raw,x=>x.charCodeAt(0));};
async function verifyArchiveRunner(request){
 try{
  const token=(request.headers.get("authorization")||"").replace(/^Bearer\s+/i,""),parts=token.split(".");
  if(parts.length!==3)return null;
  const header=JSON.parse(new TextDecoder().decode(b64urlBytes(parts[0])));
  const claims=JSON.parse(new TextDecoder().decode(b64urlBytes(parts[1])));
  const now=Math.floor(Date.now()/1000),aud="shared-project-resources-archive";
  if(header.alg!=="RS256"||!header.kid||claims.iss!=="https://token.actions.githubusercontent.com")return null;
  if(!(claims.aud===aud||(Array.isArray(claims.aud)&&claims.aud.includes(aud))))return null;
  if(claims.repository!=="emanshahbaz405-gif/SharedProjectResources"||claims.ref!=="refs/heads/main")return null;
  if(claims.workflow_ref!=="emanshahbaz405-gif/SharedProjectResources/.github/workflows/telegram-archive-reader.yml@refs/heads/main")return null;
  if(!Number.isFinite(claims.exp)||claims.exp<now||Number(claims.nbf||0)>now+30)return null;
  if(!githubJwksCache||Date.now()-githubJwksFetchedAt>900000){const r=await fetch("https://token.actions.githubusercontent.com/.well-known/jwks");if(!r.ok)return null;githubJwksCache=await r.json();githubJwksFetchedAt=Date.now();}
  const jwk=githubJwksCache.keys?.find(k=>k.kid===header.kid&&k.kty==="RSA");if(!jwk)return null;
  const key=await crypto.subtle.importKey("jwk",jwk,{name:"RSASSA-PKCS1-v1_5",hash:"SHA-256"},false,["verify"]);
  return await crypto.subtle.verify("RSASSA-PKCS1-v1_5",key,b64urlBytes(parts[2]),new TextEncoder().encode(parts[0]+"."+parts[1]))?claims:null;
 }catch{return null;}
}


function providerSafeEqual(a,b){
 const x=new TextEncoder().encode(String(a)),y=new TextEncoder().encode(String(b));let d=x.length^y.length;
 for(let i=0;i<Math.max(x.length,y.length);i++)d|=(x[i]||0)^(y[i]||0);
 return d===0;
}
function providerCanonical(v){return String(v||"").toLowerCase().replace(/[^a-z0-9]/g,"");}
async function providerApi(provider,token,method,payload={}){
 const normalizedToken=String(token||"").trim();
 if(!normalizedToken)throw new Error(provider+"_bot_token_missing");
 const pathToken=provider==="bale"?normalizedToken:encodeURIComponent(normalizedToken);
 const base=provider==="bale"?"https://tapi.bale.ai/bot"+pathToken+"/":"https://botapi.rubika.ir/v3/"+pathToken+"/";
 const r=await fetch(base+method,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(payload)});
 const j=await r.json().catch(()=>({}));
 if(!r.ok)throw new Error(provider+"_"+method+"_http_"+r.status);
 if(provider==="bale"?!j.ok:j.status!=="OK")throw new Error(provider+"_"+method+"_failed");
 return provider==="bale"?j.result:j.data;
}
function providerParts(provider,raw){
 const u=provider==="rubika"?(raw?.update||raw):raw;
 if(provider==="bale"){
  const m=u?.channel_post||u?.message;
  if(!m?.chat||m.message_id==null)return null;
  const rawFile=m.document||m.video||m.audio||m.voice||m.animation||(Array.isArray(m.photo)?m.photo.at(-1):m.photo)||null;
  const doc=rawFile;
  return {update:u,message:m,chatId:String(m.chat.id),title:m.chat.title||null,username:m.chat.username||null,messageId:String(m.message_id),file:doc?{id:doc.file_id||doc.fileId||null,name:doc.file_name||doc.name||(m.photo?"photo-"+m.message_id+".jpg":null),mime:doc.mime_type||doc.mimeType||(m.photo?"image/jpeg":null),size:doc.file_size||doc.size||null}:null};
 }
 const legacyMessage=raw?.inline_message||u?.inline_message||null;
 const m=legacyMessage||u?.new_message;
 const chatId=u?.chat_id??m?.chat_id;
 const isLegacy=!!legacyMessage;
 if(!m||!chatId||(!isLegacy&&u?.type!=="NewMessage"))return null;
 const rawFile=m.file||m.document||m.video||m.audio||m.photo||null;
 const file=Array.isArray(rawFile)?rawFile.at(-1):rawFile;
 return {update:u,message:m,chatId:String(chatId),title:null,username:null,messageId:String(m.message_id||""),file:file?{id:file.file_id||file.fileId||null,name:file.file_name||file.name||(m.photo?"photo-"+(m.message_id||"file")+".jpg":null),mime:file.mime_type||file.mimeType||(m.photo?"image/jpeg":null),size:file.size||file.file_size||file.file_size_bytes||null}:null};
}
async function providerGetChatTitle(provider,token,chatId){
 if(provider==="bale")return null;
 try{const data=await providerApi("rubika",token,"getChat",{chat_id:chatId});const c=data?.chat||data;return {title:c?.title||c?.name||null,username:c?.username||null};}catch{return null;}
}
async function providerProcessEvent(provider,parts,env){
 const p=parts,baseKey=["provider-done",provider,p.chatId,p.messageId,p.file?.id||"no-file"].join(":");
 if(await env.UPDATES.get(baseKey))return {status:"duplicate"};
 if(!p.file?.id)return {status:"no_file"};
 const size=Number(p.file.size||0);
 if(size>20*1024*1024)throw new Error("provider_file_exceeds_20_mib");
 return {status:"archive_pending",provider,chat_id:p.chatId,message_id:p.messageId,file_name:p.file.name||null,mime_type:p.file.mime||null,byte_size:size||null};
}
async function providerCapture(provider,raw,env){
 const p=providerParts(provider,raw);
 if(!p||!p.chatId||!p.messageId)return {status:"ignored_invalid_update"};
 if(!env.ARCHIVE_DB)throw new Error("archive_database_binding_missing");
 const fileId=String(p.file?.id||"no-file"),receivedAt=new Date().toISOString();
 const record={provider,received_at:receivedAt,chat_id:p.chatId,title:p.title,username:p.username,message_id:p.messageId,file:p.file,raw};
 let allowed=!!(await env.ARCHIVE_DB.prepare("SELECT chat_id FROM provider_archive_allowed_chats WHERE provider=? AND chat_id=?").bind(provider,p.chatId).first());
 let titleInfo=null;
 if(!allowed&&!p.title&&!p.username){
  const token=provider==="bale"?env.BALE_BOT_TOKEN:env.RUBIKA_BOT_TOKEN;
  titleInfo=await providerGetChatTitle(provider,token,p.chatId);
 }
 const title=p.title||titleInfo?.title,username=p.username||titleInfo?.username;
 const expected=providerCanonical("Site Resources IlianaLift.ir");
 const matches=[title,username].some(v=>providerCanonical(v)===expected);
 if(!allowed&&matches){
  await env.ARCHIVE_DB.prepare("INSERT OR IGNORE INTO provider_archive_allowed_chats(provider,chat_id,approved_at) VALUES (?,?,?)").bind(provider,p.chatId,receivedAt).run();
  allowed=true;
 }
 const size=Number(p.file?.size||0);
 const status=!p.file?.id?"no_file":size>20*1024*1024?"blocked_oversize":allowed?"archive_pending":"chat_approval_required";
 await env.ARCHIVE_DB.prepare("INSERT OR IGNORE INTO provider_archive_events(provider,chat_id,message_id,file_id,received_at,file_name,mime_type,byte_size,record_json,status) VALUES (?,?,?,?,?,?,?,?,?,?)")
  .bind(provider,p.chatId,p.messageId,fileId,receivedAt,p.file?.name||null,p.file?.mime||null,size||null,JSON.stringify(record),status).run();
 return {status,provider,chat_id:p.chatId,message_id:p.messageId,file_name:p.file?.name||null};
}
async function providerReprocess(provider,env,chatId=null){
 const prefix="provider-event:"+provider+":";
 const list=await env.UPDATES.list({prefix,limit:1000});
 let processed=0,failed=0;
 for(const key of list.keys){
  const value=await env.UPDATES.get(key.name);if(!value)continue;
  let record;try{record=JSON.parse(value)}catch{continue}
  if(chatId&&String(record.chat_id)!==String(chatId))continue;
  try{const result=await providerCapture(provider,record.raw,env);if(result.status==="success")processed++;}
  catch(e){failed++;console.error("provider_reprocess_failed",provider,String(e?.message||e).slice(0,200));}
 }
 return {scanned:list.keys.length,processed,failed};
}
async function ensureProviderWebhooks(env){
 const status={};
 for(const [provider,ingress] of [["bale",env.BALE_INGRESS],["rubika",env.RUBIKA_INGRESS]]){
  try{
   if(!ingress||typeof ingress.fetch!=="function")throw new Error(provider+"_service_binding_missing");
   if(!env.DOCUMENT_API_SECRET)throw new Error("document_api_secret_missing");
   const response=await ingress.fetch(new Request("https://provider-ingress.internal/register",{method:"POST",headers:{authorization:"Bearer "+env.DOCUMENT_API_SECRET}}));
   const result=await response.json().catch(()=>({}));
   if(!response.ok||!result.ok)throw new Error(String(result.error||response.status));
   status[provider]={ok:true,registration_marker_present:true};
  }catch(error){status[provider]={ok:false,error:String(error?.message||error).slice(0,200)}}
 }
 return status;
}
async function verifyProviderWebhooks(env){
 const checks={};
 for(const provider of ["bale","rubika"]){
  try{
   const raw=await env.UPDATES.get("provider:webhook:"+provider),saved=raw?JSON.parse(raw):null;
   checks[provider]={api_reachable:!!saved,webhook_url_matches:!!saved?.url,pending_update_count:0,last_error_present:false,registered_at:saved?.registered_at||null};
  }catch(error){checks[provider]={api_reachable:false,error:String(error?.message||error).slice(0,180)}}
 }
 return checks;
}

async function ensureTelegramWebhook(env){
 const webhookUrl="https://tesltec-telegram-bridge.ilia-ghasemipor.workers.dev/telegram/webhook";
 const requiredUpdates=["channel_post","edited_channel_post"];
 if(!env.TELEGRAM_BOT_TOKEN||!env.TELEGRAM_WEBHOOK_SECRET)throw new Error("telegram_webhook_secrets_missing");
 const api="https://api.telegram.org/bot"+env.TELEGRAM_BOT_TOKEN+"/";
 const readInfo=async()=>{const response=await fetch(api+"getWebhookInfo");const body=await response.json();if(!response.ok||!body.ok)throw new Error("telegram_get_webhook_info_failed:"+String(body.description||response.status));return body.result||{};};
 let info=await readInfo();
 const allowed=Array.isArray(info.allowed_updates)?info.allowed_updates:[];
 if(info.url!==webhookUrl||requiredUpdates.some(x=>!allowed.includes(x))){
  const response=await fetch(api+"setWebhook",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({url:webhookUrl,secret_token:env.TELEGRAM_WEBHOOK_SECRET,allowed_updates:requiredUpdates,drop_pending_updates:false})});
  const body=await response.json();if(!response.ok||!body.ok)throw new Error("telegram_set_webhook_failed:"+String(body.description||response.status));
  info=await readInfo();
 }
 if(info.url!==webhookUrl||requiredUpdates.some(x=>!(info.allowed_updates||[]).includes(x)))throw new Error("telegram_webhook_verification_failed");
 const status={ok:true,checked_at:new Date().toISOString(),webhook_url:webhookUrl,registered_or_verified:true,pending_update_count:info.pending_update_count||0,last_error_date:info.last_error_date||null,last_error_message:info.last_error_message||null};
 if(env.ARCHIVE_DB){
  try{await env.ARCHIVE_DB.prepare("INSERT INTO telegram_webhook_health (singleton,status_json,checked_at) VALUES (1,?,?) ON CONFLICT(singleton) DO UPDATE SET status_json=excluded.status_json,checked_at=excluded.checked_at").bind(JSON.stringify(status),status.checked_at).run();}
  catch(error){console.error("telegram_webhook_health_d1_failed",String(error?.message||error).slice(0,180));}
 }
 try{await env.UPDATES.put("system:webhook-health",JSON.stringify(status),{expirationTtl:2592000});}
 catch(error){console.error("telegram_webhook_health_kv_mirror_failed",String(error?.message||error).slice(0,180));}
 return status;
}


async function retryPendingTelegramPdfs(env){
 const summary={checked_at:new Date().toISOString(),scanned:0,retried:0,succeeded:0,failed:0,skipped:0,already_archived:0,blocked_oversize:0,oversize_message_ids:[]};
 if(!env.UPDATES||!env.TELEGRAM_BOT_TOKEN||!env.DOCUMENT_API_SECRET||!env.DOCUMENT_API||typeof env.DOCUMENT_API.fetch!=="function"){
  summary.error="telegram_pdf_retry_dependencies_missing";
  await env.UPDATES?.put("telegram-pdf-retry-last",JSON.stringify(summary),{expirationTtl:2592000});
  return summary;
 }
 const list=await env.UPDATES.list({prefix:"update:",limit:1000});
 for(const key of list.keys){
  let record;try{record=JSON.parse(await env.UPDATES.get(key.name));}catch{continue;}
  const msg=record?.message,doc=msg?.document;
  const isPdf=!!(doc?.file_id&&(doc.mime_type==="application/pdf"||String(doc.file_name||"").toLowerCase().endsWith(".pdf")));
  if(!isPdf||msg?.chat?.username!=="SiteResourcesilianalif"||msg?.message_id==null)continue;
  summary.scanned++;
  const mid=String(msg.message_id),statusKey="pdf-ingest:"+mid;
  let previous={};try{previous=JSON.parse(await env.UPDATES.get(statusKey)||"{}");}catch{}
  if(previous.status==="success"){summary.skipped++;continue;}
  const archivedRaw=await env.UPDATES.get("archive-done:"+mid);
  if(archivedRaw){
   let archived={};try{archived=JSON.parse(archivedRaw)}catch{}
   await env.UPDATES.put(statusKey,JSON.stringify({status:"success",filename:doc.file_name||null,ingestion_path:"telegram_archive",archive_acknowledged_at:archived.acknowledged_at||null,updated_at:new Date().toISOString()}),{expirationTtl:2592000});
   summary.skipped++;summary.already_archived++;continue;
  }
  const updatedAt=Date.parse(previous.updated_at||"");
  if(previous.status==="processing"&&Number.isFinite(updatedAt)&&Date.now()-updatedAt<10*60*1000){summary.skipped++;continue;}
  const attempts=Number(previous.attempts||0);
  if(previous.error==="pdf_exceeds_20_mib"||String(previous.error||"").startsWith("pdf_size_out_of_range")){summary.skipped++;summary.blocked_oversize++;summary.oversize_message_ids.push(mid);continue;}
  if(attempts>=6){summary.skipped++;continue;}
  const nextAttempt=attempts+1;
  await env.UPDATES.put(statusKey,JSON.stringify({status:"processing",filename:doc.file_name||null,retry:true,attempts:nextAttempt,updated_at:new Date().toISOString()}),{expirationTtl:2592000});
  summary.retried++;
  try{
   const max=20*1024*1024;
   if(Number(doc.file_size||0)>max)throw new Error("pdf_exceeds_20_mib");
   const metaResponse=await fetch("https://api.telegram.org/bot"+env.TELEGRAM_BOT_TOKEN+"/getFile?file_id="+encodeURIComponent(doc.file_id));
   const meta=await metaResponse.json().catch(()=>({}));
   if(!metaResponse.ok||!meta.ok||!meta.result?.file_path)throw new Error("telegram_getfile_failed:"+String(meta.description||metaResponse.status));
   const fileResponse=await fetch("https://api.telegram.org/file/bot"+env.TELEGRAM_BOT_TOKEN+"/"+meta.result.file_path);
   if(!fileResponse.ok)throw new Error("telegram_download_failed:"+fileResponse.status);
   const bytes=new Uint8Array(await fileResponse.arrayBuffer());
   if(!bytes.length||bytes.length>max)throw new Error("pdf_size_out_of_range:"+bytes.length);
   if(bytes[0]!==37||bytes[1]!==80||bytes[2]!==68||bytes[3]!==70||bytes[4]!==45)throw new Error("downloaded_file_not_pdf");
   const response=await env.DOCUMENT_API.fetch(new Request("https://document-api.internal/internal/telegram/ingest",{method:"POST",headers:{
    authorization:"Bearer "+env.DOCUMENT_API_SECRET,"content-type":"application/pdf",
    "x-file-name":encodeURIComponent(doc.file_name||"telegram-document.pdf"),
    "x-telegram-channel":msg.chat?.username||String(msg.chat?.id||""),
    "x-telegram-message-id":mid,"x-telegram-file-unique-id":doc.file_unique_id||""
   },body:bytes}));
   const raw=await response.text();let result;try{result=JSON.parse(raw)}catch{result={error:raw.slice(0,300)}}
   if(!response.ok||!result.ok)throw new Error("document_api_ingest_failed:"+response.status+":"+String(result.error||"unknown").slice(0,200));
   await env.UPDATES.put(statusKey,JSON.stringify({status:"success",filename:doc.file_name||null,retry:true,attempts:nextAttempt,result,updated_at:new Date().toISOString()}),{expirationTtl:2592000});
   summary.succeeded++;
  }catch(error){
   const message=String(error?.message||error).slice(0,500);
   await env.UPDATES.put(statusKey,JSON.stringify({status:"failed",filename:doc.file_name||null,retry:true,attempts:nextAttempt,error:message,updated_at:new Date().toISOString()}),{expirationTtl:2592000});
   summary.failed++;
  }
 }
 await env.UPDATES.put("telegram-pdf-retry-last",JSON.stringify(summary),{expirationTtl:2592000});
 return summary;
}

export default {
 async scheduled(controller, env) {
  // Keep provider registration independent from the Telegram PDF retry queue.
  for (const [provider, ingress] of [
   ["bale", env.BALE_INGRESS],
   ["rubika", env.RUBIKA_INGRESS]
  ]) {
   try {
    if (!ingress || typeof ingress.fetch !== "function") throw new Error(provider+"_service_binding_missing");
    if (!env.DOCUMENT_API_SECRET) throw new Error("document_api_secret_missing");
    const response = await ingress.fetch(new Request("https://provider-ingress.internal/register", {method:"POST", headers:{authorization:"Bearer "+env.DOCUMENT_API_SECRET}}));
    const result = await response.json().catch(()=>({}));
    if (!response.ok || !result.ok) throw new Error(String(result.error || response.status));
    console.log(provider+"_webhook_reconcile_succeeded",result.registered===true);
   } catch (e) {
    console.error(provider+"_webhook_reconcile_failed", String(e?.message || e).slice(0,200));
   }
  }
  try { await ensureTelegramWebhook(env); } catch (e) { console.error("telegram_webhook_reconcile_failed", String(e?.message || e).slice(0,240)); }
  try { await retryPendingTelegramPdfs(env); } catch (e) { console.error("telegram_pdf_retry_failed", String(e?.message || e).slice(0,240)); }
 },
 async fetch(request, env, ctx) {
  const url = new URL(request.url);
  const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{"content-type":"application/json; charset=utf-8","cache-control":"no-store"}});
  const authorized=request.headers.get("authorization")==="Bearer "+(env.ADMIN_SECRET||"")&&!!env.ADMIN_SECRET;
  const sign=async value=>{const key=await crypto.subtle.importKey("raw",new TextEncoder().encode(env.ADMIN_SECRET),{name:"HMAC",hash:"SHA-256"},false,["sign"]);return [...new Uint8Array(await crypto.subtle.sign("HMAC",key,new TextEncoder().encode(value)))].map(x=>x.toString(16).padStart(2,"0")).join("")};
  const pdfStatus=async(messageId,value)=>{
   try{await env.UPDATES.put("pdf-ingest:"+String(messageId),JSON.stringify({...value,updated_at:new Date().toISOString()}),{expirationTtl:2592000});return true;}
   catch(error){console.error("pdf_status_kv_unavailable",String(error?.message||error).slice(0,180));return false;}
  };
  const forwardPdf=async (doc,msg)=>{
   if(!env.DOCUMENT_API_SECRET||!env.TELEGRAM_BOT_TOKEN)throw new Error("bridge_secret_missing");
   if(!doc?.file_id||(doc.mime_type!=="application/pdf"&&!String(doc.file_name||"").toLowerCase().endsWith(".pdf")))throw new Error("not_a_pdf");
   const max=20*1024*1024;if(doc.file_size&&doc.file_size>max)throw new Error("pdf_exceeds_20_mib");
   const meta=await fetch("https://api.telegram.org/bot"+env.TELEGRAM_BOT_TOKEN+"/getFile?file_id="+encodeURIComponent(doc.file_id));
   const mj=await meta.json();if(!meta.ok||!mj.ok||!mj.result?.file_path)throw new Error("telegram_getfile_failed:"+String(mj.description||meta.status));
   const file=await fetch("https://api.telegram.org/file/bot"+env.TELEGRAM_BOT_TOKEN+"/"+mj.result.file_path);
   if(!file.ok)throw new Error("telegram_download_failed:"+file.status);
   const bytes=await file.arrayBuffer();if(!bytes.byteLength||bytes.byteLength>max)throw new Error("pdf_size_out_of_range:"+bytes.byteLength);
   const apiService=env.DOCUMENT_API;
   if(!apiService||typeof apiService.fetch!=="function")throw new Error("document_api_service_binding_missing");
   const response=await apiService.fetch(new Request("https://document-api.internal/internal/telegram/ingest",{method:"POST",headers:{
    "authorization":"Bearer "+env.DOCUMENT_API_SECRET,"content-type":"application/pdf",
    "x-file-name":encodeURIComponent(doc.file_name||"telegram-document.pdf"),
    "x-telegram-channel":msg.chat?.username||String(msg.chat?.id||""),
    "x-telegram-message-id":String(msg.message_id??""),
    "x-telegram-file-unique-id":doc.file_unique_id||""
   },body:bytes}));
   const responseText=await response.text();
   let result;try{result=JSON.parse(responseText)}catch{result={raw:responseText.slice(0,500)}}
   if(!response.ok||!result.ok)throw new Error("document_api_ingest_failed:"+response.status+":"+String(result.error||result.raw||"unknown").slice(0,300));
   return result;
  };
  if(url.pathname==="/setup"&&request.method==="GET"){
   const html='<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><title>Tesltec Telegram Bridge</title><main style="font:16px system-ui;max-width:560px;margin:32px auto;padding:20px"><h2>Tesltec Telegram Bridge</h2><p>مقدار Secret با نام <b>ADMIN_SECRET</b> را از تنظیمات Worker وارد کنید. این مقدار با Cloudflare API Token یا Global API Key متفاوت است.</p><input id="k" type="password" autocomplete="off" placeholder="مقدار ADMIN_SECRET" style="box-sizing:border-box;width:100%;padding:12px"><p><button id="r">بررسی اتصال و ثبت پیام‌رسان‌ها</button> <button id="m">نمایش آخرین تصویر</button></p><pre id="o" style="white-space:pre-wrap;overflow-wrap:anywhere"></pre><p><a id="a" target="_blank" rel="noopener" style="display:none">بازکردن تصویر</a></p><img id="p" style="display:none;max-width:100%;height:auto"></main><script>const k=()=>document.getElementById("k").value.trim(),o=document.getElementById("o");document.getElementById("r").onclick=async()=>{o.textContent="در حال بررسی...";try{let r=await fetch("/register",{method:"POST",headers:{Authorization:"Bearer "+k()}});o.textContent=JSON.stringify(await r.json(),null,2)}catch(e){o.textContent=e.message}};document.getElementById("m").onclick=async()=>{o.textContent="در حال جست‌وجو...";try{let r=await fetch("/latest-media",{headers:{Authorization:"Bearer "+k()}}),j=await r.json();o.textContent=JSON.stringify(j,null,2);if(j.media_url){let p=document.getElementById("p"),a=document.getElementById("a");p.src=j.media_url;p.style.display="block";a.href=j.media_url;a.style.display="inline"}}catch(e){o.textContent=e.message}};</script>';
   return new Response(html,{headers:{"content-type":"text/html; charset=utf-8","cache-control":"no-store","content-security-policy":"default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src 'self'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'"}});
  }

  if(url.pathname.startsWith("/bale/webhook/")||url.pathname.startsWith("/rubika/webhook/")){
   const provider=url.pathname.startsWith("/bale/")?"bale":"rubika";
   const expected=provider==="bale"?env.BALE_WEBHOOK_SECRET:env.RUBIKA_WEBHOOK_SECRET;
   const supplied=decodeURIComponent(url.pathname.slice(("/"+provider+"/webhook/").length));
   const authOk=!!(expected&&expected.length>=32&&supplied.length>=32&&providerSafeEqual(supplied,expected));
   try{await env.UPDATES.put("provider-webhook-attempt:"+provider,JSON.stringify({
    provider,received_at:new Date().toISOString(),method:request.method,
    path_segment_present:supplied.length>0,auth_ok:authOk,
    secret_configured:!!expected,content_type:request.headers.get("content-type"),
    content_length:request.headers.get("content-length")
   }),{expirationTtl:2592000});}catch(error){console.error("provider_diag_kv_unavailable",String(error?.message||error).slice(0,160));}
   if(request.method==="HEAD")return new Response(null,{status:200,headers:{"cache-control":"no-store"}});
   if(request.method!=="POST")return json({ok:false,error:"method_not_allowed"},405);
   console.log("provider_webhook_request",provider,request.method);
   if(!authOk)return json({ok:false},401);
   const diagKey="provider-webhook-last:"+provider;
   const diag={provider,received_at:new Date().toISOString(),content_type:request.headers.get("content-type"),content_length:request.headers.get("content-length")};
   let body;try{body=await request.json()}catch(e){
    diag.processing_status="invalid_json";diag.error=String(e?.message||e).slice(0,160);
    try{await env.UPDATES.put(diagKey,JSON.stringify(diag),{expirationTtl:2592000});}catch{}
    return json({ok:false,error:"invalid_json"},400);
   }
   const inner=provider==="rubika"?(body?.update||body):body;
   const message=provider==="bale"?(inner?.channel_post||inner?.message||null):(inner?.new_message||body?.inline_message||inner?.inline_message||null);
   const file=provider==="bale"?(message?.document||null):(message?.file||message?.document||null);
   diag.root_keys=Object.keys(body||{}).slice(0,30);
   diag.update_type=inner?.type||null;
   diag.message_keys=message?Object.keys(message).slice(0,40):[];
   diag.chat_id=provider==="rubika"?((inner?.chat_id??message?.chat_id)==null?null:String(inner?.chat_id??message?.chat_id)):(message?.chat?.id==null?null:String(message.chat.id));
   diag.chat_title=message?.chat?.title||null;
   diag.chat_username=message?.chat?.username||null;
   diag.message_id=message?.message_id==null?null:String(message.message_id);
   diag.file_fields=file?Object.keys(file).slice(0,20):[];
   diag.file_name=file?.file_name||null;
   diag.file_mime_type=file?.mime_type||null;
   diag.file_size=file?.file_size??file?.size??null;
   try{await env.UPDATES.put(diagKey,JSON.stringify(diag),{expirationTtl:2592000});}catch(error){console.error("provider_diag_kv_unavailable",String(error?.message||error).slice(0,160));}
   try{
    const result=await providerCapture(provider,body,env);
    diag.processing_status=result.status||"unknown";diag.processing_result=result;
    try{await env.UPDATES.put(diagKey,JSON.stringify(diag),{expirationTtl:2592000});}catch{}
    console.log("provider_webhook_processed",provider,diag.processing_status);
    return json({ok:true,provider,result});
   }catch(e){
    diag.processing_status="failed";diag.error=String(e?.message||e).slice(0,240);
    try{await env.UPDATES.put(diagKey,JSON.stringify(diag),{expirationTtl:2592000});}catch{}
    console.error("provider_webhook_failed",provider,diag.error);
    return json({ok:false,error:diag.error},200);
   }
  }
  if(url.pathname==="/providers/status"&&request.method==="GET"){
   if(!authorized)return json({ok:false,error:"unauthorized"},401);
   const saved=await env.UPDATES.get("provider:webhook-health");
   const keys=await env.UPDATES.list({prefix:"provider-pending-chat:",limit:100});
   const hosts=await env.UPDATES.list({prefix:"provider-host-pending:",limit:100});
   const lastEvents=await Promise.all(["bale","rubika"].map(async provider=>{const value=await env.UPDATES.get("provider-webhook-last:"+provider);return value?JSON.parse(value):{provider,received:false};}));
   return json({ok:true,webhooks:saved?JSON.parse(saved):null,last_webhook_events:lastEvents,pending_chats:await Promise.all(keys.keys.map(async k=>JSON.parse(await env.UPDATES.get(k.name)))),pending_download_hosts:await Promise.all(hosts.keys.map(async k=>JSON.parse(await env.UPDATES.get(k.name))))});
  }
  if(url.pathname==="/providers/allow-chat"&&request.method==="POST"){
   if(!authorized)return json({ok:false,error:"unauthorized"},401);
   let body;try{body=await request.json()}catch{return json({ok:false,error:"invalid_json"},400)}
   const provider=String(body.provider||""),chatId=String(body.chat_id||"");
   if(!["bale","rubika"].includes(provider)||!chatId)return json({ok:false,error:"invalid_provider_or_chat_id"},400);
   const approvedAt=new Date().toISOString();
   await env.ARCHIVE_DB.prepare("INSERT OR IGNORE INTO provider_archive_allowed_chats(provider,chat_id,approved_at) VALUES (?,?,?)").bind(provider,chatId,approvedAt).run();
   await env.ARCHIVE_DB.prepare("UPDATE provider_archive_events SET status='archive_pending' WHERE provider=? AND chat_id=? AND status='chat_approval_required' AND file_id<>'no-file' AND COALESCE(byte_size,0)<=20971520").bind(provider,chatId).run();
   const pending=await env.ARCHIVE_DB.prepare("SELECT COUNT(*) AS count FROM provider_archive_events WHERE provider=? AND chat_id=? AND status='archive_pending'").bind(provider,chatId).first();
   return json({ok:true,provider,chat_id:chatId,approved:true,replay:{pending:Number(pending?.count||0)}});
  }
  if(url.pathname==="/providers/allow-download-host"&&request.method==="POST"){
   if(!authorized)return json({ok:false,error:"unauthorized"},401);
   let body;try{body=await request.json()}catch{return json({ok:false,error:"invalid_json"},400)}
   const host=String(body.host||"").toLowerCase(),provider=String(body.provider||"");
   if(provider!=="rubika"||!/^([a-z0-9-]+\.)*[a-z0-9-]+$/.test(host))return json({ok:false,error:"invalid_provider_or_host"},400);
   const current=JSON.parse(await env.UPDATES.get("provider-download-hosts:rubika")||"[]");
   if(!current.includes(host))current.push(host);
   await env.UPDATES.put("provider-download-hosts:rubika",JSON.stringify(current),{expirationTtl:31536000});
   const replay=await providerReprocess("rubika",env);
   return json({ok:true,provider,allowed_host:host,replay});
  }

  if(url.pathname==="/health"&&request.method==="GET")return json({ok:true,service:"Tesltec Telegram Bridge",image_proxy:true});
  if(url.pathname==="/ingestion-status"&&request.method==="GET"){
   if(!authorized)return json({ok:false,error:"unauthorized"},401);
   const saved=await env.UPDATES.get("system:webhook-health");
   const archiveRun=await env.UPDATES.get("telegram-archive-run-last");
   const pdfRetry=await env.UPDATES.get("telegram-pdf-retry-last");
   const recent=await env.UPDATES.list({prefix:"update:",limit:1000});
   return json({ok:true,webhook:saved?JSON.parse(saved):null,archive_run:archiveRun?JSON.parse(archiveRun):null,telegram_pdf_retry:pdfRetry?JSON.parse(pdfRetry):null,received_update_records:recent.keys.length});
  }
  if(url.pathname==="/tg-image"&&request.method==="GET"){
   if(!env.ADMIN_SECRET||!env.TELEGRAM_BOT_TOKEN)return json({ok:false},503);
   const fid=url.searchParams.get("fid")||"",exp=Number(url.searchParams.get("exp")),sig=url.searchParams.get("sig")||"",now=Math.floor(Date.now()/1000);
   if(!fid||!Number.isSafeInteger(exp)||exp<now||exp>now+86400||sig!==await sign(fid+"."+exp))return json({ok:false,error:"invalid_or_expired_link"},401);
   const ir=await fetch("https://api.telegram.org/bot"+env.TELEGRAM_BOT_TOKEN+"/getFile?file_id="+encodeURIComponent(fid)),ij=await ir.json();
   if(!ij.ok||!ij.result?.file_path)return json({ok:false,error:ij.description||"telegram_file_unavailable"},502);
   const fr=await fetch("https://api.telegram.org/file/bot"+env.TELEGRAM_BOT_TOKEN+"/"+ij.result.file_path);
   if(!fr.ok)return json({ok:false,error:"telegram_download_failed"},502);
   const headers=new Headers(fr.headers);headers.set("cache-control","private, max-age=300");headers.set("content-disposition","inline");headers.set("x-content-type-options","nosniff");
   return new Response(fr.body,{headers});
  }
  if(url.pathname==="/cache-media"&&request.method==="GET"){
   if(!env.ADMIN_SECRET||!env.TELEGRAM_BOT_TOKEN)return json({ok:false},503);
   const fid=url.searchParams.get("fid")||"",exp=Number(url.searchParams.get("exp")),sig=url.searchParams.get("sig")||"",now=Math.floor(Date.now()/1000);
   if(!fid||!Number.isSafeInteger(exp)||exp<now||exp>now+86400||sig!==await sign(fid+"."+exp))return json({ok:false,error:"invalid_or_expired_link"},401);
   const ir=await fetch("https://api.telegram.org/bot"+env.TELEGRAM_BOT_TOKEN+"/getFile?file_id="+encodeURIComponent(fid)),ij=await ir.json();
   if(!ij.ok||!ij.result?.file_path)return json({ok:false,error:ij.description||"telegram_file_unavailable"},502);
   const fr=await fetch("https://api.telegram.org/file/bot"+env.TELEGRAM_BOT_TOKEN+"/"+ij.result.file_path);
   if(!fr.ok)return json({ok:false,error:"telegram_download_failed"},502);
   const bytes=new Uint8Array(await fr.arrayBuffer());
   if(bytes.byteLength>18*1024*1024)return json({ok:false,error:"image_too_large_for_temporary_transfer",byte_length:bytes.byteLength},413);
   let binary="";
   for(let i=0;i<bytes.length;i+=0x8000)binary+=String.fromCharCode(...bytes.subarray(i,i+0x8000));
   const base64=btoa(binary),mime=(fr.headers.get("content-type")||"image/jpeg").split(";")[0];
   const list=await env.UPDATES.list({prefix:"update:",limit:1000});
   let message_id=null,received_at=null;
   for(const k of list.keys.slice().reverse()){
    const item=JSON.parse(await env.UPDATES.get(k.name));
    const m=item.message,p=m?.photos||[],d=m?.document;
    if(p.some(x=>x.file_id===fid)||d?.file_id===fid){message_id=m.message_id??null;received_at=item.received_at;break}
   }
   await env.UPDATES.put("media-cache:latest",JSON.stringify({base64,mime_type:mime,byte_length:bytes.byteLength,message_id,received_at,cached_at:new Date().toISOString()}),{expirationTtl:3600});
   return json({ok:true,message_id,received_at,mime_type:mime,byte_length:bytes.byteLength,cache_key:"media-cache:latest",expires_in:3600});
  }
  if(url.pathname==="/telegram/webhook"&&request.method==="POST"){
   if(!env.TELEGRAM_WEBHOOK_SECRET||request.headers.get("x-telegram-bot-api-secret-token")!==env.TELEGRAM_WEBHOOK_SECRET)return json({ok:false},401);
   let update;try{update=await request.json()}catch{return json({ok:false,error:"invalid_json"},400)}
   const msg=update.channel_post||update.edited_channel_post||null;
   const media=[];
   const addMedia=(type,value,extra={})=>{if(value?.file_id)media.push({type,file_id:value.file_id,file_unique_id:value.file_unique_id||null,file_name:value.file_name||extra.file_name||null,mime_type:value.mime_type||extra.mime_type||null,file_size:value.file_size||null,width:value.width||null,height:value.height||null,duration:value.duration||null,...extra});};
   if(Array.isArray(msg?.photo)&&msg.photo.length)addMedia("photo",msg.photo[msg.photo.length-1],{mime_type:"image/jpeg",file_name:"telegram-photo.jpg"});
   for(const [type,key] of [["document","document"],["video","video"],["animation","animation"],["audio","audio"],["voice","voice"],["video_note","video_note"],["sticker","sticker"]])if(msg?.[key])addMedia(type,msg[key]);
   const record={update_id:update.update_id??null,received_at:new Date().toISOString(),kind:update.channel_post?"channel_post":update.edited_channel_post?"edited_channel_post":"other",message:msg?{message_id:msg.message_id??null,date:msg.date??null,chat:msg.chat?{id:msg.chat.id,title:msg.chat.title,username:msg.chat.username}:null,text:msg.text??null,caption:msg.caption??null,document:msg.document?{file_id:msg.document.file_id,file_unique_id:msg.document.file_unique_id,file_name:msg.document.file_name,mime_type:msg.document.mime_type,file_size:msg.document.file_size}:null,photos:Array.isArray(msg.photo)?msg.photo.map(p=>({file_id:p.file_id,file_unique_id:p.file_unique_id,file_size:p.file_size,width:p.width,height:p.height})):[],media}:null};
   if(!record.message?.message_id)return json({ok:true,ignored:true,reason:"no_channel_message"});
   if(!env.ARCHIVE_DB)return json({ok:false,error:"archive_database_binding_missing"},503);
   const updateId=String(update.update_id??(Date.now()+"-"+record.message.message_id));
   try{
    await env.ARCHIVE_DB.prepare("INSERT OR IGNORE INTO telegram_archive_updates (update_id,message_id,chat_username,received_at,record_json) VALUES (?,?,?,?,?)").bind(updateId,String(record.message.message_id),record.message.chat?.username||null,record.received_at,JSON.stringify(record)).run();
   }catch(error){console.error("telegram_archive_d1_persist_failed",String(error?.message||error).slice(0,240));return json({ok:false,error:"archive_queue_persist_failed"},503);}
   try{await env.UPDATES.put("update:"+updateId.padStart(16,"0"),JSON.stringify(record),{expirationTtl:2592000});}catch(error){console.error("telegram_archive_kv_mirror_failed",String(error?.message||error).slice(0,180));}
   const isPdf=!!(record.message?.document?.mime_type==="application/pdf"||String(record.message?.document?.file_name||"").toLowerCase().endsWith(".pdf"));
   if(isPdf&&ctx?.waitUntil)ctx.waitUntil((async()=>{
    const mid=record.message.message_id;
    await pdfStatus(mid,{status:"processing",filename:record.message.document.file_name||null});
    try{
     const result=await forwardPdf(record.message.document,record.message);
     await pdfStatus(mid,{status:"success",filename:record.message.document.file_name||null,result});
    }catch(e){
     await pdfStatus(mid,{status:"failed",filename:record.message.document.file_name||null,error:String(e?.message||e).slice(0,500)});
     console.error("pdf_ingestion_failed",String(e?.message||e));
    }
   })());
   return json({ok:true,image_received:!!(record.message?.photos?.length||(record.message?.document?.mime_type||"").startsWith("image/")),pdf_ingestion_queued:isPdf&&!!ctx?.waitUntil});
  }
  if(url.pathname==="/archive-run-status"&&request.method==="POST"){
   if(!await verifyArchiveRunner(request))return json({ok:false,error:"github_oidc_unauthorized"},401);
   let body;try{body=await request.json()}catch{return json({ok:false,error:"invalid_json"},400)}
   const status=String(body.status||"");
   const runId=String(body.run_id||""),runNumber=String(body.run_number||""),runAttempt=String(body.run_attempt||"");
   const sha=String(body.commit_sha||"");
   const failedItems=Number(body.failed_items||0),downloadedItems=Number(body.downloaded_items||0),indexedItems=Number(body.indexed_items||0);
   if(!["running","success","partial","failure","cancelled"].includes(status)||!/^\d+$/.test(runId)||!/^\d+$/.test(runNumber)||!/^\d+$/.test(runAttempt)||! /^[a-f0-9]{40}$/i.test(sha)||![failedItems,downloadedItems,indexedItems].every(x=>Number.isSafeInteger(x)&&x>=0))return json({ok:false,error:"invalid_archive_run_status"},400);
   const record={status,run_id:runId,run_number:runNumber,run_attempt:runAttempt,commit_sha:sha,event:String(body.event||"unknown").slice(0,40),failed_items:failedItems,downloaded_items:downloadedItems,indexed_items:indexedItems,updated_at:new Date().toISOString(),completed_at:status==="running"?null:new Date().toISOString()};
   try{await env.ARCHIVE_DB.prepare("INSERT INTO telegram_archive_run_status (singleton,record_json,updated_at) VALUES (1,?,?) ON CONFLICT(singleton) DO UPDATE SET record_json=excluded.record_json,updated_at=excluded.updated_at").bind(JSON.stringify(record),record.updated_at).run();}
   catch(error){console.error("archive_run_status_d1_failed",String(error?.message||error).slice(0,180));return json({ok:false,error:"archive_run_status_persist_failed"},503);}
   try{await env.UPDATES.put("telegram-archive-run-last",JSON.stringify(record),{expirationTtl:2592000});}catch(error){console.error("archive_run_status_kv_mirror_failed",String(error?.message||error).slice(0,180));}
   return json({ok:true,archive_run:record});
  }
  if(url.pathname==="/archive-updates"&&request.method==="GET"){
   if(!await verifyArchiveRunner(request))return json({ok:false,error:"github_oidc_unauthorized"},401);
   if(!env.ARCHIVE_DB)return json({ok:false,error:"archive_database_binding_missing"},503);
   const migration=await env.ARCHIVE_DB.prepare("SELECT completed_at FROM telegram_archive_migration_state WHERE singleton=1").first();
   if(!migration){
    let scanned=0,imported=0;
    try{
     let cursor=undefined;
     do{
      const page=await env.UPDATES.list({prefix:"update:",limit:1000,cursor});
      for(const key of page.keys){
       const raw=await env.UPDATES.get(key.name);if(!raw)continue;
       let item;try{item=JSON.parse(raw)}catch{continue}
       const mid=String(item.message?.message_id||"");
       if(!mid||item.message?.chat?.username!=="SiteResourcesilianalif")continue;
       if(await env.UPDATES.get("archive-done:"+mid))continue;
       const updateId=String(item.update_id??key.name);
       await env.ARCHIVE_DB.prepare("INSERT OR IGNORE INTO telegram_archive_updates (update_id,message_id,chat_username,received_at,record_json) VALUES (?,?,?,?,?)")
        .bind(updateId,mid,"SiteResourcesilianalif",item.received_at||new Date().toISOString(),raw).run();
       imported++;
      }
      scanned+=page.keys.length;
      cursor=page.list_complete?undefined:page.cursor;
     }while(cursor);
     const completedAt=new Date().toISOString();
     await env.ARCHIVE_DB.prepare("INSERT INTO telegram_archive_migration_state (singleton,completed_at,scanned_count,imported_count) VALUES (1,?,?,?)")
      .bind(completedAt,scanned,imported).run();
     console.log("legacy_telegram_kv_migration_completed",scanned,imported);
    }catch(error){
     const detail=String(error?.message||error).slice(0,240);
     try{await env.ARCHIVE_DB.prepare("INSERT INTO telegram_archive_migration_attempts (attempted_at,error_message,scanned_count,imported_count) VALUES (?,?,?,?)").bind(new Date().toISOString(),detail,scanned,imported).run();}catch{}
     console.error("legacy_telegram_kv_migration_deferred",detail);
    }
   }
   const limit=Math.min(1000,Math.max(1,Number(url.searchParams.get("limit")||100)));
   const result=await env.ARCHIVE_DB.prepare("SELECT record_json FROM telegram_archive_updates WHERE chat_username=? AND acknowledged_at IS NULL ORDER BY received_at DESC LIMIT ?").bind("SiteResourcesilianalif",limit).all();
   const updates=(result.results||[]).map(row=>JSON.parse(row.record_json));
   return json({ok:true,count:updates.length,updates,queue:"d1"});
  }
  if(url.pathname==="/archive-ack"&&request.method==="POST"){
   if(!await verifyArchiveRunner(request))return json({ok:false,error:"github_oidc_unauthorized"},401);
   let body;try{body=await request.json()}catch{return json({ok:false,error:"invalid_json"},400)}
   const mid=String(body.message_id||"");
   if(!/^\d+$/.test(mid)||body.channel!=="SiteResourcesilianalif")return json({ok:false,error:"invalid_ack_metadata"},400);
   const trusted=await env.ARCHIVE_DB.prepare("SELECT update_id FROM telegram_archive_updates WHERE message_id=? AND chat_username=? LIMIT 1").bind(mid,"SiteResourcesilianalif").first();
   if(!trusted)return json({ok:false,error:"source_message_not_in_allowed_channel"},403);
   const acknowledgedAt=new Date().toISOString();
   await env.ARCHIVE_DB.prepare("UPDATE telegram_archive_updates SET acknowledged_at=? WHERE message_id=? AND chat_username=? AND acknowledged_at IS NULL").bind(acknowledgedAt,mid,"SiteResourcesilianalif").run();
   try{await env.UPDATES.put("archive-done:"+mid,JSON.stringify({message_id:mid,acknowledged_at:acknowledgedAt}),{expirationTtl:7776000});}catch(error){console.error("archive_ack_kv_mirror_failed",String(error?.message||error).slice(0,180));}
   return json({ok:true,message_id:mid,acknowledged:true});
  }
  if(url.pathname==="/archive-provider-updates"&&request.method==="GET"){
   if(!await verifyArchiveRunner(request))return json({ok:false,error:"github_oidc_unauthorized"},401);
   const provider=url.searchParams.get("provider")||"";
   if(!["bale","rubika"].includes(provider))return json({ok:false,error:"invalid_provider"},400);
   const result=await env.ARCHIVE_DB.prepare("SELECT e.provider,e.chat_id,e.message_id,e.file_id,e.file_name,e.mime_type,e.byte_size,e.received_at FROM provider_archive_events e INNER JOIN provider_archive_allowed_chats a ON a.provider=e.provider AND a.chat_id=e.chat_id WHERE e.provider=? AND e.status='archive_pending' AND e.file_id<>'no-file' AND COALESCE(e.byte_size,0)<=20971520 ORDER BY e.received_at DESC LIMIT 1000").bind(provider).all();
   const updates=(result.results||[]).map(x=>({provider:x.provider,chat_id:x.chat_id,message_id:x.message_id,file_id:x.file_id,file_name:x.file_name,mime_type:x.mime_type,byte_size:Number(x.byte_size||0),received_at:x.received_at}));
   return json({ok:true,provider,updates,next_cursor:null,queue:"d1"});
  }
  if(url.pathname==="/archive-provider-file"&&request.method==="GET"){
   if(!await verifyArchiveRunner(request))return json({ok:false,error:"github_oidc_unauthorized"},401);
   const provider=url.searchParams.get("provider")||"",chatId=url.searchParams.get("chat_id")||"",mid=url.searchParams.get("message_id")||"",fileId=url.searchParams.get("file_id")||"";
   if(!["bale","rubika"].includes(provider)||!chatId||!mid||!fileId)return json({ok:false,error:"provider_file_parameters_required"},400);
   const allowed=await env.ARCHIVE_DB.prepare("SELECT chat_id FROM provider_archive_allowed_chats WHERE provider=? AND chat_id=?").bind(provider,chatId).first();
   if(!allowed)return json({ok:false,error:"provider_chat_not_approved"},403);
   const saved=await env.ARCHIVE_DB.prepare("SELECT record_json FROM provider_archive_events WHERE provider=? AND chat_id=? AND message_id=? AND file_id=?").bind(provider,chatId,mid,fileId).first();
   if(!saved)return json({ok:false,error:"provider_event_not_found"},404);
   let record;try{record=JSON.parse(saved.record_json)}catch{return json({ok:false,error:"provider_event_corrupt"},500)}
   const file=record.file;if(!file?.id||String(file.id)!==fileId)return json({ok:false,error:"provider_file_mismatch"},403);
   if(Number(file.size||0)>20*1024*1024)return json({ok:false,error:"provider_file_exceeds_20_mib",max_bytes:20*1024*1024},413);
   const ingress=provider==="bale"?env.BALE_INGRESS:env.RUBIKA_INGRESS;
   if(!ingress||typeof ingress.fetch!=="function")return json({ok:false,error:"provider_ingress_service_binding_missing"},503);
   if(!env.DOCUMENT_API_SECRET)return json({ok:false,error:"bridge_document_api_secret_missing"},503);
   const target=new URL("https://provider-ingress.internal/archive-file");
   target.searchParams.set("file_id",fileId);target.searchParams.set("file_name",file.name||provider+"-"+mid+".bin");
   target.searchParams.set("mime_type",file.mime||"application/octet-stream");target.searchParams.set("byte_size",String(file.size||0));
   const response=await ingress.fetch(new Request(target,{method:"GET",headers:{authorization:"Bearer "+env.DOCUMENT_API_SECRET}}));
   if(!response.ok){const detail=(await response.text()).slice(0,500);return json({ok:false,error:"provider_ingress_download_failed",detail},response.status===401||response.status===403?response.status:502)}
   const bytes=await response.arrayBuffer();
   if(!bytes.byteLength||bytes.byteLength>20*1024*1024)return json({ok:false,error:"provider_download_size_invalid",byte_length:bytes.byteLength},413);
   return new Response(bytes,{headers:{"content-type":file.mime||"application/octet-stream","content-disposition":"attachment; filename*=UTF-8''"+encodeURIComponent(file.name||provider+"-"+mid+".bin"),"cache-control":"no-store","x-content-type-options":"nosniff"}});
  }
  if(url.pathname==="/archive-provider-ack"&&request.method==="POST"){
   if(!await verifyArchiveRunner(request))return json({ok:false,error:"github_oidc_unauthorized"},401);
   let body;try{body=await request.json()}catch{return json({ok:false,error:"invalid_json"},400)}
   const provider=String(body.provider||""),chatId=String(body.chat_id||""),mid=String(body.message_id||""),fileId=String(body.file_id||"");
   if(!["bale","rubika"].includes(provider)||!chatId||!mid||!fileId)return json({ok:false,error:"provider_ack_parameters_required"},400);
   const allowed=await env.ARCHIVE_DB.prepare("SELECT chat_id FROM provider_archive_allowed_chats WHERE provider=? AND chat_id=?").bind(provider,chatId).first();
   if(!allowed)return json({ok:false,error:"provider_chat_not_approved"},403);
   const saved=await env.ARCHIVE_DB.prepare("SELECT record_json FROM provider_archive_events WHERE provider=? AND chat_id=? AND message_id=? AND file_id=?").bind(provider,chatId,mid,fileId).first();
   if(!saved)return json({ok:false,error:"provider_event_not_found"},404);
   const acknowledgedAt=new Date().toISOString();
   await env.ARCHIVE_DB.prepare("UPDATE provider_archive_events SET status='indexed',acknowledged_at=? WHERE provider=? AND chat_id=? AND message_id=? AND file_id=?").bind(acknowledgedAt,provider,chatId,mid,fileId).run();
   return json({ok:true,acknowledged:true,provider,message_id:mid,file_id:fileId});
  }
  if(url.pathname==="/archive-file"&&request.method==="GET"){
   if(!await verifyArchiveRunner(request))return json({ok:false,error:"github_oidc_unauthorized"},401);
   if(!env.TELEGRAM_BOT_TOKEN)return json({ok:false,error:"telegram_bot_unavailable"},503);
   const mid=url.searchParams.get("message_id");if(!mid)return json({ok:false,error:"message_id_required"},400);
   if(!env.ARCHIVE_DB)return json({ok:false,error:"archive_database_binding_missing"},503);
   const saved=await env.ARCHIVE_DB.prepare("SELECT record_json FROM telegram_archive_updates WHERE message_id=? AND chat_username=? ORDER BY received_at DESC LIMIT 1").bind(mid,"SiteResourcesilianalif").first();
   const record=saved?JSON.parse(saved.record_json):null;
   if(!record)return json({ok:false,error:"channel_media_not_found"},404);
   const wanted=url.searchParams.get("file_unique_id");
   const media=record.message.media||[];
   const doc=wanted?(media.find(x=>x.file_unique_id===wanted)||([record.message.document,...(record.message.photos||[])].filter(Boolean).find(x=>x.file_unique_id===wanted))):(media.find(x=>x.type==="document")||record.message.document||record.message.photos?.at(-1));
   if(!doc?.file_id)return json({ok:false,error:"media_item_not_found"},404);
   const max=20*1024*1024;
   if(Number(doc.file_size||0)>max)return json({ok:false,error:"telegram_hosted_bot_api_file_limit",byte_length:doc.file_size||null,max_bytes:max},413);
   const mr=await fetch("https://api.telegram.org/bot"+env.TELEGRAM_BOT_TOKEN+"/getFile?file_id="+encodeURIComponent(doc.file_id)),mj=await mr.json();
   if(!mr.ok||!mj.ok||!mj.result?.file_path)return json({ok:false,error:"telegram_file_unavailable"},502);
   const fr=await fetch("https://api.telegram.org/file/bot"+env.TELEGRAM_BOT_TOKEN+"/"+mj.result.file_path);
   if(!fr.ok)return json({ok:false,error:"telegram_download_failed"},502);
   return new Response(fr.body,{headers:{"content-type":fr.headers.get("content-type")||"application/octet-stream","cache-control":"no-store","x-content-type-options":"nosniff","content-disposition":"attachment; filename*=UTF-8''"+encodeURIComponent(doc.file_name||("telegram-"+mid+".bin"))}});
  }
  if(url.pathname==="/archive-index"&&request.method==="POST"){
   if(!await verifyArchiveRunner(request))return json({ok:false,error:"github_oidc_unauthorized"},401);
   if(!env.DOCUMENT_API_SECRET||!env.DOCUMENT_API||typeof env.DOCUMENT_API.fetch!=="function")return json({ok:false,error:"document_api_binding_or_secret_missing"},503);
   const raw=await request.text();if(raw.length>6*1024*1024)return json({ok:false,error:"archive_entry_payload_too_large"},413);
   let body;try{body=JSON.parse(raw)}catch{return json({ok:false,error:"invalid_json"},400)}
   const mid=String(body.source_message_id||""),provider=String(body.source_provider||"telegram"),channel=String(body.source_channel||"");
   let trusted=false;
   if(provider==="telegram"){
    const saved=await env.ARCHIVE_DB.prepare("SELECT update_id FROM telegram_archive_updates WHERE message_id=? AND chat_username=? LIMIT 1").bind(mid,"SiteResourcesilianalif").first();
    trusted=!!saved;
    if(channel!=="SiteResourcesilianalif")trusted=false;
   }else if(["bale","rubika"].includes(provider)){
    const allowed=await env.ARCHIVE_DB.prepare("SELECT chat_id FROM provider_archive_allowed_chats WHERE provider=? AND chat_id=?").bind(provider,channel).first();
    const event=await env.ARCHIVE_DB.prepare("SELECT file_id FROM provider_archive_events WHERE provider=? AND chat_id=? AND message_id=? LIMIT 1").bind(provider,channel,mid).first();
    trusted=!!allowed&&!!event;
   }
   if(!trusted)return json({ok:false,error:"source_message_not_in_allowed_channel"},403);
   const response=await env.DOCUMENT_API.fetch(new Request("https://document-api.internal/internal/telegram/archive-index",{method:"POST",headers:{"authorization":"Bearer "+env.DOCUMENT_API_SECRET,"content-type":"application/json"},body:JSON.stringify(body)}));
   const responseText=await response.text();let result;try{result=JSON.parse(responseText)}catch{result={error:responseText.slice(0,400)}}
   return json(result,response.status);
  }
  if(!authorized)return json({ok:false,error:"unauthorized"},401);
  if(url.pathname==="/pdf-ingest-status"&&request.method==="GET"){
   const mid=url.searchParams.get("message_id");if(!mid)return json({ok:false,error:"message_id_required"},400);
   const value=await env.UPDATES.get("pdf-ingest:"+mid);return value?json({ok:true,status:JSON.parse(value)}):json({ok:false,error:"status_not_found"},404);
  }
  if(url.pathname==="/retry-pdf"&&request.method==="POST"){
   const mid=url.searchParams.get("message_id");if(!mid)return json({ok:false,error:"message_id_required"},400);
   const list=await env.UPDATES.list({prefix:"update:",limit:1000});let record=null;
   for(const key of list.keys){const item=JSON.parse(await env.UPDATES.get(key.name));if(String(item.message?.message_id)===String(mid)&&item.message?.document){record=item;break}}
   if(!record)return json({ok:false,error:"telegram_pdf_event_not_found"},404);
   await pdfStatus(mid,{status:"processing",filename:record.message.document.file_name||null,retry:true});
   try{const result=await forwardPdf(record.message.document,record.message);await pdfStatus(mid,{status:"success",filename:record.message.document.file_name||null,retry:true,result});return json({ok:true,status:"success",result})}
   catch(e){const error=String(e?.message||e).slice(0,500);await pdfStatus(mid,{status:"failed",filename:record.message.document.file_name||null,retry:true,error});return json({ok:false,status:"failed",error},502)}
  }
  if(url.pathname==="/register"&&request.method==="POST"){
   if(!authorized)return json({ok:false,error:"unauthorized"},401);
   if(!env.TELEGRAM_BOT_TOKEN||!env.TELEGRAM_WEBHOOK_SECRET)return json({ok:false,error:"missing_telegram_secrets"},503);
   const r=await fetch("https://api.telegram.org/bot"+env.TELEGRAM_BOT_TOKEN+"/setWebhook",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({url:url.origin+"/telegram/webhook",secret_token:env.TELEGRAM_WEBHOOK_SECRET,allowed_updates:["channel_post","edited_channel_post"],drop_pending_updates:false})});
   const j=await r.json();if(!j.ok)return json({ok:false,result:j.description||"telegram_webhook_registration_failed"},502);
   await ensureProviderWebhooks(env);
   const providerVerification=await verifyProviderWebhooks(env);
   const providerHealth=await env.UPDATES.get("provider:webhook-health");
   const lastEvents=await Promise.all(["bale","rubika"].map(async provider=>{const value=await env.UPDATES.get("provider-webhook-last:"+provider);return value?JSON.parse(value):{provider,received:false};}));
   return json({ok:true,result:"Telegram and provider webhook reconciliation completed",providers:providerHealth?JSON.parse(providerHealth):null,provider_verification:providerVerification,last_webhook_events:lastEvents});
  }
  if((url.pathname==="/updates"||url.pathname==="/latest-media")&&request.method==="GET"){
   const list=await env.UPDATES.list({prefix:"update:",limit:1000}),items=await Promise.all(list.keys.slice().reverse().map(async k=>JSON.parse(await env.UPDATES.get(k.name))));
   if(url.pathname==="/latest-media"){
    for(const item of items){const m=item.message,p=m?.photos?.at(-1),d=m?.document,fid=p?.file_id||((d?.mime_type||"").startsWith("image/")?d.file_id:null);if(fid){const exp=Math.floor(Date.now()/1000)+86400;return json({ok:true,message_id:m.message_id,received_at:item.received_at,media_url:url.origin+"/tg-image?fid="+encodeURIComponent(fid)+"&exp="+exp+"&sig="+await sign(fid+"."+exp)})}}
    return json({ok:false,error:"no_image_received_yet"},404);
   }
   const limit=Math.min(100,Math.max(1,Number(url.searchParams.get("limit")||20))),selected=items.slice(0,limit);
   for(const item of selected){const m=item.message,p=m?.photos?.at(-1),d=m?.document,fid=p?.file_id||((d?.mime_type||"").startsWith("image/")?d.file_id:null);if(fid){const exp=Math.floor(Date.now()/1000)+86400;item.image_url=url.origin+"/tg-image?fid="+encodeURIComponent(fid)+"&exp="+exp+"&sig="+await sign(fid+"."+exp)}}
   return json({ok:true,count:selected.length,updates:selected});
  }
  if(url.pathname==="/webhook-info"&&request.method==="GET"){
   if(!env.TELEGRAM_BOT_TOKEN)return json({ok:false,error:"missing_telegram_token"},503);
   const r=await fetch("https://api.telegram.org/bot"+env.TELEGRAM_BOT_TOKEN+"/getWebhookInfo"),j=await r.json();
   return json({ok:!!j.ok,webhook:j.result?{url:j.result.url,pending_update_count:j.result.pending_update_count,last_error_date:j.result.last_error_date,last_error_message:j.result.last_error_message,allowed_updates:j.result.allowed_updates}:null});
  }
  return json({ok:false,error:"not_found"},404);
 }
};
