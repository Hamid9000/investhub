
// The public webhook is authenticated by Telegram's secret header.
// All website requests must have a valid Supabase user JWT.
const BASE = Deno.env.get("SUPABASE_URL") ?? "";
const SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const BOT = Deno.env.get("TELEGRAM_BOT_TOKEN") ?? "";
const ADMIN = (Deno.env.get("TELEGRAM_ADMIN_EMAIL") ?? "").trim().toLowerCase();
const USERNAME = "InvestHubHamid_bot";
const ORIGIN = "https://hamid9000.github.io";
const HOOK = BASE + "/functions/v1/investhub-telegram";
const cors = {
  "Access-Control-Allow-Origin": ORIGIN,
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Cache-Control": "no-store",
  "Content-Type": "application/json",
};
const response = (body: unknown, status=200) => new Response(JSON.stringify(body),{status,headers:cors});
const hash = async (value: string) => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(value)))).map(b=>b.toString(16).padStart(2,"0")).join("");
async function webhookSecret(){return hash("investhub-telegram-webhook-v1:"+BOT);}
function equals(a: string,b: string){if(a.length!==b.length)return false;let diff=0;for(let i=0;i<a.length;i++)diff|=a.charCodeAt(i)^b.charCodeAt(i);return diff===0;}
function userQuery(userId: string){return "user_id=eq."+encodeURIComponent(userId);}
async function db(path: string, method="GET", body?: unknown, prefer?: string){
  const headers:Record<string,string>={apikey:SERVICE,Authorization:"Bearer "+SERVICE,"Content-Type":"application/json"};
  if(prefer)headers.Prefer=prefer;
  const res=await fetch(BASE+"/rest/v1/"+path,{method,headers,body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(10000)});
  if(!res.ok)throw Error("Database request failed");
  const raw=await res.text();
  return raw?JSON.parse(raw):null;
}
async function getUser(req:Request){
  const auth=req.headers.get("authorization")??"";
  if(!auth.startsWith("Bearer "))return null;
  const res=await fetch(BASE+"/auth/v1/user",{headers:{apikey:SERVICE,Authorization:auth},signal:AbortSignal.timeout(10000)});
  if(!res.ok)return null;
  return await res.json();
}
async function tg(method:string,data:unknown={}){
  const res=await fetch("https://api.telegram.org/bot"+BOT+"/"+method,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(data),signal:AbortSignal.timeout(10000)});
  const payload=await res.json();
  if(!res.ok||!payload.ok)throw Error("Telegram request failed");
  return payload.result;
}
async function chatFor(userId:string){
  const rows=await db("investhub_telegram_chats?select=chat_id,linked_at&"+userQuery(userId));
  return rows?.[0]??null;
}
const price=(n:unknown)=>"₹"+Number(n).toLocaleString("en-IN",{minimumFractionDigits:2,maximumFractionDigits:4});
const time=(n:unknown)=>new Intl.DateTimeFormat("en-IN",{timeZone:"Asia/Kolkata",dateStyle:"medium",timeStyle:"short"}).format(new Date(String(n)))+" IST";
function message(kind:string,p:any){
  if(kind==="ALERT25"||kind==="ALERT50"){
    return ["🔔 "+p.level+"% PRICE LEVEL REACHED — "+p.strategy,"","Company: "+(p.company||p.symbol),"Symbol: "+p.exchange+":"+p.symbol,"Initial Buy Price: "+price(p.base_price),"Target Price: "+price(p.target_price),"Alert Price: "+price(p.alert_price),"Alert Date & Time: "+time(p.at),"Quote source: "+(p.quote_source||"recorded"),"Round "+p.round+" · Record additional purchase manually","InvestHub · No broker order placed"].join("\n");
  }
  const buy=Number(p.buy_price),sell=Number(p.sell_price),qty=Number(p.qty),isBuy=kind==="BUY"||kind==="BUY25"||kind==="BUY50";
  const lines=[
    (isBuy?(p.round?"🟢 ROUND "+p.round+" BUY":"🟢 BUY"):"🔴 SELL")+" — "+p.strategy,
    "",
    "Company: "+(p.company||p.symbol),
    "Symbol: "+p.exchange+":"+p.symbol,
    (isBuy?"Buy Price: ":"Average Buy Price: ")+price(buy),
    ...(isBuy?[]:["Sell Price: "+price(sell)]),
    "Quantity: "+qty+" shares",
    (isBuy?"Investment: ":"Sell Amount: ")+price(qty*(isBuy?buy:sell)),
    ...(isBuy?[]:["P&L: "+price((sell-buy)*qty)+" ("+((sell-buy)/buy*100).toFixed(2)+"%)"]),
    "Date & Time: "+time(p.at),
    "Quote source: "+(p.quote_source||"recorded"),
    "Paper portfolio · InvestHub"
  ];return lines.join("\n");
}
async function flush(userId:string){
  const first=await chatFor(userId);if(!first)return {sent:0,pending:0};
  const rows=await db("rpc/investhub_telegram_claim","POST",{p_user:userId})??[];
  let sent=0,failed=0;
  for(const row of rows){
    try{
      const now=await chatFor(userId);
      if(!now||now.chat_id!==first.chat_id||now.linked_at!==first.linked_at){failed++;continue;}
      await tg("sendMessage",{chat_id:now.chat_id,text:message(row.kind,row.payload)});
      await db("investhub_telegram_outbox?id=eq."+row.id+"&"+userQuery(userId),"PATCH",{delivered_at:new Date().toISOString(),last_error:null});
      sent++;
    }catch(_){
      failed++;
      await db("investhub_telegram_outbox?id=eq."+row.id+"&"+userQuery(userId),"PATCH",{last_error:"Delivery unsuccessful; retry when eligible."}).catch(()=>{});
    }
  }
  return {sent,failed};
}
async function webhook(req:Request){
  if(!BOT||!equals(req.headers.get("x-telegram-bot-api-secret-token")??"",await webhookSecret()))return response({error:"Unauthorized webhook"},401);
  const update=await req.json(),m=update.message;
  if(!m||m.chat?.type!=="private"||!/^\d{1,20}$/.test(String(m.chat.id)))return response({ok:true});
  const chat=String(m.chat.id),text=String(m.text??"").trim();
  const match=text.match(/^\/start(?:@\w+)?\s+([a-f0-9-]{36})$/i);
  if(match){
    const valid=await db("rpc/investhub_telegram_use_link","POST",{p_hash:await hash(match[1]),p_chat:chat});
    await tg("sendMessage",{chat_id:chat,text:valid?"✅ InvestHub Telegram linked. Your new paper BUY/SELL and 25%/50% price-level alerts will appear here. Use /stop to disconnect.":"This link is invalid, expired or already used. Open InvestHub → Notifications → Connect Telegram again."});
  }else if(/^\/stop(?:@\w+)?$/i.test(text)){
    await db("investhub_telegram_chats?chat_id=eq."+chat,"DELETE");
    await tg("sendMessage",{chat_id:chat,text:"InvestHub Telegram alerts disconnected. Reconnect from the website if needed."});
  }else if(/^\/start(?:@\w+)?$/i.test(text)||/^\/help(?:@\w+)?$/i.test(text)){
    await tg("sendMessage",{chat_id:chat,text:"Open https://hamid9000.github.io/investhub/ and use Chart of the Week → Notifications → Connect Telegram to pair your account. Use /stop to disconnect."});
  }
  return response({ok:true});
}
Deno.serve(async req=>{
  try{
    if(req.method==="OPTIONS")return new Response(null,{status:204,headers:cors});
    if(req.method!=="POST")return response({error:"Method not allowed"},405);
    if(!BASE||!SERVICE)return response({error:"Server configuration unavailable"},503);
    if(req.headers.has("x-telegram-bot-api-secret-token"))return await webhook(req);
    if(req.headers.get("origin") && req.headers.get("origin")!==ORIGIN)return response({error:"Origin not allowed"},403);
    const user=await getUser(req);
    if(!user?.id)return response({error:"Sign in required"},401);
    const {action}=await req.json();
    const isAdmin=!!ADMIN&&!!user.email_confirmed_at&&String(user.email??"").toLowerCase()===ADMIN;
    if(action==="status"){
      const chat=await chatFor(user.id);
      return response({configured:!!BOT&&!!ADMIN,connected:!!chat,admin:isAdmin,username:USERNAME});
    }
    if(!BOT||!ADMIN)return response({error:"Bot secrets are not configured"},503);
    if(action==="setup"){
      if(!isAdmin)return response({error:"Only the configured owner may activate the bot"},403);
      const bot=await tg("getMe");
      if(String(bot.username??"").toLowerCase()!==USERNAME.toLowerCase())return response({error:"Token does not belong to the InvestHub bot"},400);
      const old=await tg("getWebhookInfo");
      if(old.url&&old.url!==HOOK)return response({error:"Bot already has a different webhook; remove it before activation"},409);
      await tg("setWebhook",{url:HOOK,secret_token:await webhookSecret(),allowed_updates:["message"]});
      const checked=await tg("getWebhookInfo");
      return response({active:checked.url===HOOK,username:USERNAME});
    }
    if(action==="link"){
      if(await chatFor(user.id))return response({error:"Telegram already connected; disconnect first"},409);
      const hook=await tg("getWebhookInfo");
      if(hook.url!==HOOK)return response({error:"Bot webhook is not activated by the owner yet"},409);
      const old=await db("investhub_telegram_links?select=created_at&"+userQuery(user.id));
      if(old?.[0]&&Date.now()-Date.parse(old[0].created_at)<10000)return response({error:"Wait ten seconds before creating another pairing link"},429);
      const token=crypto.randomUUID(),now=new Date().toISOString();
      await db("investhub_telegram_links?on_conflict=user_id","POST",{user_id:user.id,token_hash:await hash(token),created_at:now,expires_at:new Date(Date.now()+5*60000).toISOString()},"resolution=merge-duplicates,return=minimal");
      return response({url:"https://t.me/"+USERNAME+"?start="+token,expiresIn:300});
    }
    if(action==="disconnect"){
      await db("investhub_telegram_chats?"+userQuery(user.id),"DELETE");
      await db("investhub_telegram_links?"+userQuery(user.id),"DELETE");
      return response({connected:false});
    }
    if(action==="flush")return response(await flush(user.id));
    return response({error:"Unknown action"},400);
  }catch(_){return response({error:"Telegram connection could not complete. Check bot settings and retry."},500);}
});
