import { initializeAuth, LOGIN_URL } from "./auth-client.js";

const client = initializeAuth();
const $ = id => document.getElementById(id);
const defaults = { slot: 1, name: "Chart of the Week", total_capital: 1000000, lot_size: 5000, alert_percent: 25 };
const money = n => n == null ? "—" : "₹" + Number(n).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const num = n => n == null ? "—" : Number(n).toLocaleString("en-IN", { maximumFractionDigits: 4 });
const pct = n => n == null ? "—" : (n >= 0 ? "+" : "") + n.toFixed(2) + "%";
const date = n => n ? new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", day: "2-digit", month: "2-digit", year: "2-digit" }).format(new Date(n)) : "—";
const dateTime = n => n ? new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" }).format(new Date(n)) + " IST" : "—";
const todayIST = () => new Intl.DateTimeFormat("en-CA", {timeZone:"Asia/Kolkata", year:"numeric", month:"2-digit",day:"2-digit"}).format(new Date());
const localIST = () => new Date(Date.now() + 330 * 60000).toISOString().slice(0,16);
const statusOf = r => r.sell_at ? "sold" : r.buy_at ? "active" : "pending";
const roundQty = (r,n) => Number(r["round"+n+"_qty"]||0);
const roundCost = (r,n) => Number(r["round"+n+"_buy_price"]||0)*roundQty(r,n);
const totalQty = r => Number(r.qty||0)+roundQty(r,2)+roundQty(r,3);
const cost = r => r.buy_price == null ? 0 : Number(r.buy_price)*Number(r.qty)+roundCost(r,2)+roundCost(r,3);
const average = r => totalQty(r)>0?cost(r)/totalQty(r):null;
const result = r => {
  const closing = r.sell_price ?? r.current_price;
  return r.buy_price == null || closing == null ? null : Number(closing)*totalQty(r)-cost(r);
};
const performance = r => result(r) == null||!cost(r) ? null : result(r) / cost(r) * 100;
const baseReturn = r => r.buy_price&&r.current_price!=null?(Number(r.current_price)/Number(r.buy_price)-1)*100:null;
const reached = (r,n) => !!r["round"+n+"_alert_at"];
const boughtRound = (r,n) => !!r["round"+n+"_buy_at"];
const signed = n => n == null ? "" : n >= 0 ? "positive" : "negative";
let user, positions = [], config = { ...defaults }, sort = { key: "buy_at", dir: 1 }, priceTarget, sellTarget, preview = [], working = false;

function notice(message, type = "ok") {
  $("message").hidden = !message;
  $("message").className = "notice " + type;
  $("message").textContent = message;
}
function fail(error) { notice(error?.message || "Could not save. Please try again.", "err"); }
async function run(action) {
  if (working) return;
  working = true;
  try { await action(); } catch (error) { fail(error); }
  finally { working = false; }
}
const node = (tag, text = "", cls = "") => {
  const el = document.createElement(tag);
  el.textContent = text;
  if (cls) el.className = cls;
  return el;
};
function button(text, cls, onClick) {
  const el = node("button", text, "btn small " + cls);
  el.type = "button";
  el.addEventListener("click", onClick);
  return el;
}

