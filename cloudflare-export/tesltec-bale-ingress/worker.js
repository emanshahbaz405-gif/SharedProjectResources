const MAX=20*1024*1024;
const json=(v,s=200)=>new Response(JSON.stringify(v),{status:s,headers:{"content-type":"application/json; charset=utf-8","cache-control":"no-store"}});
const eq=(a,b)=>{const x=new TextEncoder().encode(String(a)),y=new TextEncoder().encode(String(b));let d=x.length^y.length;for(let i=0;i<Math.max(x.length,y.length);i++)d|=(x[i]||0)^(y[i]||0);return d===0};
const canon=v=>String(v||"").toLowerCase().replace(/[^a-z0-9]/g,"");
async function api(env,method,payload={}){
 const p=env.PROVIDER,token=String(env.BOT_TOKEN||"").trim();
 if(!token)throw Error(p+"_bot_token_missing");
 const pathToken=p==="bale"?token:encodeURIComponent(token);
 const base=p==="bale"?"https://tapi.bale.ai/bot"+pathToken+"/":"https://botapi.rubika.ir/v3/"+pathToken+"/";
 const r=await fetch(base+method,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(payload)});
 const j=await r.json().catch(()=>({}));
 if(!r.ok)throw Error(p+"_"+method+"_http_"+r.status);
 if(p==="bale"?!j.ok:j.status!=="OK")throw Error(p+"_"+method+"_failed");
 return p==="bale"?j.result:j.data;
}
function parts(p,raw){
 const u=p==="rubika"?(raw?.update||raw):raw;
 if(p==="bale"){
  const m=u?.channel_post||u?.message;if(!m?.chat||m.message_id==null)return null;
  const f=m.document||m.video||m.audio||m.voice||m.animation||(Array.isArray(m.photo)?[...m.photo].reverse().find(x=>x?.file_id):m.photo)||null;
  return {raw:u,message:m,chat:String(m.chat.id),title:m.chat.title||null,username:m.chat.username||null,id:String(m.message_id),file:f?{id:f.file_id,name:f.file_name||null,mime:f.mime_type||(m.photo?"image/jpeg":null),size:f.file_size||null}:null};
 }
 const m=u?.new_message||raw?.inline_message||u?.inline_message,chat=u?.chat_id??m?.chat_id;
 if(!m||!chat||(u?.type!=="NewMessage"&&!raw?.inline_message&&!u?.inline_message))return null;
 const rawFile=m.file||m.document||m.video||m.audio||m.photo||null;
 const f=Array.isArray(rawFile)?rawFile.at(-1):rawFile;
 return {raw:u,message:m,chat:String(chat),title:null,username:null,id:String(m.message_id||""),file:f?{id:f.file_id||f.fileId||null,name:f.file_name||f.name||(m.photo?"photo-"+(m.message_id||"file")+".jpg":null),mime:f.mime_type||f.mimeType||(m.photo?"image/jpeg":null),size:f.size||f.file_size||f.file_size_bytes||null}:null};
}
async function download(p,env,f){
 let url;
 if(p==="bale"){
  const meta=await api(env,"getFile",{file_id:f.id});if(!meta?.file_path)throw Error("bale_getfile_path_missing");
  url="https://tapi.bale.ai/file/bot"+encodeURIComponent(env.BOT_TOKEN)+"/"+String(meta.file_path).replace(/^\/+/, "").split("/").map(encodeURIComponent).join("/");
 }else{
  const meta=await api(env,"getFile",{file_id:f.id});url=meta?.download_url;
  if(typeof url!=="string")throw Error("rubika_download_url_missing");
  const u=new URL(url),raw=await env.UPDATES.get("provider-download-hosts:rubika"),hosts=raw?JSON.parse(raw):[];
  if(u.protocol!=="https:"||u.username||u.password||(u.port&&u.port!=="443"))throw Error("rubika_download_url_not_allowed");
  if(!hosts.includes(u.hostname.toLowerCase())){
   await env.UPDATES.put("provider-host-pending:rubika:"+u.hostname.toLowerCase(),JSON.stringify({provider:p,host:u.hostname.toLowerCase(),seen_at:new Date().toISOString()}),{expirationTtl:2592000});
   return {pendingHost:u.hostname.toLowerCase()};
  }
 }
 const u=new URL(url);
 if(u.protocol!=="https:"||u.username||u.password||(u.port&&u.port!=="443")||(p==="bale"&&u.hostname!=="tapi.bale.ai"))throw Error("download_url_not_allowed");
 let currentUrl=url,r;
 const allowedHosts=p==="rubika"?JSON.parse(await env.UPDATES.get("provider-download-hosts:rubika")||"[]"):["tapi.bale.ai"];
 for(let hop=0;hop<=5;hop++){
  const current=new URL(currentUrl);
  if(current.protocol!=="https:"||current.username||current.password||(current.port&&current.port!=="443"))throw Error("download_redirect_url_not_allowed");
  const host=current.hostname.toLowerCase();
  if(p==="bale"&&host!=="tapi.bale.ai")throw Error("bale_download_redirect_host_not_allowed");
  if(p==="rubika"&&!allowedHosts.includes(host)){
   await env.UPDATES.put("provider-host-pending:rubika:"+host,JSON.stringify({provider:p,host,seen_at:new Date().toISOString(),redirect_from:new URL(url).hostname}),{expirationTtl:2592000});
   return {pendingHost:host};
  }
  r=await fetch(currentUrl,{redirect:"manual"});
  if(![301,302,303,307,308].includes(r.status))break;
  const location=r.headers.get("location");
  if(!location)throw Error("download_redirect_location_missing");
  if(hop===5)throw Error("download_redirect_limit_exceeded");
  currentUrl=new URL(location,currentUrl).toString();
 }
 if(!r?.ok)throw Error(p+"_download_http_"+r?.status);
 const declared=Number(r.headers.get("content-length"));if(Number.isFinite(declared)&&declared>MAX)throw Error("attachment_too_large");
 const reader=r.body?.getReader();let chunks=[],size=0;
 if(reader){while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>MAX){await reader.cancel();throw Error("attachment_too_large")}chunks.push(value)}}
 else {const b=new Uint8Array(await r.arrayBuffer());size=b.length;chunks=[b];}
 const bytes=new Uint8Array(size);let offset=0;for(const c of chunks){bytes.set(c,offset);offset+=c.length}
 return {bytes};
}
function inlineIndexable(file){
 const mime=String(file?.mime||"").toLowerCase().split(";")[0],name=String(file?.name||"").toLowerCase();
 const ext=name.includes(".")?name.slice(name.lastIndexOf(".")+1):"";
 return mime.startsWith("text/")||["application/json","application/xml","application/yaml","application/x-yaml","application/step","model/step","application/dxf"].includes(mime)||["txt","md","csv","json","xml","yaml","yml","html","htm","ini","cfg","log","step","stp","igs","iges","dxf","patch","diff"].includes(ext);
}
async function ingest(p,env,x){
 const done="provider-done:"+p+":"+x.chat+":"+x.id+":"+(x.file?.id||"no-file");
 if(await env.UPDATES.get(done))return {status:"duplicate"};
 if(!x.file?.id)return {status:"no_file"};
 if(!inlineIndexable(x.file))return {status:"archive_processing_required",mime_type:x.file.mime||null,file_name:x.file.name||null};
 if(Number(x.file.size||0)>MAX)throw Error("attachment_exceeds_20_mib");
 const got=await download(p,env,x.file);if(got.pendingHost)return {status:"download_host_approval_required",host:got.pendingHost};
 const b=got.bytes,mime=String(x.file.mime||"application/octet-stream").toLowerCase().split(";")[0],isPdf=mime==="application/pdf"||String(x.file.name||"").toLowerCase().endsWith(".pdf");
 if(isPdf&&(b.length<5||b[0]!==37||b[1]!==80||b[2]!==68||b[3]!==70||b[4]!==45))throw Error("downloaded_file_not_pdf");
 if(!env.DOCUMENT_API||!env.DOCUMENT_API_SECRET)throw Error("document_api_binding_or_secret_missing");
 const req=new Request("https://document-api.internal/internal/ingest",{method:"POST",headers:{authorization:"Bearer "+env.DOCUMENT_API_SECRET,"content-type":mime,"x-source-provider":p,"x-source-channel":x.chat,"x-source-message-id":x.id,"x-source-file-unique-id":x.file.id,"x-file-name":encodeURIComponent(x.file.name||p+"-attachment")},body:b});
 const response=await env.DOCUMENT_API.fetch(req),raw=await response.text();let result;try{result=JSON.parse(raw)}catch{result={error:raw.slice(0,200)}}
 if(!response.ok||!result.ok)throw Error("document_api_ingest_failed:"+response.status+":"+String(result.error||"unknown").slice(0,160));
 await env.UPDATES.put(done,JSON.stringify({status:"success",provider:p,chat_id:x.chat,message_id:x.id,ingested_at:new Date().toISOString()}),{expirationTtl:7776000});
 return {status:"success",result};
}
async function retryPending(p,env){
 const listed=await env.UPDATES.list({prefix:"provider-event:"+p+":",limit:1000});
 for(const item of listed.keys||[]){
  const record=await env.UPDATES.get(item.name,"json");
  if(!record?.raw||!record.file?.id)continue;
  if(!inlineIndexable(record.file)||!record.chat_id||!(await env.UPDATES.get("provider-allowed-chat:"+p+":"+record.chat_id)))continue;
  if(record.status==="success"||record.result?.status==="success")continue;
  const done="provider-done:"+p+":"+record.chat_id+":"+record.message_id+":"+record.file.id;
  if(await env.UPDATES.get(done))continue;
  const retryKey="provider-retry-count:"+p+":"+encodeURIComponent(item.name);
  const attempts=Number(await env.UPDATES.get(retryKey)||0);
  if(attempts>=6)continue;
  await env.UPDATES.put(retryKey,String(attempts+1),{expirationTtl:2592000});
  try{
   const result=await handle(record.raw,env);
   await env.UPDATES.put("provider-retry-last:"+p,JSON.stringify({provider:p,checked_at:new Date().toISOString(),message_id:record.message_id,file_name:record.file.name,status:result.status,attempt:attempts+1}),{expirationTtl:2592000});
   await env.UPDATES.put("provider-webhook-last:"+p,JSON.stringify({provider:p,received_at:new Date().toISOString(),processing_status:result.status,result,source:"scheduled_retry"}),{expirationTtl:2592000});
   if(result.status==="success"||result.status==="duplicate")await env.UPDATES.delete(retryKey);
  }catch(e){
   const error=String(e?.message||e).slice(0,220);
   const latest=await env.UPDATES.get(item.name,"json")||record;
   await env.UPDATES.put(item.name,JSON.stringify({...latest,status:"failed",error,retry_attempts:attempts+1,updated_at:new Date().toISOString()}),{expirationTtl:2592000});
   await env.UPDATES.put("provider-retry-last:"+p,JSON.stringify({provider:p,checked_at:new Date().toISOString(),message_id:record.message_id,file_name:record.file.name,status:"failed",error,attempt:attempts+1}),{expirationTtl:2592000});
   await env.UPDATES.put("provider-webhook-last:"+p,JSON.stringify({provider:p,received_at:new Date().toISOString(),processing_status:"failed",error,source:"scheduled_retry"}),{expirationTtl:2592000});
  }
 }
}
async function handle(raw,env){
 const p=env.PROVIDER,x=parts(p,raw);if(!x||!x.chat||!x.id)return {status:"ignored_invalid_update"};
 const key="provider-event:"+p+":"+encodeURIComponent(x.chat)+":"+encodeURIComponent(x.id)+":"+encodeURIComponent(x.file?.id||"none");
 const record={provider:p,received_at:new Date().toISOString(),chat_id:x.chat,title:x.title,username:x.username,message_id:x.id,file:x.file,raw};
 await env.UPDATES.put(key,JSON.stringify(record),{expirationTtl:2592000});
 let title=x.title,username=x.username;
 if(!title&&!username&&p==="rubika"){try{const c=await api(env,"getChat",{chat_id:x.chat});title=c?.chat?.title||c?.chat?.name||null;username=c?.chat?.username||null}catch{}}
 const allowKey="provider-allowed-chat:"+p+":"+x.chat;
 if([title,username].some(v=>canon(v)===canon("Site Resources IlianaLift.ir")))await env.UPDATES.put(allowKey,JSON.stringify({provider:p,chat_id:x.chat,approved_by:"verified_channel_identity",approved_at:new Date().toISOString(),title,username}),{expirationTtl:31536000});
 if(!(await env.UPDATES.get(allowKey))){
  await env.UPDATES.put("provider-pending-chat:"+p+":"+x.chat,JSON.stringify({provider:p,chat_id:x.chat,title,username,last_message_id:x.id,seen_at:new Date().toISOString()}),{expirationTtl:2592000});
  return {status:"chat_approval_required",chat_id:x.chat,title,username};
 }
 const result=await ingest(p,env,x);
 await env.UPDATES.put(key,JSON.stringify({...record,status:result.status,result,processed_at:new Date().toISOString()}),{expirationTtl:2592000});
 return result;
}
export default {
 async scheduled(controller,env){
  const p=env.PROVIDER;
  if(!["bale","rubika"].includes(p)||!env.BOT_TOKEN||!env.WEBHOOK_SECRET)throw new Error("provider_registration_secrets_missing");
  await retryPending(p,env);
  const publicBase=p==="bale"?"https://tesltec-bale-ingress.ilia-ghasemipor.workers.dev":"https://tesltec-rubika-ingress.ilia-ghasemipor.workers.dev";
  const webhook=publicBase+"/webhook/"+encodeURIComponent(env.WEBHOOK_SECRET);
  if(p==="bale"){
   await api(env,"setWebhook",{url:webhook});
   const info=await api(env,"getWebhookInfo",{});
   if(info?.url!==webhook)throw Error("bale_webhook_verification_mismatch");
  }else await api(env,"updateBotEndpoints",{url:webhook,type:"ReceiveUpdate"});
  await env.UPDATES.put("provider:webhook:"+p,JSON.stringify({registered_at:new Date().toISOString(),url:publicBase+"/webhook/[secret]"}),{expirationTtl:31536000});
 },
 async fetch(request,env){
 const p=env.PROVIDER,url=new URL(request.url);
 if(!["bale","rubika"].includes(p))return json({ok:false,error:"provider_not_configured"},503);
 if(url.pathname==="/health"&&request.method==="GET")return json({ok:true,service:p+"-ingress",provider:p,ready:!!(env.BOT_TOKEN&&env.WEBHOOK_SECRET&&env.UPDATES&&env.DOCUMENT_API&&env.ADMIN_SECRET)});
 if(url.pathname==="/register"&&request.method==="POST"){
  const auth=request.headers.get("authorization");if((!env.ADMIN_SECRET||auth!=="Bearer "+env.ADMIN_SECRET)&&(!env.DOCUMENT_API_SECRET||auth!=="Bearer "+env.DOCUMENT_API_SECRET)&&(!env.BOT_TOKEN||auth!=="Bearer "+env.BOT_TOKEN))return json({ok:false,error:"unauthorized"},401);
  if(!env.BOT_TOKEN||!env.WEBHOOK_SECRET)return json({ok:false,error:"provider_secrets_missing"},503);
  const publicBase=p==="bale"?"https://tesltec-bale-ingress.ilia-ghasemipor.workers.dev":"https://tesltec-rubika-ingress.ilia-ghasemipor.workers.dev";
  const webhook=publicBase+"/webhook/"+encodeURIComponent(env.WEBHOOK_SECRET);
  if(p==="bale"){
   await api(env,"setWebhook",{url:webhook});
   const info=await api(env,"getWebhookInfo",{});
   if(info?.url!==webhook)throw Error("bale_webhook_verification_mismatch");
  }else await api(env,"updateBotEndpoints",{url:webhook,type:"ReceiveUpdate"});
  await env.UPDATES.put("provider:webhook:"+p,JSON.stringify({registered_at:new Date().toISOString(),url:publicBase+"/webhook/[secret]"}),{expirationTtl:31536000});
  return json({ok:true,provider:p,webhook:url.origin+"/webhook/[redacted]",registered:true});
 }
 if(url.pathname==="/archive-file"&&request.method==="GET"){
  const auth=request.headers.get("authorization");if((!env.ADMIN_SECRET||auth!=="Bearer "+env.ADMIN_SECRET)&&(!env.DOCUMENT_API_SECRET||auth!=="Bearer "+env.DOCUMENT_API_SECRET))return json({ok:false,error:"unauthorized"},401);
  const fileId=url.searchParams.get("file_id")||"",name=url.searchParams.get("file_name")||"provider-attachment.bin",mime=url.searchParams.get("mime_type")||"application/octet-stream",size=Number(url.searchParams.get("byte_size")||0);
  if(!fileId)return json({ok:false,error:"file_id_required"},400);
  if(size>MAX)return json({ok:false,error:"attachment_too_large",max_bytes:MAX},413);
  try{
   const got=await download(p,env,{id:fileId,name,mime,size});
   if(got.pendingHost)return json({ok:false,error:"download_host_approval_required",host:got.pendingHost},403);
   if(!got.bytes?.byteLength||got.bytes.byteLength>MAX)return json({ok:false,error:"attachment_size_invalid",byte_length:got.bytes?.byteLength||0},413);
   return new Response(got.bytes,{headers:{"content-type":mime,"content-disposition":"attachment; filename*=UTF-8''"+encodeURIComponent(name),"cache-control":"no-store","x-content-type-options":"nosniff"}});
  }catch(error){const detail=String(error?.message||error).slice(0,300);console.error(p+"_archive_file_failed",detail);return json({ok:false,error:"provider_download_failed",detail},502)}
 }
 if(url.pathname.startsWith("/webhook/")){
  let supplied;try{supplied=decodeURIComponent(url.pathname.slice("/webhook/".length))}catch{return json({ok:false},401)}
  if(!env.WEBHOOK_SECRET||env.WEBHOOK_SECRET.length<32||supplied.length<32||!eq(supplied,env.WEBHOOK_SECRET))return json({ok:false},401);
  if(request.method==="HEAD")return new Response(null,{status:200,headers:{"cache-control":"no-store"}});
  if(request.method!=="POST")return json({ok:false,error:"method_not_allowed"},405);
  let body;try{body=await request.json()}catch{return json({ok:false,error:"invalid_json"},400)}
  await env.UPDATES.put("provider-webhook-attempt:"+p,JSON.stringify({provider:p,received_at:new Date().toISOString(),method:"POST",auth_ok:true,content_type:request.headers.get("content-type"),content_length:request.headers.get("content-length")}),{expirationTtl:2592000});
  try{const result=await handle(body,env);await env.UPDATES.put("provider-webhook-last:"+p,JSON.stringify({provider:p,received_at:new Date().toISOString(),processing_status:result.status,result}),{expirationTtl:2592000});return json({ok:true,provider:p,result})}
  catch(e){const error=String(e?.message||e).slice(0,220);await env.UPDATES.put("provider-webhook-last:"+p,JSON.stringify({provider:p,received_at:new Date().toISOString(),processing_status:"failed",error}),{expirationTtl:2592000});console.error(p+"_webhook_failed",error);return json({ok:false,error},503)}
 }
 if(url.pathname==="/allow-chat"&&request.method==="POST"){
  if(!env.ADMIN_SECRET||request.headers.get("authorization")!=="Bearer "+env.ADMIN_SECRET)return json({ok:false,error:"unauthorized"},401);
  let b;try{b=await request.json()}catch{return json({ok:false,error:"invalid_json"},400)}
  const chat=String(b.chat_id||"");if(!chat)return json({ok:false,error:"chat_id_required"},400);
  await env.UPDATES.put("provider-allowed-chat:"+p+":"+chat,JSON.stringify({provider:p,chat_id:chat,approved_by:"admin",approved_at:new Date().toISOString()}),{expirationTtl:31536000});
  return json({ok:true,provider:p,chat_id:chat,approved:true});
 }
 if(url.pathname==="/allow-download-host"&&request.method==="POST"&&p==="rubika"){
  if(!env.ADMIN_SECRET||request.headers.get("authorization")!=="Bearer "+env.ADMIN_SECRET)return json({ok:false,error:"unauthorized"},401);
  let b;try{b=await request.json()}catch{return json({ok:false,error:"invalid_json"},400)}
  const host=String(b.host||"").toLowerCase();if(!/^([a-z0-9-]+\.)*[a-z0-9-]+$/.test(host))return json({ok:false,error:"invalid_host"},400);
  const hosts=JSON.parse(await env.UPDATES.get("provider-download-hosts:rubika")||"[]");if(!hosts.includes(host))hosts.push(host);
  await env.UPDATES.put("provider-download-hosts:rubika",JSON.stringify(hosts),{expirationTtl:31536000});
  return json({ok:true,provider:p,allowed_host:host});
 }
 if(url.pathname==="/status"&&request.method==="GET"){
  if(!env.ADMIN_SECRET||request.headers.get("authorization")!=="Bearer "+env.ADMIN_SECRET)return json({ok:false,error:"unauthorized"},401);
  const last=await env.UPDATES.get("provider-webhook-last:"+p),health=await env.UPDATES.get("provider:webhook:"+p);
  return json({ok:true,provider:p,webhook:health?JSON.parse(health):null,last_event:last?JSON.parse(last):null});
 }
 return json({ok:false,error:"not_found"},404);
}};