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
 const base=provider==="bale"?"https://tapi.bale.ai/bot"+encodeURIComponent(token)+"/":"https://botapi.rubika.ir/v3/"+encodeURIComponent(token)+"/";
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
 const key="provider-event:"+provider+":"+encodeURIComponent(p.chatId)+":"+encodeURIComponent(p.messageId)+":"+encodeURIComponent(p.file?.id||"none");
 const record={provider,received_at:new Date().toISOString(),chat_id:p.chatId,title:p.title,username:p.username,message_id:p.messageId,file:p.file,raw};
 await env.UPDATES.put(key,JSON.stringify(record),{expirationTtl:2592000});
 let titleInfo=null;
 const token=provider==="bale"?env.BALE_BOT_TOKEN:env.RUBIKA_BOT_TOKEN;
 if(!p.title&&!p.username)titleInfo=await providerGetChatTitle(provider,token,p.chatId);
 const title=p.title||titleInfo?.title,username=p.username||titleInfo?.username;
 const expected=providerCanonical("Site Resources IlianaLift.ir");
 const matches=[title,username].some(v=>providerCanonical(v)===expected);
 const allowKey="provider-allowed-chat:"+provider+":"+p.chatId;
 if(matches)await env.UPDATES.put(allowKey,JSON.stringify({provider,chat_id:p.chatId,approved_by:"verified_channel_identity",approved_at:new Date().toISOString(),title,username}),{expirationTtl:31536000});
 const allowed=!!(await env.UPDATES.get(allowKey));
 if(!allowed){
  await env.UPDATES.put("provider-pending-chat:"+provider+":"+p.chatId,JSON.stringify({provider,chat_id:p.chatId,title,username,last_message_id:p.messageId,seen_at:new Date().toISOString()}),{expirationTtl:2592000});
  return {status:"chat_approval_required",chat_id:p.chatId,title,username};
 }
 const result=await providerProcessEvent(provider,p,env);
 await env.UPDATES.put(key,JSON.stringify({...record,status:result.status,result,processed_at:new Date().toISOString()}),{expirationTtl:2592000});
 return result;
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
 const base="https://tesltec-telegram-bridge.ilia-ghasemipor.workers.dev";
 const status={};
 if(env.BALE_BOT_TOKEN&&env.BALE_WEBHOOK_SECRET){
  try{
   const markerKey="provider:webhook:bale",markerUrl=base+"/bale/webhook/[secret]";
   const savedRaw=await env.UPDATES.get(markerKey),saved=savedRaw?JSON.parse(savedRaw):null;
   if(!saved||saved.url!==markerUrl){
    let updates=[];
    if(!saved){
     const pending=await providerApi("bale",env.BALE_BOT_TOKEN,"getUpdates",{limit:100});
     updates=Array.isArray(pending)?pending:[];
     for(const u of updates)await providerCapture("bale",u,env);
    }
    const url=base+"/bale/webhook/"+encodeURIComponent(env.BALE_WEBHOOK_SECRET);
    await providerApi("bale",env.BALE_BOT_TOKEN,"setWebhook",{url,allowed_updates:["channel_post","message"],drop_pending_updates:false});
    await env.UPDATES.put(markerKey,JSON.stringify({registered_at:new Date().toISOString(),url:markerUrl,backlog_captured:saved?.backlog_captured??updates.length}),{expirationTtl:31536000});
   }
   status.bale={ok:true,registration_marker_present:true};
  }catch(e){status.bale={ok:false,error:String(e?.message||e).slice(0,240)};}
 }
 if(env.RUBIKA_BOT_TOKEN&&env.RUBIKA_WEBHOOK_SECRET){
  try{
   const markerKey="provider:webhook:rubika",markerUrl=base+"/rubika/webhook/[secret]";
   const savedRaw=await env.UPDATES.get(markerKey),saved=savedRaw?JSON.parse(savedRaw):null;
   const registrationStale=!saved?.registered_at||!Number.isFinite(Date.parse(saved.registered_at))||Date.now()-Date.parse(saved.registered_at)>60*60*1000;
   if(!saved||saved.url!==markerUrl||registrationStale){
    let updates=[],nextOffset=null;
    if(!saved){
     const pending=await providerApi("rubika",env.RUBIKA_BOT_TOKEN,"getUpdates",{limit:100});
     updates=Array.isArray(pending?.updates)?pending.updates:[];
     nextOffset=pending?.next_offset_id||null;
     for(const u of updates)await providerCapture("rubika",u,env);
    }
    const url=base+"/rubika/webhook/"+encodeURIComponent(env.RUBIKA_WEBHOOK_SECRET);
    await providerApi("rubika",env.RUBIKA_BOT_TOKEN,"updateBotEndpoints",{url,type:"ReceiveUpdate"});
    await env.UPDATES.put(markerKey,JSON.stringify({registered_at:new Date().toISOString(),url:markerUrl,backlog_captured:saved?.backlog_captured??updates.length,next_offset_id:saved?.next_offset_id??nextOffset}),{expirationTtl:31536000});
   }
   status.rubika={ok:true,registration_marker_present:true};
  }catch(e){status.rubika={ok:false,error:String(e?.message||e).slice(0,240)};}
 }
 await env.UPDATES.put("provider:webhook-health",JSON.stringify({checked_at:new Date().toISOString(),...status}),{expirationTtl:2592000});
}