async function load() {
  const {data, error} = await client.from("investhub_strategy_settings").select("name,total_capital,lot_size,alert_percent").eq("user_id",user.id).eq("slot",1).maybeSingle();
  if (error) throw error;
  config = { ...defaults, ...data };
  const all = [];
  for(let offset=0; ;offset+=500) {
    const {data: page, error: problem} = await client.from("investhub_weekly_positions").select("*").eq("user_id",user.id).order("created_at").order("id").range(offset,offset+499);
    if(problem) throw problem;
    all.push(...page);
    if(page.length<500) break;
  }
  positions = all;
  render();
}
function totals() {
  const bought=positions.filter(r=>r.buy_at);
  const invested=bought.filter(r=>!r.sell_at).reduce((a,r)=>a+cost(r),0);
  const realized=bought.filter(r=>r.sell_at).reduce((a,r)=>a+result(r),0);
  const known=bought.reduce((a,r)=>a+(result(r)??0),0);
  const base=bought.reduce((a,r)=>a+cost(r),0);
  const missing=bought.filter(r=>result(r)==null).length;
  return {invested,realized,known,base,missing,available:Number(config.total_capital)-invested+realized};
}
function showTotals() {
  const t=totals();
  $("capital").textContent=money(config.total_capital);
  $("invested").textContent=money(t.invested);
  $("available").textContent=money(t.available);
  $("pnl").textContent=money(t.known);
  $("pnl").className=signed(t.known);
  $("return").textContent=t.base?pct(t.known/t.base*100):"—";
  $("return").className=signed(t.known);
  $("pnl-note").textContent=t.missing ? t.missing+" position(s) missing quote; P&L partial" : "Realized + known unrealized";
}
const cols=[
  ["Sr. No.","row"],["Stock Name","company"],["Symbol","symbol"],["Exchange","exchange"],
  ["Buy Date","buy_at"],["Avg. Buy Price","buy_price"],["Sell Date","sell_at"],["Sell Price","sell_price"],
  ["Qty","qty"],["Amount","cost"],["Current Price","current_price"],
  ["Profit / Loss","pnl"],["Return %","return"],["Status","status"],["Action",null]
];
function sortValue(r,key) {
  if(key==="cost")return cost(r);
  if(key==="qty")return totalQty(r);
  if(key==="buy_price")return average(r);
  if(key==="pnl")return result(r);
  if(key==="return")return performance(r);
  if(key==="status")return statusOf(r);
  if(key==="row")return r.created_at;
  if(["buy_price","sell_price","qty","current_price"].includes(key))return r[key]==null?null:Number(r[key]);
  return r[key]??null;
}
function filtered() {
  const q=$("search").value.trim().toLowerCase(),f=$("filter").value,from=$("from").value,to=$("to").value;
  return positions.filter(r=>{
    if(q && ![r.company,r.symbol,r.exchange].some(v=>v.toLowerCase().includes(q)))return false;
    if(["active","sold","pending"].includes(f) && statusOf(r)!==f)return false;
    if(f==="profit" && !(result(r)>0))return false;
    if(f==="loss" && !(result(r)<0))return false;
    if(f==="alert" && !(statusOf(r)==="active" && (reached(r,2)||reached(r,3))))return false;
    const d=r.buy_at ? new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Kolkata",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date(r.buy_at)):"";
    if((from && (!d || d<from)) || (to && (!d || d>to)))return false;
    return true;
  }).sort((a,b)=>{
    const x=sortValue(a,sort.key),y=sortValue(b,sort.key);
    if(x==null)return y==null?0:1;
    if(y==null)return -1;
    return sort.dir*(typeof x==="number"?x-y:String(x).localeCompare(String(y),undefined,{numeric:true}));
  });
}
function renderRows() {
  $("head").replaceChildren();
  for(const [label,key] of cols){
    const th=node("th");
    if(key){
      const b=node("button",label+(sort.key===key?(sort.dir===1?" ↑":" ↓"):" ↕"));
      b.type="button";
      th.setAttribute("aria-sort",sort.key===key?(sort.dir===1?"ascending":"descending"):"none");
      b.onclick=()=>{sort={key,dir:sort.key===key?-sort.dir:1};renderRows()};
      th.append(b);
    }else th.textContent=label;
    $("head").append(th);
  }
  const body=$("rows"); body.replaceChildren();
  const list=filtered();
  if(!list.length){const tr=node("tr"),td=node("td","No stocks to display. Add a symbol or import your portfolio.","empty");td.colSpan=cols.length;tr.append(td);body.append(tr);}
  list.forEach((r,i)=>{
    const tr=node("tr"), p=result(r), perf=performance(r), state=statusOf(r);
    const values=[i+1,r.company||"Name pending",r.symbol,r.exchange,date(r.buy_at),num(average(r)),date(r.sell_at),num(r.sell_price),r.buy_at?totalQty(r):"—",r.buy_at?money(cost(r)):"—",num(r.current_price),money(p),pct(perf)];
    values.forEach((v,j)=>{const td=node("td",String(v),j===2?"symbol":[5,7,8,9,10,11,12].includes(j)?"num "+([11,12].includes(j)?signed(p):""):"");if(j===10&&r.quote_at){td.title=dateTime(r.quote_at)+" ("+r.quote_source+")";td.classList.add("quote-meta");}tr.append(td);});
    const st=node("td");st.append(node("span",state==="pending"?"Pending Price":state==="active"?"Active":"Sold","status-pill "+state));tr.append(st);
    const action=node("td");
    if(state==="pending")action.append(button("Record Buy Price","",()=>openPrice(r)));
    if(state==="active"){
      action.append(button("Price","",()=>openPrice(r)),document.createTextNode(" "),button("Sell","danger",()=>openSell(r)));
    }
    if(state==="sold")action.textContent="Closed";
    tr.append(action);body.append(tr);
  });
  $("count").textContent=list.length+" of "+positions.length+" stocks";
}
function renderLevels(){
  const root=$("levels"),head=$("levels-head");
  root.replaceChildren();head.replaceChildren();
  const group=node("tr","","group");
  for(const [name,span,style] of [["Initial Investment",9,""],["Round 2 — +25%",8,"r2"],["Round 3 — +50%",8,"r3"]]){
    const th=node("th",name,style);th.colSpan=span;group.append(th);
  }
  head.append(group);
  const headings=node("tr");
  const names=["Sr. No.","Stock Name","Symbol","Exchange","Buy Date","Initial Buy","CMP","Base Return %","Initial Amount"];
  const roundNames=["Target Price","Alert Price","Alert Date","Buy Price","Buy Date","Qty","Amount","Action"];
  [...names,...roundNames,...roundNames].forEach((name,i)=>headings.append(node("th",name,i===9?"r2-start":i===17?"r3-start":"")));
  head.append(headings);
  const q=$("level-search").value.trim().toLowerCase();
  const list=positions.filter(r=>statusOf(r)==="active"&&(!q||[r.company,r.symbol,r.exchange].some(v=>String(v).toLowerCase().includes(q))));
  if(!list.length){const tr=node("tr"),td=node("td","No active stocks. Record an initial buy in Portfolio first.","empty table-empty");td.colSpan=25;tr.append(td);root.append(tr);}
  list.forEach((r,i)=>{
    const tr=node("tr");
    [i+1,r.company||r.symbol,r.symbol,r.exchange,date(r.buy_at),money(r.buy_price),money(r.current_price),pct(baseReturn(r)),money(Number(r.qty)*Number(r.buy_price))].forEach((v,j)=>{
      const td=node("td",String(v),j===7?signed(baseReturn(r)):"");if(j===6&&r.quote_at){td.title=dateTime(r.quote_at)+" ("+r.quote_source+")";td.classList.add("quote-meta");}tr.append(td);
    });
    for(const n of [2,3]){
      const prefix="round"+n+"_",level=n===2?25:50,hit=reached(r,n),done=boughtRound(r,n);
      const values=[money(Number(r.buy_price)*(1+level/100)),money(r[prefix+"alert_price"]),date(r[prefix+"alert_at"]),money(r[prefix+"buy_price"]),date(r[prefix+"buy_at"]),r[prefix+"qty"]??"—",done?money(roundCost(r,n)):"—"];
      values.forEach((v,j)=>{const td=node("td",String(v),j===0?(n===2?"r2-start":"r3-start"):j===1&&hit?"level-reached":"");if(j===2&&hit)td.title=dateTime(r[prefix+"alert_at"]);if(j===4&&done)td.title=dateTime(r[prefix+"buy_at"]);tr.append(td);});
      const td=node("td");
      if(done)td.append(node("span","Bought","status-pill active"));
      else if(hit)td.append(button("+ Buy","primary",()=>openRound(r,n)));
      else td.append(node("span","Waiting","level-waiting"));
      tr.append(td);
    }
    root.append(tr);
  });
  $("levels-count").textContent=list.length+" active stock(s)";
}
$("level-search").addEventListener("input",renderLevels);
let roundTarget,roundNumber;
function updateRoundAmount(){
  const price=Number($("round-price").value),qty=Number($("round-qty").value);
  $("round-amount").value=price>0&&qty>0?money(price*qty):"—";
}
$("round-price").addEventListener("input",()=>{const p=Number($("round-price").value);$("round-qty").value=p>0?Math.floor(Number(config.lot_size)/p):"";updateRoundAmount();});
$("round-qty").addEventListener("input",updateRoundAmount);
function openRound(r,n){
  roundTarget=r;roundNumber=n;
  const level=n===2?25:50;
  $("round-heading").textContent="Round "+n+" Additional Buy — "+r.symbol;
  $("round-info").textContent=(r.company||r.symbol)+" · +"+level+"% alert at "+money(r["round"+n+"_alert_price"])+" on "+dateTime(r["round"+n+"_alert_at"]);
  $("round-price").value=r.current_price??"";
  $("round-time").value=localIST();
  $("round-qty").value=r.current_price?Math.floor(Number(config.lot_size)/Number(r.current_price)):"";
  $("round-note").textContent="Default lot size: "+money(config.lot_size)+". Edit actual price, date and quantity to match your broker trade. Available capital: "+money(totals().available)+". No broker order is placed.";
  updateRoundAmount();$("round-dialog").showModal();
}
$("round-form").onsubmit=e=>{e.preventDefault();run(async()=>{
  const r=roundTarget,n=roundNumber,pre="round"+n+"_",price=validPrice($("round-price").value,"Buy Price"),qty=Number($("round-qty").value),at=new Date($("round-time").value+"+05:30").toISOString();
  if(!Number.isInteger(qty)||qty<1||qty>2147483647)throw Error("Quantity must be a positive whole number.");
  if(Date.parse(at)>Date.now()+60000||Date.parse(at)<Date.parse(r[pre+"alert_at"]))throw Error("Buy date must be on or after the alert and cannot be in the future.");
  if(price*qty>totals().available+0.0001)throw Error("Not enough available capital.");
  const patch={[pre+"buy_price"]:price,[pre+"qty"]:qty,[pre+"buy_at"]:at};
  const {data,error}=await client.from("investhub_weekly_positions").update(patch).eq("user_id",user.id).eq("id",r.id).is("sell_at",null).is(pre+"buy_at",null).select("id");
  if(error)throw error;if(data.length!==1)throw Error("Position changed. Refresh and retry.");
  $("round-dialog").close();await load();notice("Round "+n+" additional buy saved. Portfolio totals updated.");flushTelegram();
});};

