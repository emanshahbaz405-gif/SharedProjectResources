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

export default {
 async scheduled(controller, env) {
  await ensureTelegramWebhook(env);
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
   const html='<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><title>Tesltec Telegram Bridge</title><main style="font:16px system-ui;max-width:560px;margin:32px auto;padding:20px"><h2>Tesltec Telegram Bridge</h2><p>کلید مدیریتی Cloudflare را وارد کنید.</p><input id="k" type="password" placeholder="ADMIN_SECRET" style="box-sizing:border-box;width:100%;padding:12px"><p><button id="r">بررسی اتصال تلگرام</button> <button id="m">نمایش آخرین تصویر</button></p><pre id="o" style="white-space:pre-wrap;overflow-wrap:anywhere"></pre><p><a id="a" target="_blank" rel="noopener" style="display:none">بازکردن تصویر</a></p><img id="p" style="display:none;max-width:100%;height:auto"></main><script>const k=()=>document.getElementById("k").value,o=document.getElementById("o");document.getElementById("r").onclick=async()=>{o.textContent="در حال بررسی...";try{let r=await fetch("/register",{method:"POST",headers:{Authorization:"Bearer "+k()}});o.textContent=JSON.stringify(await r.json(),null,2)}catch(e){o.textContent=e.message}};document.getElementById("m").onclick=async()=>{o.textContent="در حال جست‌وجو...";try{let r=await fetch("/latest-media",{headers:{Authorization:"Bearer "+k()}}),j=await r.json();o.textContent=JSON.stringify(j,null,2);if(j.media_url){let p=document.getElementById("p"),a=document.getElementById("a");p.src=j.media_url;p.style.display="block";a.href=j.media_url;a.style.display="inline"}}catch(e){o.textContent=e.message}};</script>';
   return new Response(html,{headers:{"content-type":"text/html; charset=utf-8","cache-control":"no-store","content-security-policy":"default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src 'self'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'"}});
  }
  if(url.pathname==="/health"&&request.method==="GET")return json({ok:true,service:"Tesltec Telegram Bridge",image_proxy:true});
  if(url.pathname==="/ingestion-status"&&request.method==="GET"){
   if(!authorized)return json({ok:false,error:"unauthorized"},401);
   const saved=await env.UPDATES.get("system:webhook-health");
   const recent=await env.UPDATES.list({prefix:"update:",limit:1000});
   return json({ok:true,webhook:saved?JSON.parse(saved):null,received_update_records:recent.keys.length});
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
  if(url.pathname==="/archive-mtproto-config"&&request.method==="GET"){
   if(!await verifyArchiveRunner(request))return json({ok:false,error:"github_oidc_unauthorized"},401);
   if(!env.TELEGRAM_BOT_TOKEN||!env.TELEGRAM_API_ID||!env.TELEGRAM_API_HASH)return json({ok:false,error:"telegram_mtproto_credentials_not_configured"},503);
   if(!/^\\d+$/.test(String(env.TELEGRAM_API_ID)))return json({ok:false,error:"telegram_mtproto_api_id_invalid"},503);
   return json({ok:true,api_id:String(env.TELEGRAM_API_ID),api_hash:String(env.TELEGRAM_API_HASH),bot_token:String(env.TELEGRAM_BOT_TOKEN)});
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
   const mid=String(body.source_message_id||"");
   const list=await env.UPDATES.list({prefix:"update:",limit:1000});let trusted=false;
   for(const k of list.keys){const item=JSON.parse(await env.UPDATES.get(k.name));if(String(item.message?.message_id)===mid&&item.message?.chat?.username==="SiteResourcesilianalif"){trusted=true;break}}
   if(!trusted||body.source_channel!=="SiteResourcesilianalif")return json({ok:false,error:"source_message_not_in_allowed_channel"},403);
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
   const j=await r.json();return json({ok:!!j.ok,result:j.ok?"Webhook registered":j.description},j.ok?200:502);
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