async function verifyProviderWebhooks(env){
 const base="https://tesltec-telegram-bridge.ilia-ghasemipor.workers.dev";
 const checks={};
 if(env.BALE_BOT_TOKEN&&env.BALE_WEBHOOK_SECRET){
  try{
   const expected=base+"/bale/webhook/"+encodeURIComponent(env.BALE_WEBHOOK_SECRET);
   const response=await fetch("https://tapi.bale.ai/bot"+encodeURIComponent(env.BALE_BOT_TOKEN)+"/getWebhookInfo");
   const payload=await response.json().catch(()=>({}));
   if(!response.ok||!payload.ok)throw new Error("bale_getWebhookInfo_failed");
   const info=payload.result||{};
   checks.bale={api_reachable:true,webhook_url_matches:info?.url===expected,pending_update_count:Number(info?.pending_update_count||0),last_error_present:!!info?.last_error_message};
  }catch(e){checks.bale={api_reachable:false,error:String(e?.message||e).slice(0,180)};}
 }
 if(env.RUBIKA_BOT_TOKEN&&env.RUBIKA_WEBHOOK_SECRET){
  try{
   const url=base+"/rubika/webhook/"+encodeURIComponent(env.RUBIKA_WEBHOOK_SECRET);
   await providerApi("rubika",env.RUBIKA_BOT_TOKEN,"updateBotEndpoints",{url,type:"ReceiveUpdate"});
   checks.rubika={api_reachable:true,endpoint_registration_accepted:true,delivery_verified:false};
  }catch(e){checks.rubika={api_reachable:false,endpoint_registration_accepted:false,error:String(e?.message||e).slice(0,180),delivery_verified:false};}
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
 await env.UPDATES.put("system:webhook-health",JSON.stringify(status),{expirationTtl:2592000});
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
  try { await ensureTelegramWebhook(env); } catch (e) { console.error("telegram_webhook_reconcile_failed", String(e?.message || e).slice(0,240)); }
  try { await retryPendingTelegramPdfs(env); } catch (e) { console.error("telegram_pdf_retry_failed", String(e?.message || e).slice(0,240)); }
  // Reconcile dedicated provider ingress endpoints without routing provider traffic through this Worker.
  for (const [provider, ingress, registrationToken] of [
   ["bale", env.BALE_INGRESS, env.BALE_BOT_TOKEN],
   ["rubika", env.RUBIKA_INGRESS, env.RUBIKA_BOT_TOKEN]
  ]) {
   try {
    if (!ingress || typeof ingress.fetch !== "function") throw new Error(provider+"_service_binding_missing");
    if (!registrationToken) throw new Error(provider+"_bot_token_missing");
    const response = await ingress.fetch(new Request("https://provider-ingress.internal/register", {method:"POST", headers:{authorization:"Bearer "+registrationToken}}));
    const result = await response.json().catch(()=>({}));
    if (!response.ok || !result.ok) throw new Error(String(result.error || response.status));
   } catch (e) {
    console.error(provider+"_webhook_reconcile_failed", String(e?.message || e).slice(0,200));
   }
  }
 },
 async fetch(request, env, ctx) {
  const url = new URL(request.url);
  const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{"content-type":"application/json; charset=utf-8","cache-control":"no-store"}});
  const authorized=request.headers.get("authorization")==="Bearer "+(env.ADMIN_SECRET||"")&&!!env.ADMIN_SECRET;
  const sign=async value=>{const key=await crypto.subtle.importKey("raw",new TextEncoder().encode(env.ADMIN_SECRET),{name:"HMAC",hash:"SHA-256"},false,["sign"]);return [...new Uint8Array(await crypto.subtle.sign("HMAC",key,new TextEncoder().encode(value)))].map(x=>x.toString(16).padStart(2,"0")).join("")};
  const pdfStatus=async(messageId,value)=>{
   await env.UPDATES.put("pdf-ingest:"+String(messageId),JSON.stringify({...value,updated_at:new Date().toISOString()}),{expirationTtl:2592000});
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
   await env.UPDATES.put("provider-webhook-attempt:"+provider,JSON.stringify({
    provider,received_at:new Date().toISOString(),method:request.method,
    path_segment_present:supplied.length>0,auth_ok:authOk,
    secret_configured:!!expected,content_type:request.headers.get("content-type"),
    content_length:request.headers.get("content-length")
   }),{expirationTtl:2592000});
   if(request.method==="HEAD")return new Response(null,{status:200,headers:{"cache-control":"no-store"}});
   if(request.method!=="POST")return json({ok:false,error:"method_not_allowed"},405);
   console.log("provider_webhook_request",provider,request.method);
   if(!authOk)return json({ok:false},401);
   const diagKey="provider-webhook-last:"+provider;
   const diag={provider,received_at:new Date().toISOString(),content_type:request.headers.get("content-type"),content_length:request.headers.get("content-length")};
   let body;try{body=await request.json()}catch(e){
    diag.processing_status="invalid_json";diag.error=String(e?.message||e).slice(0,160);
    await env.UPDATES.put(diagKey,JSON.stringify(diag),{expirationTtl:2592000});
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
   await env.UPDATES.put(diagKey,JSON.stringify(diag),{expirationTtl:2592000});
   try{
    const result=await providerCapture(provider,body,env);
    diag.processing_status=result.status||"unknown";diag.processing_result=result;
    await env.UPDATES.put(diagKey,JSON.stringify(diag),{expirationTtl:2592000});
    console.log("provider_webhook_processed",provider,diag.processing_status);
    return json({ok:true,provider,result});
   }catch(e){
    diag.processing_status="failed";diag.error=String(e?.message||e).slice(0,240);
    await env.UPDATES.put(diagKey,JSON.stringify(diag),{expirationTtl:2592000});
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
   await env.UPDATES.put("provider-allowed-chat:"+provider+":"+chatId,JSON.stringify({provider,chat_id:chatId,approved_by:"admin",approved_at:new Date().toISOString()}),{expirationTtl:31536000});
   const replay=await providerReprocess(provider,env,chatId);
   return json({ok:true,provider,chat_id:chatId,approved:true,replay});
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
   await env.UPDATES.put("update:"+String(update.update_id??Date.now()).padStart(16,"0"),JSON.stringify(record),{expirationTtl:2592000});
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
   await env.UPDATES.put("telegram-archive-run-last",JSON.stringify(record),{expirationTtl:2592000});
   return json({ok:true,archive_run:record});
  }
  if(url.pathname==="/archive-updates"&&request.method==="GET"){
   if(!await verifyArchiveRunner(request))return json({ok:false,error:"github_oidc_unauthorized"},401);
   try{await ensureTelegramWebhook(env);}catch(error){return json({ok:false,error:"telegram_webhook_reconcile_failed",detail:String(error&&error.message||error).slice(0,240)},502);}
   const list=await env.UPDATES.list({prefix:"update:",limit:1000});
   const items=await Promise.all(list.keys.slice().reverse().map(async k=>JSON.parse(await env.UPDATES.get(k.name))));
   const pending=[];
   for(const item of items){
    const mid=String(item.message?.message_id||"");
    if(!mid||item.message?.chat?.username!=="SiteResourcesilianalif")continue;
    if(await env.UPDATES.get("archive-done:"+mid))continue;
    pending.push(item);
   }
   const limit=Math.min(1000,Math.max(1,Number(url.searchParams.get("limit")||100)));
   return json({ok:true,count:Math.min(pending.length,limit),updates:pending.slice(0,limit)});
  }
  if(url.pathname==="/archive-ack"&&request.method==="POST"){
   if(!await verifyArchiveRunner(request))return json({ok:false,error:"github_oidc_unauthorized"},401);
   let body;try{body=await request.json()}catch{return json({ok:false,error:"invalid_json"},400)}
   const mid=String(body.message_id||"");
   if(!/^\d+$/.test(mid)||body.channel!=="SiteResourcesilianalif")return json({ok:false,error:"invalid_ack_metadata"},400);
   const list=await env.UPDATES.list({prefix:"update:",limit:1000});let trusted=false;
   for(const k of list.keys){const item=JSON.parse(await env.UPDATES.get(k.name));if(String(item.message?.message_id)===mid&&item.message?.chat?.username==="SiteResourcesilianalif"){trusted=true;break}}
   if(!trusted)return json({ok:false,error:"source_message_not_in_allowed_channel"},403);
   await env.UPDATES.put("archive-done:"+mid,JSON.stringify({message_id:mid,acknowledged_at:new Date().toISOString()}),{expirationTtl:7776000});
   return json({ok:true,message_id:mid,acknowledged:true});
  }
  if(url.pathname==="/archive-provider-updates"&&request.method==="GET"){
   if(!await verifyArchiveRunner(request))return json({ok:false,error:"github_oidc_unauthorized"},401);
   const provider=url.searchParams.get("provider")||"";
   if(!["bale","rubika"].includes(provider))return json({ok:false,error:"invalid_provider"},400);
   const cursor=url.searchParams.get("cursor")||undefined;
   const list=await env.UPDATES.list({prefix:"provider-event:"+provider+":",limit:1000,cursor}),updates=[];
   for(const key of list.keys){
    const raw=await env.UPDATES.get(key.name);if(!raw)continue;
    let record;try{record=JSON.parse(raw)}catch{continue}
    const chat=String(record.chat_id||"");
    if(!await env.UPDATES.get("provider-allowed-chat:"+provider+":"+chat))continue;
    const doneKey=["provider-done",provider,chat,String(record.message_id),String(record.file?.id||"no-file")].join(":");
    if(await env.UPDATES.get(doneKey))continue;
    if(!record.file?.id)continue;
    if(Number(record.file.size||0)>20*1024*1024)continue;
    updates.push({provider,chat_id:chat,message_id:String(record.message_id),file_id:String(record.file.id),file_name:record.file.name||null,mime_type:record.file.mime||null,byte_size:Number(record.file.size||0),received_at:record.received_at||null});
   }
   return json({ok:true,provider,updates,next_cursor:list.list_complete?null:(list.cursor||null)});
  }
  if(url.pathname==="/archive-provider-file"&&request.method==="GET"){
   if(!await verifyArchiveRunner(request))return json({ok:false,error:"github_oidc_unauthorized"},401);
   const provider=url.searchParams.get("provider")||"",chatId=url.searchParams.get("chat_id")||"",mid=url.searchParams.get("message_id")||"",fileId=url.searchParams.get("file_id")||"";
   if(!["bale","rubika"].includes(provider)||!chatId||!mid||!fileId)return json({ok:false,error:"provider_file_parameters_required"},400);
   if(!await env.UPDATES.get("provider-allowed-chat:"+provider+":"+chatId))return json({ok:false,error:"provider_chat_not_approved"},403);
   try{
   const eventKey="provider-event:"+provider+":"+encodeURIComponent(chatId)+":"+encodeURIComponent(mid)+":"+encodeURIComponent(fileId);
   const raw=await env.UPDATES.get(eventKey);if(!raw)return json({ok:false,error:"provider_event_not_found"},404);
   let record;try{record=JSON.parse(raw)}catch{return json({ok:false,error:"provider_event_corrupt"},500)}
   const p=providerParts(provider,record.raw);if(!p?.file?.id||String(p.file.id)!==fileId)return json({ok:false,error:"provider_file_mismatch"},403);
   if(Number(p.file.size||0)>20*1024*1024)return json({ok:false,error:"provider_file_exceeds_20_mib",max_bytes:20*1024*1024},413);
   let downloadUrl;
   if(provider==="bale"){
    const meta=await providerApi("bale",env.BALE_BOT_TOKEN,"getFile",{file_id:fileId});
    if(!meta?.file_path)return json({ok:false,error:"bale_file_path_missing"},502);
    const path=String(meta.file_path).replace(/^\/+/, "").split("/").map(encodeURIComponent).join("/");
    downloadUrl="https://tapi.bale.ai/file/bot"+encodeURIComponent(env.BALE_BOT_TOKEN)+"/"+path;
   }else{
    const meta=await providerApi("rubika",env.RUBIKA_BOT_TOKEN,"getFile",{file_id:fileId});
    downloadUrl=meta?.download_url;if(typeof downloadUrl!=="string")return json({ok:false,error:"rubika_download_url_missing"},502);
    const u=new URL(downloadUrl),hosts=JSON.parse(await env.UPDATES.get("provider-download-hosts:rubika")||"[]");
    if(u.protocol!=="https:"||u.username||u.password||(u.port&&u.port!=="443")||!hosts.includes(u.hostname.toLowerCase()))return json({ok:false,error:"rubika_download_host_not_allowed"},403);
   }
   const allowedHosts=provider==="rubika"?JSON.parse(await env.UPDATES.get("provider-download-hosts:rubika")||"[]"):["tapi.bale.ai"];
   let currentUrl=downloadUrl,file=null;
   for(let hop=0;hop<=5;hop++){
    const current=new URL(currentUrl),host=current.hostname.toLowerCase();
    if(current.protocol!=="https:"||current.username||current.password||(current.port&&current.port!=="443"))return json({ok:false,error:"provider_download_redirect_url_not_allowed"},403);
    if(!allowedHosts.includes(host)){
     if(provider==="rubika")await env.UPDATES.put("provider-host-pending:rubika:"+host,JSON.stringify({provider,host,seen_at:new Date().toISOString(),redirect_from:new URL(downloadUrl).hostname}),{expirationTtl:2592000});
     return json({ok:false,error:"provider_download_host_not_allowed",host},403);
    }
    file=await fetch(currentUrl,{redirect:"manual"});
    if(![301,302,303,307,308].includes(file.status))break;
    const location=file.headers.get("location");
    if(!location)return json({ok:false,error:"provider_download_redirect_location_missing"},502);
    if(hop===5)return json({ok:false,error:"provider_download_redirect_limit_exceeded"},502);
    currentUrl=new URL(location,currentUrl).toString();
   }
   if(!file?.ok)return json({ok:false,error:"provider_download_http_"+file?.status},502);
   const declared=Number(file.headers.get("content-length"));
   if(Number.isFinite(declared)&&declared>20*1024*1024)return json({ok:false,error:"provider_download_size_invalid",byte_length:declared},413);
   const reader=file.body?.getReader();let chunks=[],size=0;
   if(reader){
    while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>20*1024*1024){await reader.cancel();return json({ok:false,error:"provider_download_size_invalid",byte_length:size},413)}chunks.push(value)}
   }else{const b=new Uint8Array(await file.arrayBuffer());size=b.byteLength;chunks=[b];}
   if(!size||size>20*1024*1024)return json({ok:false,error:"provider_download_size_invalid",byte_length:size},413);
   const bytes=new Uint8Array(size);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.byteLength;}
   return new Response(bytes,{headers:{"content-type":p.file.mime||file.headers.get("content-type")||"application/octet-stream","content-disposition":"attachment; filename*=UTF-8''"+encodeURIComponent(p.file.name||provider+"-"+mid+".bin"),"cache-control":"no-store","x-content-type-options":"nosniff"}});
   }catch(error){const detail=String(error?.message||error).slice(0,400);console.error("archive_provider_file_failed",provider,mid,detail);return json({ok:false,error:"provider_archive_download_failed",detail},502)}
  }
  if(url.pathname==="/archive-provider-ack"&&request.method==="POST"){
   if(!await verifyArchiveRunner(request))return json({ok:false,error:"github_oidc_unauthorized"},401);
   let body;try{body=await request.json()}catch{return json({ok:false,error:"invalid_json"},400)}
   const provider=String(body.provider||""),chatId=String(body.chat_id||""),mid=String(body.message_id||""),fileId=String(body.file_id||"");
   if(!["bale","rubika"].includes(provider)||!chatId||!mid||!fileId)return json({ok:false,error:"provider_ack_parameters_required"},400);
   if(!await env.UPDATES.get("provider-allowed-chat:"+provider+":"+chatId))return json({ok:false,error:"provider_chat_not_approved"},403);
   const eventKey="provider-event:"+provider+":"+encodeURIComponent(chatId)+":"+encodeURIComponent(mid)+":"+encodeURIComponent(fileId);
   const raw=await env.UPDATES.get(eventKey);if(!raw)return json({ok:false,error:"provider_event_not_found"},404);
   await env.UPDATES.put(["provider-done",provider,chatId,mid,fileId].join(":"),JSON.stringify({status:"success",provider,chat_id:chatId,message_id:mid,file_id:fileId,acknowledged_at:new Date().toISOString(),archive_reader:true}),{expirationTtl:7776000});
   let record={};try{record=JSON.parse(raw)}catch{}
   await env.UPDATES.put(eventKey,JSON.stringify({...record,status:"indexed",processed_at:new Date().toISOString()}),{expirationTtl:2592000});
   return json({ok:true,acknowledged:true,provider,message_id:mid,file_id:fileId});
  }
  if(url.pathname==="/archive-file"&&request.method==="GET"){
   if(!await verifyArchiveRunner(request))return json({ok:false,error:"github_oidc_unauthorized"},401);
   if(!env.TELEGRAM_BOT_TOKEN)return json({ok:false,error:"telegram_bot_unavailable"},503);
   const mid=url.searchParams.get("message_id");if(!mid)return json({ok:false,error:"message_id_required"},400);
   const list=await env.UPDATES.list({prefix:"update:",limit:1000});let record=null;
   const wanted=url.searchParams.get("file_unique_id");
   for(const k of list.keys){const item=JSON.parse(await env.UPDATES.get(k.name));if(String(item.message?.message_id)===mid&&item.message?.chat?.username==="SiteResourcesilianalif"&&(item.message?.media?.length||item.message?.photos?.length||item.message?.document?.file_id)){record=item;break}}
   if(!record)return json({ok:false,error:"channel_media_not_found"},404);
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
    const list=await env.UPDATES.list({prefix:"update:",limit:1000});
    for(const k of list.keys){const item=JSON.parse(await env.UPDATES.get(k.name));if(String(item.message?.message_id)===mid&&item.message?.chat?.username==="SiteResourcesilianalif"){trusted=true;break}}
    if(channel!=="SiteResourcesilianalif")trusted=false;
   }else if(["bale","rubika"].includes(provider)){
    trusted=!!(await env.UPDATES.get("provider-allowed-chat:"+provider+":"+channel));
    const fileId=String(body.source_file_unique_id||"").replace(/^archive:/,"").split(":")[0];
    const events=await env.UPDATES.list({prefix:"provider-event:"+provider+":"+encodeURIComponent(channel)+":"+encodeURIComponent(mid)+":",limit:100});
    if(!events.keys.length)trusted=false;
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