function render(){
  $("strategy-name").textContent=config.name; $("crumb-name").textContent=config.name;
  showTotals();renderRows();renderLevels();
}
for(const id of ["search","filter","from","to"])$(id).addEventListener("input",renderRows);
$("portfolio-tab").onclick=() => switchTab(false);
$("levels-tab").onclick=() => switchTab(true);
function switchTab(levels){$("portfolio-view").hidden=levels;$("levels-view").hidden=!levels;$("portfolio-tab").setAttribute("aria-selected",String(!levels));$("levels-tab").setAttribute("aria-selected",String(levels));}
document.querySelectorAll("[data-close]").forEach(b=>b.onclick=()=>b.closest("dialog").close());

function symbol(raw,exchange="NSE"){
  const value=String(raw??"").trim().toUpperCase();
  const m=value.match(/^(?:(NSE|BSE|BOM):)?([A-Z0-9][A-Z0-9&._-]{0,24})$/);
  if(!m)throw Error("Invalid stock symbol: "+value);
  return {exchange:m[1]==="BOM"?"BSE":m[1]||exchange,symbol:m[2]};
}
function validPrice(value,field="Price"){
  const n=Number(String(value).replace(/[₹,\s]/g,""));
  if(!Number.isFinite(n)||n<=0||n>=1e10)throw Error(field+" must be a valid positive number.");
  return n;
}
$("add-form").onsubmit=e=>{e.preventDefault();run(async()=>{
  const s=symbol($("symbol").value,$("exchange").value);
  if(positions.some(r=>statusOf(r)==="pending"&&r.symbol===s.symbol&&r.exchange===s.exchange))throw Error("This symbol is already waiting for a price.");
  const {error}=await client.from("investhub_weekly_positions").insert({...s,user_id:user.id});
  if(error)throw error;
  $("symbol").value="";await load();notice(s.symbol+" added. Waiting for market price; use Record Buy Price to enter a verified quote manually.");
});};

