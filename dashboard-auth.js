import { initializeAuth, LOGIN_URL } from "./auth-client.js";

const client = initializeAuth();
const status = document.getElementById("gate-status");
const screen = document.getElementById("authenticated-app");

async function render() {
  try {
    const { data, error } = await client.auth.getUser();
    if (error || !data?.user) {
      location.replace(LOGIN_URL);
      return;
    }
    const user = data.user;
    const name = user.user_metadata?.full_name || user.user_metadata?.name || user.email || "Member";
    document.getElementById("profile-name").textContent = name;
    document.getElementById("profile-email").textContent = user.email || "Authenticated account";
    document.getElementById("account-button").textContent = name.trim().slice(0, 2).toUpperCase() || "U";
    document.getElementById("signout-button").addEventListener("click", async () => {
      const { error } = await client.auth.signOut();
      if (error) {
        document.getElementById("profile-message").textContent = "Logout failed; please try again.";
      } else {
        location.replace(LOGIN_URL);
      }
    });
    await setupStrategies(user);
    status.hidden = true;
    screen.hidden = false;
    client.auth.onAuthStateChange(event => {
      if (event === "SIGNED_OUT") location.replace(LOGIN_URL);
    });
  } catch (error) {
    status.textContent = "Could not verify your session. Return to login and try again.";
  }
}
render();

const names = ["Chart of the Week", "Buybacks", "Big Orders", "PEAD", "Demerger / Special Situation Investing", "Strategy 6", "Strategy 7", "Strategy 8", "Strategy 9", "Strategy 10"];

async function setupStrategies(user) {
  const cards = [...document.querySelectorAll(".strategies .strategy")];
  const fields = document.getElementById("rename-fields");
  const dialog = document.getElementById("rename-dialog");
  const status = document.getElementById("rename-status");
  if (!fields || !dialog || !status) return;
  let saved = {};
  const updateCards = () => {
    cards.forEach((card, i) => {
      const slot = i + 1;
      card.querySelector(".strategy-name").textContent = saved[slot] || names[i];
      card.dataset.strategy = saved[slot] || names[i];
    });
  };
  const { data, error } = await client.from("investhub_strategy_settings").select("slot,name").eq("user_id",user.id);
  if (!error) saved = Object.fromEntries(data.map(row => [row.slot,row.name]));
  updateCards();
  cards.forEach((card, i) => {
    if (i === 0) {
      card.addEventListener("click", () => { location.href = "./chart-of-week.html"; });
    } else if (i < 5) {
      card.addEventListener("click", () => showFeature(card.dataset.strategy, "This strategy page and its data will be connected in a later phase."));
    }
  });
  document.getElementById("manage-strategies").onclick=()=>{
    fields.replaceChildren();status.textContent="";
    names.forEach((name,i)=>{
      const label=document.createElement("label");
      label.textContent="Strategy "+(i+1);
      const input=document.createElement("input");
      input.className="name-input";
      input.maxLength=80;input.required=true;input.value=saved[i+1]||name;
      input.dataset.slot=String(i+1);
      label.append(input);fields.append(label);
    });
    dialog.showModal();
  };
  document.getElementById("cancel-rename").onclick=()=>dialog.close();
  document.getElementById("rename-form").onsubmit=async event=>{
    event.preventDefault();
    const button=document.getElementById("save-names");button.disabled=true;
    try {
      const next=[...fields.querySelectorAll("input")].map(input=>({user_id:user.id,slot:Number(input.dataset.slot),name:input.value.trim()}));
      if(next.some(r=>!r.name))throw Error("Every strategy needs a name.");
      // Only name is sent; existing lot size, capital and alert threshold are preserved.
      const {error}=await client.from("investhub_strategy_settings").upsert(next,{onConflict:"user_id,slot"});
      if(error)throw error;
      saved=Object.fromEntries(next.map(r=>[r.slot,r.name]));updateCards();dialog.close();
    } catch(error){status.textContent=error.message;} finally{button.disabled=false;}
  };
  // Read-only portfolio summary for the connected strategy.
  try {
    const all=[];
    for(let offset=0;;offset+=500){
      const {data:rows,error}=await client.from("investhub_weekly_positions").select("id,buy_price,qty,current_price,sell_price,buy_at,sell_at").eq("user_id",user.id).order("id").range(offset,offset+499);
      if(error)throw error;
      all.push(...rows);if(rows.length<500)break;
    }
    const active=all.filter(r=>r.buy_at&&!r.sell_at),known=active.filter(r=>r.current_price!=null);
    const value=known.reduce((total,r)=>total+Number(r.current_price)*r.qty,0);
    const bought=all.filter(r=>r.buy_at),price=r=>r.sell_price??r.current_price;
    const pnl=bought.filter(r=>price(r)!=null).reduce((total,r)=>total+(Number(price(r))-Number(r.buy_price))*r.qty,0);
    const rupee=n=>"₹"+n.toLocaleString("en-IN",{minimumFractionDigits:2,maximumFractionDigits:2});
    const values=document.querySelectorAll(".summary-card .value"),notes=document.querySelectorAll(".summary-card .note");
    values[0].textContent=active.length&&!known.length?"—":rupee(value);notes[0].textContent=known.length+" of "+active.length+" active holdings priced";
    const priced=bought.filter(r=>price(r)!=null).length;values[1].textContent=bought.length&&!priced?"—":rupee(pnl);notes[1].textContent=priced+" of "+bought.length+" purchases priced";
    cards[0].querySelector(".desc").textContent=active.length+" active · P&L "+values[1].textContent;
  }catch(error){cards[0].querySelector(".desc").textContent="Portfolio ready";}
}