function openSettings(){
  $("set-name").value=config.name;$("set-capital").value=config.total_capital;$("set-lot").value=config.lot_size;$("set-alert").value="+25% and +50%";
  $("settings-dialog").showModal();
}
$("settings").onclick=openSettings;$("levels-settings").onclick=openSettings;
$("settings-form").onsubmit=e=>{e.preventDefault();run(async()=>{
  const next={ user_id:user.id,slot:1,name:$("set-name").value.trim(),total_capital:Number($("set-capital").value),lot_size:Number($("set-lot").value),alert_percent:25};
  if(!next.name||next.lot_size<=0||next.total_capital<0||next.alert_percent<=0)throw Error("Check your settings.");
  const {error}=await client.from("investhub_strategy_settings").upsert(next,{onConflict:"user_id,slot"});
  if(error)throw error;
  $("settings-dialog").close();await load();notice("Strategy settings saved.");
});};

function openPrice(r){
  priceTarget=r;$("price-heading").textContent=(r.buy_at?"Update Recorded Quote":"Record Buy Price")+" — "+r.symbol;
  $("price-note").textContent=r.buy_at?"Enter an independently verified market quote.":"The purchase is recorded now using this entered quote and the configured lot size.";
  $("price-company").value=r.company;$("price-value").value="";$("price-time").value=localIST();
  $("price-submit").textContent=r.buy_at?"Save Quote":"Record Paper Buy";
  $("price-info").textContent="Manual price; market feed is not connected. Lot size: "+money(config.lot_size);
  $("price-dialog").showModal();
}
$("price-form").onsubmit=e=>{e.preventDefault();run(async()=>{
  const r=priceTarget, price=validPrice($("price-value").value),company=$("price-company").value.trim();
  const qt=new Date($("price-time").value+"+05:30").toISOString(), now=new Date().toISOString();
  if(new Date(qt).getTime()>Date.now()+60000)throw Error("Price timestamp cannot be in the future.");
  if(!company)throw Error("Company name required until the symbol lookup is connected.");
  const patch={company,current_price:price,quote_at:qt,quote_source:"manual"};
  if(!r.buy_at){
    const qty=Math.floor(Number(config.lot_size)/price);
    if(qty<=0)throw Error("Lot size is smaller than the share price.");
    if(qty>2147483647)throw Error("Quantity exceeds supported limit.");
    if(qty*price>totals().available+0.0001)throw Error("Not enough available capital.");
    Object.assign(patch,{buy_at:now,buy_price:price,qty});
  }
  let update=client.from("investhub_weekly_positions").update(patch).eq("id",r.id).eq("user_id",user.id).is("sell_at",null);
  if(!r.buy_at)update=update.is("buy_at",null);
  const {data,error}=await update.select("id");
  if(error)throw error;if(data.length!==1)throw Error("Position changed. Refresh and retry.");
  $("price-dialog").close();await load();notice(r.buy_at?"Quote saved.":"Paper buy recorded. See Notifications for transaction details.");
  flushTelegram();
});};

function openSell(r){
  if(r.current_price==null){notice("No price available. Record a verified current quote first.","err");return;}
  sellTarget=r;
  $("sell-info").textContent=r.company+" ("+r.exchange+":"+r.symbol+") · "+totalQty(r)+" shares at "+money(r.current_price)+" · Quote "+dateTime(r.quote_at)+" ("+r.quote_source+") · P&L "+money(result(r));
  $("sell-dialog").showModal();
}
$("sell-form").onsubmit=e=>{e.preventDefault();run(async()=>{
  const r=sellTarget;
  const {data,error}=await client.from("investhub_weekly_positions").update({sell_at:new Date().toISOString(),sell_price:r.current_price}).eq("id",r.id).eq("user_id",user.id).is("sell_at",null).eq("current_price",r.current_price).eq("quote_at",r.quote_at).select("id");
  if(error)throw error;if(data.length!==1)throw Error("Price or position changed; refresh and review again.");
  $("sell-dialog").close();await load();notice("Paper sell recorded. Sell price, date and final P&L saved.");
  flushTelegram();
});};

function showEvents(){
  const events=[];
  positions.filter(r=>r.buy_at).forEach(r=>{
    events.push({at:r.buy_at,type:"BUY",r,price:r.buy_price,qty:r.qty,total:Number(r.qty)*Number(r.buy_price)});
    for(const n of [2,3]){
      const p="round"+n+"_",level=n===2?25:50;
      if(reached(r,n))events.push({at:r[p+"alert_at"],type:"ALERT "+level+"%",r,price:r[p+"alert_price"],target:Number(r.buy_price)*(1+level/100),alert:true});
      if(boughtRound(r,n))events.push({at:r[p+"buy_at"],type:"ROUND "+n+" BUY",r,price:r[p+"buy_price"],qty:r[p+"qty"],total:roundCost(r,n)});
    }
    if(r.sell_at)events.push({at:r.sell_at,type:"SELL",r,price:r.sell_price,qty:totalQty(r),total:totalQty(r)*Number(r.sell_price)});
  });
  events.sort((a,b)=>b.at.localeCompare(a.at));$("events").replaceChildren();
  if(!events.length)$("events").append(node("p","No transactions yet.","quiet"));
  events.slice(0,100).forEach(e=>{
    const box=node("div","","event"),r=e.r;
    box.append(node("strong",e.type+" · "+(r.company||r.symbol),e.type==="SELL"?"negative":"positive"),node("p",r.exchange+":"+r.symbol+(e.alert?" | Target "+money(e.target)+" | Alert price "+money(e.price):" | "+e.qty+" shares × "+money(e.price)+" | "+money(e.total))),node("p",dateTime(e.at)+(e.type==="SELL"?" | P&L "+money(result(r))+" ("+pct(performance(r))+")":"")));
    $("events").append(box);
  });
  $("notify-dialog").showModal();
  refreshTelegram();
}
$("notifications").onclick=showEvents;

const headerKey=s=>String(s??"").toLowerCase().replace(/[^a-z0-9]/g,"");
const pick=(r,...names)=>{for(const n of names){const v=r[headerKey(n)];if(v!==undefined&&v!==null&&String(v).trim()!=="")return v;}return null;};
function importedDate(v){
  if(v instanceof Date){if(!Number.isFinite(v.getTime()))throw Error("Invalid date");return new Date(Date.UTC(v.getFullYear(),v.getMonth(),v.getDate())-330*60000).toISOString();}
  if(typeof v==="number"){const d=new Date(Date.UTC(1899,11,30)+v*86400000-330*60000);if(!Number.isFinite(d.getTime()))throw Error("Invalid Excel date");return d.toISOString();}
  const s=String(v??"").trim();
  let m=s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{2}|\d{4})$/);
  if(m){let year=Number(m[3]);if(year<100)year+=2000;const month=Number(m[2]),day=Number(m[1]);const check=new Date(Date.UTC(year,month-1,day));if(check.getUTCMonth()!==month-1||check.getUTCDate()!==day)throw Error("Invalid date: "+s);return new Date(check.getTime()-330*60000).toISOString();}
  m=s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if(m)return importedDate(m[3]+"/"+m[2]+"/"+m[1]);
  const d=new Date(s);if(!Number.isFinite(d.getTime()))throw Error("Invalid date: "+s);return d.toISOString();
}
function mapImport(raw){
  if(typeof raw==="string")return {...symbol(raw,$("import-exchange").value)};
  if(!raw||typeof raw!=="object")throw Error("Invalid row");
  const r=Object.fromEntries(Object.entries(raw).map(([k,v])=>[headerKey(k),v]));
  let ex=String(pick(r,"Exchange")??$("import-exchange").value).trim().toUpperCase();
  if(ex==="BOM")ex="BSE";if(!["NSE","BSE"].includes(ex))throw Error("Exchange must be NSE or BSE.");
  const s=symbol(pick(r,"Symbol","Stock Symbol","Ticker"),ex);
  const item={...s,company:String(pick(r,"Stock Name","Company","Company Name","Name")??"").slice(0,200)};
  const b=pick(r,"Buy Price","BuyPrice"), bd=pick(r,"Buy Date","Buy At"),q=pick(r,"Qty","Quantity"),cp=pick(r,"Current Price","CMP"),sa=pick(r,"Sell Date","Sell At"),sp=pick(r,"Sell Price");
  if(b!=null){
    item.buy_price=validPrice(b,"Buy price");item.buy_at=bd?importedDate(bd):new Date().toISOString();
    item.qty=q==null?Math.floor(Number(config.lot_size)/item.buy_price):Number(String(q).replace(/,/g,""));
    if(!Number.isInteger(item.qty)||item.qty<1||item.qty>2147483647)throw Error("Quantity must be a positive whole number.");
    if(new Date(item.buy_at).getTime()>Date.now()+60000)throw Error("Buy date is in the future.");
  }else if(bd!=null||q!=null)throw Error("Buy price is required for historic purchases.");
  if(cp!=null){item.current_price=validPrice(cp,"Current price");const quoteAt=pick(r,"Quote At","Price Date","Price As Of");item.quote_at=quoteAt?importedDate(quoteAt):new Date().toISOString();item.quote_source="import";}
  if(sa!=null||sp!=null){if(!item.buy_at||sa==null||sp==null)throw Error("Sold rows require buy price, sell date and sell price.");item.sell_at=importedDate(sa);item.sell_price=validPrice(sp,"Sell price");if(new Date(item.sell_at)<new Date(item.buy_at)||new Date(item.sell_at)>new Date())throw Error("Sell date must be between buy date and today.");}
  return item;
}
let sheetLibrary;
async function getSheetLibrary(){
  if(window.XLSX)return window.XLSX;
  if(!sheetLibrary)sheetLibrary=new Promise((resolve,reject)=>{const s=document.createElement("script");s.src="https://cdn.sheetjs.com/xlsx-0.20.3/package/dist/xlsx.full.min.js";s.onload=()=>window.XLSX?resolve(window.XLSX):reject(Error("Excel library did not initialize"));s.onerror=()=>{sheetLibrary=null;reject(Error("Excel importer could not load. Try JSON or paste symbols."));};document.head.append(s);});
  return sheetLibrary;
}
function identity(r){return [r.exchange,r.symbol,r.buy_at?date(r.buy_at):"pending",r.buy_price??"",r.qty??""].join("|");}
$("import").onclick=()=>{$("file").value="";$("symbols").value="";$("preview").hidden=true;preview=[];$("confirm-import").disabled=true;$("import-dialog").showModal();};
$("preview-btn").onclick=()=>run(async()=>{
  preview=[];$("confirm-import").disabled=true;$("preview").hidden=false;$("preview").textContent="Reading file…";
  const file=$("file").files[0], pasted=$("symbols").value.trim();
  let raw=[];
  try{
    if(file){
      if(file.size>10*1024*1024)throw Error("Maximum file size is 10 MB.");
      if(/\.json$/i.test(file.name)){const parsed=JSON.parse(await file.text());raw=Array.isArray(parsed)?parsed:parsed.positions;if(!Array.isArray(raw))throw Error("JSON should contain an array of portfolio rows.");}
      else if(/\.txt$/i.test(file.name))raw=(await file.text()).split(/[\n,;]+/).map(s=>s.trim()).filter(Boolean);
      else{const XLSX=await getSheetLibrary();const book=XLSX.read(await file.arrayBuffer(),{type:"array",cellDates:true});const sheet=book.Sheets[book.SheetNames[0]];
        const matrix=XLSX.utils.sheet_to_json(sheet,{header:1,defval:"",raw:true,blankrows:true});
        const heading=matrix.slice(0,50).findIndex(row=>row.some(v=>["symbol","stocksymbol","ticker"].includes(headerKey(v))));
        if(heading<0)throw Error("Symbol header is required within the first 50 rows.");
        raw=XLSX.utils.sheet_to_json(sheet,{range:heading,defval:"",raw:true}).filter(row=>pick(Object.fromEntries(Object.entries(row).map(([k,v])=>[headerKey(k),v])),"Symbol","Stock Symbol","Ticker")!=null);}
    }
    if(pasted)raw.push(...pasted.split(/[\n,;]+/).map(s=>s.trim()).filter(Boolean));
    if(!raw.length)throw Error("Choose a file or paste symbols.");
    if(raw.length>1000)throw Error("Import up to 1,000 rows at a time.");
    const seen=new Set(positions.map(identity)),errors=[];
    let duplicates=0;
    raw.forEach((row,i)=>{try{const item=mapImport(row),key=identity(item);if(seen.has(key)){duplicates++;return;}seen.add(key);preview.push(item);}catch(error){errors.push("Row "+(i+1)+": "+error.message);}});
    $("preview").textContent=preview.length+" valid · "+duplicates+" duplicates skipped · "+errors.length+" invalid\n\n"+preview.slice(0,12).map(r=>r.exchange+":"+r.symbol+" | "+(r.company||"Name pending")+" | "+(r.buy_at? r.qty+" shares at "+money(r.buy_price):"Pending price")+(r.sell_at?" | Sold":"")).join("\n")+(preview.length>12?"\n…":"")+(errors.length?"\n\n"+errors.slice(0,20).join("\n"):"");
    $("confirm-import").disabled=!preview.length;
  }catch(error){$("preview").textContent=error.message;}
});
$("confirm-import").onclick=()=>run(async()=>{
  if(!preview.length)return;
  const rows=preview.map(r=>({...r,user_id:user.id}));
  const {error}=await client.from("investhub_weekly_positions").insert(rows);
  if(error)throw error;
  $("import-dialog").close();await load();notice(rows.length+" portfolio rows imported.");preview=[];
});
function csvCell(value){
  let text=String(value??"");
  if(/^[=+\-@\t\r]/.test(text))text="'"+text;
  return '"'+text.replace(/"/g,'""')+'"';
}
$("export").onclick=()=>{
  const fields=["Exchange","Symbol","Stock Name","Buy At","Buy Price","Qty","Current Price","Quote At","Sell At","Sell Price","Total Qty","Total Invested","Average Buy Price",...[2,3].flatMap(n=>["Alert Price","Alert At","Buy Price","Buy At","Qty","Amount"].map(s=>"Round "+n+" "+s))];
  const data=filtered().map(r=>[r.exchange,r.symbol,r.company,r.buy_at,r.buy_price,r.qty,r.current_price,r.quote_at,r.sell_at,r.sell_price,totalQty(r),cost(r),average(r),...[2,3].flatMap(n=>["alert_price","alert_at","buy_price","buy_at","qty"].map(k=>r["round"+n+"_"+k]).concat(boughtRound(r,n)?roundCost(r,n):""))]);
  const csv="\uFEFF"+[fields,...data].map(row=>row.map(csvCell).join(",")).join("\r\n");
  const uri=URL.createObjectURL(new Blob([csv],{type:"text/csv;charset=utf-8"}));const link=document.createElement("a");link.href=uri;link.download="chart-of-week-"+todayIST()+".csv";link.click();setTimeout(()=>URL.revokeObjectURL(uri),1000);
};

async function start(){
  try{
    const {data,error}=await client.auth.getUser();
    if(error||!data?.user){location.replace(LOGIN_URL);return;}
    user=data.user;$("today").textContent=dateTime(new Date());$("account").textContent=user.email||"Signed in";
    $("logout").onclick=()=>run(async()=>{const {error}=await client.auth.signOut();if(error)throw error;location.replace(LOGIN_URL);});
    await load();
    $("gate").hidden=true;$("app").hidden=false;
    flushTelegram();
    client.auth.onAuthStateChange(event=>{if(event==="SIGNED_OUT")location.replace(LOGIN_URL);});
  }catch(error){$("gate").textContent="Portfolio could not load: "+error.message+" — Refresh or return to dashboard.";const link=node("a"," Dashboard");link.href="./dashboard.html";$("gate").append(link);}
}

let telegramBusy=false;
const tgStatus=(message,type="ok")=>{
  if(!$("telegram-status"))return;
  $("telegram-status").textContent=message;
  $("telegram-status").className="notice "+type;
};
async function telegramCall(action){
  const {data,error}=await client.functions.invoke("investhub-telegram",{body:{action}});
  if(error){
    let details;
    try{details=await error.context?.json();}catch(_){}
    throw Error(details?.error || "Telegram could not connect. Try again.");
  }
  if(data?.error)throw Error(data.error);
  return data;
}
async function refreshTelegram(){
  if(!$("telegram-status"))return;
  try{
    const s=await telegramCall("status");
    $("telegram-activate").hidden=!s.admin||!s.configured;
    $("telegram-connect").hidden=!s.configured||s.connected;
    $("telegram-disconnect").hidden=!s.connected;
    $("telegram-retry").hidden=!s.connected;
    if(s.connected){
      $("telegram-open").hidden=true;
      $("telegram-open").removeAttribute("href");
      tgStatus("Telegram connected to your private chat. New level and Buy/Sell alerts are enabled.");
    }else if(!s.configured){
      tgStatus("Telegram bot credentials are not configured in Supabase yet.","");
    }else{
      tgStatus("Not connected. Choose Connect Telegram, open your pairing link, then press Start in Telegram and refresh.","");
    }
  }catch(error){tgStatus(error.message,"err");}
}
async function withTelegram(action){
  if(telegramBusy)return;
  telegramBusy=true;
  try{await action();}catch(error){tgStatus(error.message,"err");}finally{telegramBusy=false;}
}
async function flushTelegram(){
  try{
    const s=await telegramCall("status");
    if(!s.configured||!s.connected)return;
    const d=await telegramCall("flush");
    if(d.sent>0)tgStatus(d.sent+" Telegram alert(s) delivered.");
    if(d.failed>0)tgStatus("Some alerts remain queued. Retry in Notifications after two minutes.","");
  }catch(_){/* Portfolio is saved independently of notification delivery. */}
}
if($("telegram-refresh")) {
$("telegram-refresh").onclick=()=>withTelegram(refreshTelegram);
$("telegram-activate").onclick=()=>withTelegram(async()=>{
  const result=await telegramCall("setup");
  tgStatus(result.active?"Bot activated. Now choose Connect Telegram.":"Webhook activation needs another attempt.",result.active?"ok":"err");
});
$("telegram-connect").onclick=()=>withTelegram(async()=>{
  const result=await telegramCall("link");
  const url=new URL(result.url);
  if(url.origin!=="https://t.me"||url.pathname!=="/InvestHubHamid_bot")throw Error("Unexpected Telegram link.");
  $("telegram-open").href=url.href;$("telegram-open").hidden=false;
  tgStatus("Pairing link ready for five minutes. Open Telegram & press Start. Then refresh connection.","");
});
$("telegram-disconnect").onclick=()=>withTelegram(async()=>{
  if(!confirm("Disconnect Telegram and stop new alerts for your account?"))return;
  await telegramCall("disconnect");$("telegram-open").hidden=true;$("telegram-open").removeAttribute("href");await refreshTelegram();
});
$("telegram-retry").onclick=()=>withTelegram(async()=>{
  const d=await telegramCall("flush");tgStatus(d.failed?"Some alerts could not be delivered. Retry after two minutes.":d.sent?d.sent+" alert(s) delivered.":"No alerts currently ready for delivery.",d.failed?"":"ok");
});
}

start();
