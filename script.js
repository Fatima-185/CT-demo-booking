const OFFSETS=[5,10,15,20,25,30,35,40,45,50,55];
const BASE_HOURS=[10,11,12,13,14,15,16,17,18];
const DURATIONS=[15,30,45,60,90];
const DAY_NAMES=["Sunday","Monday","Tuesday","Wednesday","Thursday","Friday","Saturday"];
const CAIRO_TZ="Africa/Cairo";
const TEAM_COLORS=["#191a50","#f9ae0c","#16845b","#bd4853","#7b3fa0","#0b8bb5","#c25e00","#5a6b7b"];
const timeLabel=n=>{const h=Math.floor(n/60),m=n%60;return String(h%12||12).padStart(2,"0")+":"+String(m).padStart(2,"0")+" "+(h<12?"AM":"PM")};
const TIMES=BASE_HOURS.map(h=>timeLabel(h*60));
const parseTime=t=>{const x=/(\d+):(\d+)\s*(AM|PM)/i.exec(t);if(!x)return 0;let h=+x[1];if(x[3].toUpperCase()==="PM"&&h!==12)h+=12;if(x[3].toUpperCase()==="AM"&&h===12)h=0;return h*60+ +x[2]};
const sqlTimeLabel=t=>{const [h,m]=String(t).split(":").map(Number);return timeLabel(h*60+m)};
const toSqlTime=t=>{const n=parseTime(t);return String(Math.floor(n/60)).padStart(2,"0")+":"+String(n%60).padStart(2,"0")+":00"};
const dateISO=d=>`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`;
const fromISO=s=>new Date(s+"T12:00:00");
const addDays=(d,n)=>{const x=new Date(d);x.setDate(x.getDate()+n);return x};
const dateLabel=d=>d.toLocaleDateString("en-US",{day:"numeric",month:"short"});
const key=(date,time)=>date+"|"+time;
function cairoToday(){
 const parts=new Intl.DateTimeFormat("en-CA",{timeZone:CAIRO_TZ,year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(new Date());
 const part=name=>parts.find(p=>p.type===name).value;
 return `${part("year")}-${part("month")}-${part("day")}`;
}
function setStatus(id,message,error){
 const el=document.getElementById(id);
 if(!el)return;
 el.textContent=message||"";
 el.classList.toggle("err",!!error);
}
function showView(which){
 document.getElementById("customerView").classList.toggle("active",which==="customer");
 document.getElementById("adminView").classList.toggle("active",which==="admin");
}
function explainError(error){
 if(!error)return "An unexpected error occurred.";
 const message=error.message||String(error);
 if(message.includes("already been booked"))return "This time has already been approved for another request.";
 if(message.includes("no longer available"))return "This time is no longer available. The schedule has been refreshed.";
 if(message.includes("no longer pending"))return "This request has already been reviewed. Refresh the request list.";
 if(message.includes("Another request already uses this time"))return "Another request was approved for this time. This request cannot also be approved.";
 return message;
}

let client=null;
let currentAdmin=null;
let customerSlots=[];
let adminSlots=[];
let team=[];
let teamAvailability=[];
let requests=[];
let adminAccounts=[];
let pageStart=fromISO(cairoToday());
let maxDate=addDays(pageStart,7);
let adminDate=dateISO(pageStart);
let teamDate=dateISO(pageStart);
let selected=null;
let sent=null;
let calMode="WEEK";
let calReq=null;
const openCals=new Set();

try{sent=JSON.parse(sessionStorage.getItem("ct_sent")||"null")}catch{sent=null}
selected=sent?{date:sent.date,time:sent.time}:null;

function isConfigured(){
 const config=window.CT_SUPABASE_CONFIG;
 return config&&config.url&&config.publishableKey&&
  !config.url.includes("YOUR_SUPABASE")&&!config.publishableKey.includes("YOUR_SUPABASE")&&
  window.supabase&&typeof window.supabase.createClient==="function";
}
function renderCustomer(){
 const el=document.getElementById("customerDays");el.innerHTML="";
 const end=addDays(pageStart,2);
 document.getElementById("rangeLabel").textContent=`${dateLabel(pageStart)} – ${dateLabel(end)}`;
 document.getElementById("prev").disabled=pageStart<=fromISO(cairoToday());
 document.getElementById("next").disabled=addDays(pageStart,3)>maxDate;
 for(let i=0;i<3;i++){
  const d=addDays(pageStart,i);if(d>maxDate)break;
  const ds=dateISO(d);
  const col=document.createElement("div");col.className="day";
  const head=document.createElement("div");head.className="day-head";
  head.innerHTML=`<div class="day-name">${DAY_NAMES[d.getDay()]}</div><div class="day-date">${dateLabel(d)}</div>`;
  col.appendChild(head);
  const slots=document.createElement("div");slots.className="slots";
  const available=customerSlots.filter(s=>s.slot_date===ds);
  const visible=[...available];
  if(sent&&sent.date===ds&&!visible.some(s=>sqlTimeLabel(s.start_time)===sent.time)){
   visible.push({slot_date:sent.date,start_time:toSqlTime(sent.time),duration_minutes:sent.duration_minutes||60,localSent:true});
  }
  visible.sort((a,b)=>a.start_time.localeCompare(b.start_time));
  if(!visible.length)slots.innerHTML='<div class="empty">No times available on this day</div>';
  visible.forEach(s=>{
   const time=sqlTimeLabel(s.start_time);
   const b=document.createElement("button");b.className="slot";b.textContent=time;
   if(selected&&selected.date===ds&&selected.time===time)b.classList.add("selected");
   if(s.localSent)b.classList.add("unavailable");
   b.onclick=()=>{if(s.localSent)return;selected={date:ds,time};renderCustomer();};
   slots.appendChild(b);
  });
  col.appendChild(slots);el.appendChild(col);
 }
 const summary=document.getElementById("selection"),btn=document.getElementById("continue");
 const alreadySent=!!(selected&&sent&&sent.date===selected.date&&sent.time===selected.time);
 summary.classList.toggle("sent",alreadySent);
 btn.textContent=alreadySent?"Request sent ✓":"Select";
 if(selected){
  const d=fromISO(selected.date);
  const found=customerSlots.find(s=>s.slot_date===selected.date&&sqlTimeLabel(s.start_time)===selected.time);
  const duration=sent&&alreadySent?sent.duration_minutes:(found&&found.duration_minutes);
  const label=`<strong>${DAY_NAMES[d.getDay()]} ${dateLabel(d)} — ${selected.time}</strong>`;
  summary.innerHTML=alreadySent?`Your request for ${label} has been sent.<br>We will confirm the appointment with you on WhatsApp.`:`Selected time: ${label}`;
  btn.disabled=alreadySent||!found;
  document.getElementById("durationLabel").textContent=duration?`Demo length: ${duration} min`:"Select a time";
 }else{
  summary.textContent="Select an available time by clicking it.";
  btn.disabled=true;
  document.getElementById("durationLabel").textContent="Choose a time to see its duration";
 }
}
async function loadCustomerSlots(){
 const start=dateISO(fromISO(cairoToday()));
 const end=dateISO(addDays(fromISO(start),7));
 const {data,error}=await client.from("customer_available_slots")
  .select("id,slot_date,start_time,duration_minutes")
  .gte("slot_date",start).lte("slot_date",end)
  .order("slot_date").order("start_time");
 if(error)throw error;
 customerSlots=data||[];
 renderCustomer();
}
async function loadAdminSlots(){
 const start=dateISO(fromISO(cairoToday()));
 const end=dateISO(addDays(fromISO(start),7));
 const {data,error}=await client.from("availability_slots")
  .select("id,slot_date,start_time,duration_minutes,is_active")
  .gte("slot_date",start).lte("slot_date",end)
  .order("slot_date").order("start_time");
 if(error)throw error;
 adminSlots=data||[];
 renderAdminSlots();
}
async function loadRequests(){
 const {data,error}=await client.from("demo_requests")
  .select("id,slot_id,slot_date,start_time,duration_minutes,customer_name,customer_email,customer_phone,status,created_at")
  .order("created_at",{ascending:false});
 if(error)throw error;
 requests=data||[];
 renderRequests();
}
async function loadTeam(){
 const [{data:members,error:membersError},{data:availability,error:availabilityError}]=await Promise.all([
  client.from("team_members").select("id,name,email").order("name"),
  client.from("team_availability").select("id,team_member_id,slot_date,start_time,is_available").eq("slot_date",teamDate)
 ]);
 if(membersError)throw membersError;
 if(availabilityError)throw availabilityError;
 team=members||[];
 teamAvailability=availability||[];
 renderTeam();
}
async function refreshSchedule(){
 await Promise.all([loadCustomerSlots(),loadAdminSlots()]);
}
async function refreshAdminData(){
 await Promise.all([loadAdminSlots(),loadRequests(),loadTeam()]);
}
function setBusy(button,busy,label){
 if(!button)return;
 if(busy){button.dataset.originalText=button.textContent;button.textContent=label||"Please wait…";button.disabled=true;}
 else{button.textContent=button.dataset.originalText||button.textContent;button.disabled=false;}
}
function activeForDate(ds){
 return adminSlots.filter(s=>s.slot_date===ds&&s.is_active&&!hasApprovedRequest(s.id))
  .map(s=>({time:sqlTimeLabel(s.start_time),duration:s.duration_minutes}))
  .sort((a,b)=>parseTime(a.time)-parseTime(b.time));
}
function slotFor(ds,time){
 return adminSlots.find(s=>s.slot_date===ds&&sqlTimeLabel(s.start_time)===time);
}
function hasApprovedRequest(slotId){
 return requests.some(request=>request.slot_id===slotId&&request.status==="approved");
}
function createDurationSelect(value){
 const select=document.createElement("select");
 select.setAttribute("aria-label","Demo duration");
 DURATIONS.forEach(d=>{
  const option=document.createElement("option");option.value=String(d);option.textContent=d+" min";
  option.selected=Number(value)===d;select.appendChild(option);
 });
 return select;
}
function renderAdminSlots(){
 const box=document.getElementById("adminSlotChecks");box.innerHTML="";
 const active=activeForDate(adminDate);
 const rowOf=t=>{const n=parseTime(t),h=Math.floor(n/60),m=n%60;return m<=30?h:h+1};
 BASE_HOURS.forEach(h=>{
  const base=timeLabel(h*60),existing=slotFor(adminDate,base);
  const row=document.createElement("div");row.className="hour-row";
  const main=document.createElement("div");main.className="hour-main";
  const lab=document.createElement("label");lab.className="check-slot";
  const cb=document.createElement("input");cb.type="checkbox";cb.checked=!!(existing&&existing.is_active);
  const durationSelect=createDurationSelect(existing?existing.duration_minutes:Number(document.getElementById("adminDuration").value));
  const isApproved=!!(existing&&hasApprovedRequest(existing.id));
  if(isApproved){cb.checked=false;cb.disabled=true;durationSelect.disabled=true;}
  cb.onchange=()=>saveSlot(adminDate,base,Number(durationSelect.value),cb.checked);
  durationSelect.onchange=()=>{if(existing)saveSlot(adminDate,base,Number(durationSelect.value),existing.is_active);};
  lab.append(cb,document.createTextNode(base));
  const durationLabel=document.createElement("span");durationLabel.className="muted";durationLabel.textContent="Length:";
  main.append(lab,durationLabel,durationSelect);
  const off=document.createElement("div");off.className="offset";
  const cap=document.createElement("span");cap.textContent="Time offset:";
  const sign=document.createElement("select");sign.setAttribute("aria-label","Offset direction");
  sign.innerHTML='<option value="1">+ Add</option><option value="-1">− Subtract</option>';
  const mins=document.createElement("select");mins.setAttribute("aria-label","Offset minutes");
  OFFSETS.forEach(o=>{const op=document.createElement("option");op.value=o;op.textContent=o+" min";if(o===15)op.selected=true;mins.appendChild(op);});
  const add=document.createElement("button");add.className="secondary";add.type="button";add.textContent="Add";
  add.onclick=()=>{
   const n=h*60+Number(sign.value)*Number(mins.value);
   if(n<600||n>1080){setStatus("slotSaveStatus","That time is outside working hours (10 AM – 6 PM).",true);return;}
   saveSlot(adminDate,timeLabel(n),Number(document.getElementById("adminDuration").value),true,"Added "+timeLabel(n)+".");
  };
  off.append(cap,sign,mins,add);main.append(off);row.append(main);
  const extras=active.filter(s=>parseTime(s.time)%60!==0&&rowOf(s.time)===h);
  extras.forEach(item=>{
   const chip=document.createElement("div");chip.className="chips";
   const c=document.createElement("span");c.className="chip";
   const diff=parseTime(item.time)-h*60;
   c.append(document.createTextNode(item.time+" ("+(diff>0?"+":"−")+Math.abs(diff)+") "));
   const extraDuration=createDurationSelect(item.duration);
   extraDuration.onchange=()=>saveSlot(adminDate,item.time,Number(extraDuration.value),true);
   const remove=document.createElement("button");remove.type="button";remove.textContent="×";remove.title="Remove time";
   remove.onclick=()=>saveSlot(adminDate,item.time,item.duration,false,"Removed "+item.time+".");
   c.append(extraDuration,remove);chip.append(c);row.append(chip);
  });
  box.append(row);
 });
}
async function saveSlot(ds,time,duration,isActive,message){
 setStatus("slotSaveStatus","Saving…",false);
 try{
  const {error}=await client.from("availability_slots").upsert({
   slot_date:ds,start_time:toSqlTime(time),duration_minutes:duration,is_active:isActive
  },{onConflict:"slot_date,start_time"});
  if(error)throw error;
  await refreshSchedule();
  setStatus("slotSaveStatus",message||"Changes saved.",false);
 }catch(error){setStatus("slotSaveStatus",explainError(error),true);}
}
async function setBaseHours(enabled){
 setStatus("slotSaveStatus","Saving…",false);
 try{
  const {error}=await client.rpc("admin_set_base_hours",{
   p_slot_date:adminDate,
   p_enabled:enabled,
   p_default_duration:Number(document.getElementById("adminDuration").value)
  });
  if(error)throw error;
  await refreshSchedule();
  setStatus("slotSaveStatus",enabled?"All base hours enabled for this day.":"All times cleared for this day.",false);
 }catch(error){setStatus("slotSaveStatus",explainError(error),true);}
}
async function copySlotsToAllDays(){
 const pattern=activeForDate(adminDate);
 const start=dateISO(fromISO(cairoToday()));
 const end=dateISO(addDays(fromISO(start),7));
 setStatus("slotSaveStatus","Saving…",false);
 try{
  const {error}=await client.rpc("admin_copy_slot_pattern",{
   p_start_date:start,
   p_end_date:end,
   p_slots:pattern.map(s=>({start_time:toSqlTime(s.time),duration_minutes:s.duration}))
  });
  if(error)throw error;
  await refreshSchedule();
  setStatus("slotSaveStatus","Times and durations applied to all days.",false);
 }catch(error){setStatus("slotSaveStatus",explainError(error),true);}
}

function showLogin(){
 setStatus("loginErr","",false);
 document.getElementById("loginModal").classList.add("show");
 document.getElementById("loginUser").focus();
}
async function verifyAdmin(user){
 const {data,error}=await client.from("admin_profiles").select("user_id,role").eq("user_id",user.id).maybeSingle();
 if(error)throw error;
 if(!data)return null;
 return {user_id:user.id,email:user.email||"",role:data.role};
}
async function activateAdmin(user){
 try{
  currentAdmin=await verifyAdmin(user);
  if(!currentAdmin){
   await client.auth.signOut();
   showView("customer");
   setStatus("loginErr","This account does not have admin access.",true);
   document.getElementById("loginModal").classList.add("show");
   return;
  }
  document.getElementById("loginModal").classList.remove("show");
  openAdmin();
  await refreshAdminData();
 }catch(error){
  setStatus("appStatus","Could not verify admin access: "+explainError(error),true);
 }
}
function openAdmin(){
 showView("admin");
 document.getElementById("adminsTab").style.display=currentAdmin&&currentAdmin.role==="owner"?"":"none";
 document.querySelector('.tab[data-tab="customerSlots"]').click();
}
async function signOut(){
 const {error}=await client.auth.signOut();
 if(error){setStatus("appStatus","Could not sign out: "+explainError(error),true);return;}
 currentAdmin=null;showView("customer");
}

async function submitCustomerRequest(event){
 event.preventDefault();
 if(!selected)return;
 const slot=customerSlots.find(s=>s.slot_date===selected.date&&sqlTimeLabel(s.start_time)===selected.time);
 if(!slot){setStatus("formStatus","This time is no longer available. Please choose another.",true);return;}
 const button=event.submitter||document.querySelector("#customerForm button[type=submit]");
 setBusy(button,true,"Submitting…");
 setStatus("formStatus","",false);
 try{
  const params={
   p_slot_id:slot.id,
   p_customer_name:document.getElementById("customerName").value.trim(),
   p_customer_email:document.getElementById("customerEmail").value.trim(),
   p_customer_phone:document.getElementById("customerPhone").value.trim()
  };
  const {error}=await client.rpc("submit_demo_request",params);
  if(error)throw error;
  sent={date:selected.date,time:selected.time,duration_minutes:slot.duration_minutes};
  try{sessionStorage.setItem("ct_sent",JSON.stringify(sent))}catch{}
  document.getElementById("customerModal").classList.remove("show");
  document.getElementById("customerForm").reset();
  await loadCustomerSlots();
  renderCustomer();
 }catch(error){
  setStatus("formStatus",explainError(error),true);
  try{await loadCustomerSlots()}catch(refreshError){setStatus("appStatus","Could not refresh available times: "+explainError(refreshError),true);}
 }finally{setBusy(button,false);}
}

function statusLabel(status){
 return status==="requested"?"Requested – Not confirmed":status==="approved"?"Approved":"Rejected";
}
function renderRequests(){
 const body=document.getElementById("requestsBody");body.innerHTML="";
 if(!requests.length){body.innerHTML='<tr><td colspan="8">No requests yet.</td></tr>';return;}
 requests.forEach(r=>{
  const tr=document.createElement("tr");
  [r.customer_name,r.customer_email,r.customer_phone||"—",r.slot_date,sqlTimeLabel(r.start_time),r.duration_minutes+" min",statusLabel(r.status)]
   .forEach(v=>{const td=document.createElement("td");td.textContent=v;tr.append(td);});
  let num=String(r.customer_phone||"").replace(/\D/g,"").replace(/^00/,"");
  if(/^01\d{9}$/.test(num))num="2"+num;
  if(num){const link=document.createElement("a");link.href="https://wa.me/"+num;link.target="_blank";link.rel="noopener";link.textContent=r.customer_phone;tr.children[2].replaceChildren(link);}
  const act=document.createElement("td");
  if(r.status==="requested"){
   const ok=document.createElement("button");ok.className="primary";ok.style.cssText="padding:7px 12px;font-size:12px;margin-right:6px";ok.textContent="Approve";ok.onclick=()=>reviewRequest(r,"approved");
   act.append(ok);
  }
  if(r.status!=="rejected"){
   const cal=document.createElement("button");cal.className="secondary";cal.style.cssText="padding:7px 12px;font-size:12px;margin-right:6px";cal.textContent="Add to calendar";cal.onclick=()=>openCalendar(r);
   act.append(cal);
  }
  if(r.status==="requested"){
   const no=document.createElement("button");no.className="danger";no.textContent="Reject";no.onclick=()=>reviewRequest(r,"rejected");act.append(no);
  }
  if(!act.childNodes.length)act.textContent="—";
  tr.append(act);body.append(tr);
 });
}
async function reviewRequest(request,decision){
 setStatus("requestStatus","Saving…",false);
 try{
  const {error}=await client.rpc("review_demo_request",{p_request_id:request.id,p_decision:decision});
  if(error)throw error;
  await Promise.all([loadRequests(),refreshSchedule()]);
  setStatus("requestStatus",decision==="approved"?"Request approved. The time is no longer available to customers.":"Request rejected.",false);
 }catch(error){setStatus("requestStatus",explainError(error),true);}
}

function memberColor(person){
 return TEAM_COLORS[Math.max(0,team.findIndex(x=>x.id===person.id))%TEAM_COLORS.length];
}
function calEmbedUrl(members,mode){
 let url="https://calendar.google.com/calendar/embed?height=600&wkst=1&showTitle=0&showPrint=0&showTabs=0&showCalendars=0&showTz=0&mode="+mode+"&ctz="+encodeURIComponent(CAIRO_TZ);
 members.forEach(m=>{url+="&src="+encodeURIComponent(m.email)+"&color="+encodeURIComponent(memberColor(m))});
 return url;
}
function renderTeamCalendar(){
 const frameBox=document.getElementById("teamCalFrame"),legend=document.getElementById("teamLegend");
 const members=team.filter(p=>p.email&&p.email.includes("@"));
 legend.innerHTML="";
 members.forEach(m=>{
  const c=document.createElement("span");c.className="legend-chip";
  const i=document.createElement("i");i.style.background=memberColor(m);
  c.append(i,document.createTextNode(m.name));legend.append(c);
 });
 if(!members.length){frameBox.innerHTML='<p class="muted">Add team members with their Google emails to see their calendars here.</p>';frameBox.dataset.url="";return;}
 const url=calEmbedUrl(members,calMode);
 if(frameBox.dataset.url===url)return;
 frameBox.dataset.url=url;frameBox.innerHTML="";
 const frame=document.createElement("iframe");frame.className="cal-frame";frame.src=url;frame.title="Team calendar";frame.loading="lazy";frameBox.append(frame);
}
function renderTeam(){
 const box=document.getElementById("teamList");box.innerHTML="";
 renderTeamCalendar();
 if(!team.length){box.innerHTML='<p class="muted">No team members added yet.</p>';return;}
 const activeTimes=[...new Set([...TIMES,...activeForDate(teamDate).map(s=>s.time)])]
  .sort((a,b)=>parseTime(a)-parseTime(b));
 team.forEach(person=>{
  const card=document.createElement("div");card.className="team-person";
  const head=document.createElement("div");head.className="team-person-head";
  const name=document.createElement("strong");name.textContent=person.name;
  const email=document.createElement("input");email.type="email";email.className="team-email";email.dir="ltr";email.placeholder="Email for calendar invites";email.value=person.email||"";
  email.onchange=()=>updateTeamMember(person.id,{email:email.value.trim()});
  const remove=document.createElement("button");remove.className="danger";remove.textContent="Remove member";remove.onclick=()=>removeTeamMember(person.id);
  const view=document.createElement("button");view.className="secondary";view.type="button";
  const hasEmail=!!(person.email&&person.email.includes("@"));
  view.disabled=!hasEmail;view.title=hasEmail?"":"Add an email first";
  view.textContent=openCals.has(person.id)?"Hide calendar":"View calendar";
  view.onclick=()=>{openCals.has(person.id)?openCals.delete(person.id):openCals.add(person.id);renderTeam();};
  head.append(name,email,view,remove);card.append(head);
  if(hasEmail&&openCals.has(person.id)){
   const frame=document.createElement("iframe");frame.className="cal-frame small";frame.title=person.name+" calendar";frame.loading="lazy";frame.src=calEmbedUrl([person],calMode);card.append(frame);
  }
  const grid=document.createElement("div");grid.className="check-grid hours";
  activeTimes.forEach(time=>{
   const lab=document.createElement("label");lab.className="check-slot";
   const cb=document.createElement("input");cb.type="checkbox";
   const saved=teamAvailability.find(a=>a.team_member_id===person.id&&sqlTimeLabel(a.start_time)===time);
   cb.checked=!!(saved&&saved.is_available);
   cb.onchange=()=>saveTeamAvailability(person.id,time,cb.checked);
   lab.append(cb,document.createTextNode(time));grid.append(lab);
  });
  card.append(grid);box.append(card);
 });
}
async function addTeamMember(){
 const name=document.getElementById("teamName").value.trim();
 const email=document.getElementById("teamEmail").value.trim();
 if(!name){setStatus("teamStatus","Enter a team member name.",true);return;}
 setStatus("teamStatus","Saving…",false);
 try{
  const {error}=await client.from("team_members").insert({name,email});
  if(error)throw error;
  document.getElementById("teamName").value="";
  document.getElementById("teamEmail").value="";
  await loadTeam();
  setStatus("teamStatus","Team member added.",false);
 }catch(error){setStatus("teamStatus",explainError(error),true);}
}
async function updateTeamMember(id,values){
 try{
  const {error}=await client.from("team_members").update(values).eq("id",id);
  if(error)throw error;
  await loadTeam();
 }catch(error){setStatus("teamStatus",explainError(error),true);}
}
async function removeTeamMember(id){
 if(!window.confirm("Remove this team member and their availability?"))return;
 try{
  const {error}=await client.from("team_members").delete().eq("id",id);
  if(error)throw error;
  openCals.delete(id);await loadTeam();
  setStatus("teamStatus","Team member removed.",false);
 }catch(error){setStatus("teamStatus",explainError(error),true);}
}
async function saveTeamAvailability(memberId,time,isAvailable){
 try{
  const {error}=await client.from("team_availability").upsert({
   team_member_id:memberId,slot_date:teamDate,start_time:toSqlTime(time),is_available:isAvailable
  },{onConflict:"team_member_id,slot_date,start_time"});
  if(error)throw error;
  const existing=teamAvailability.find(a=>a.team_member_id===memberId&&sqlTimeLabel(a.start_time)===time);
  if(existing)existing.is_available=isAvailable;
  else teamAvailability.push({team_member_id:memberId,slot_date:teamDate,start_time:toSqlTime(time),is_available:isAvailable});
  setStatus("teamStatus","Availability saved.",false);
 }catch(error){setStatus("teamStatus",explainError(error),true);await loadTeam().catch(loadError=>setStatus("teamStatus",explainError(loadError),true));}
}

async function loadAdmins(){
 const {data,error}=await client.rpc("owner_list_admins");
 if(error)throw error;
 adminAccounts=data||[];
 renderAdmins();
}
function renderAdmins(){
 const box=document.getElementById("adminList");box.innerHTML="";
 if(!adminAccounts.length){box.innerHTML='<p class="muted">No admin accounts found.</p>';return;}
 adminAccounts.forEach(account=>{
  const row=document.createElement("div");row.className="person-opt";
  const label=document.createElement("strong");label.textContent=(account.email||account.user_id)+" — "+account.role;
  row.append(label);
  if(account.role==="admin"){
   const remove=document.createElement("button");remove.className="danger";remove.textContent="Remove access";remove.style.marginInlineStart="auto";
   remove.onclick=()=>removeAdmin(account.user_id);row.append(remove);
  }
  box.append(row);
 });
}
async function addAdmin(){
 const email=document.getElementById("newAdminEmail").value.trim();
 if(!email){setStatus("adminStatus","Enter the email of an existing Supabase Auth user.",true);return;}
 setStatus("adminStatus","Saving…",false);
 try{
  const {error}=await client.rpc("owner_add_admin",{p_email:email});
  if(error)throw error;
  document.getElementById("newAdminEmail").value="";
  await loadAdmins();
  setStatus("adminStatus","Admin access granted.",false);
 }catch(error){setStatus("adminStatus",explainError(error),true);}
}
async function removeAdmin(userId){
 if(!window.confirm("Remove this user's admin access? Their Supabase Auth account will remain."))return;
 try{
  const {error}=await client.rpc("owner_remove_admin",{p_user_id:userId});
  if(error)throw error;
  await loadAdmins();
  setStatus("adminStatus","Admin access removed.",false);
 }catch(error){setStatus("adminStatus",explainError(error),true);}
}

function icsTs(ds,min){
 const dayOffset=Math.floor(min/1440),minuteOfDay=min%1440;
 const date=addDays(fromISO(ds),dayOffset);
 return dateISO(date).replace(/-/g,"")+"T"+
  String(Math.floor(minuteOfDay/60)).padStart(2,"0")+
  String(minuteOfDay%60).padStart(2,"0")+"00";
}
function calEvent(){
 const r=calReq,startMin=parseTime(sqlTimeLabel(r.start_time)),endMin=startMin+Number(r.duration_minutes);
 const emails=[...document.querySelectorAll("#calPeople input:checked")].map(i=>i.value);
 if(document.getElementById("calCustomer").checked&&r.customer_email)emails.push(r.customer_email);
 return {
  title:"CourseTopia Demo – "+r.customer_name,
  details:"Customer: "+r.customer_name+"\nEmail: "+r.customer_email+(r.customer_phone?"\nPhone: "+r.customer_phone:"")+"\nDuration: "+r.duration_minutes+" min",
  start:icsTs(r.slot_date,startMin),end:icsTs(r.slot_date,endMin),emails:[...new Set(emails)]
 };
}
function openCalendar(request){
 calReq=request;
 const d=fromISO(request.slot_date);
 document.getElementById("calText").textContent=DAY_NAMES[d.getDay()]+" "+dateLabel(d)+" — "+sqlTimeLabel(request.start_time)+" | "+request.duration_minutes+" min | "+request.customer_name;
 const box=document.getElementById("calPeople");box.innerHTML="";
 if(!team.length)box.innerHTML='<p class="muted">No team members yet. Add them with their emails in Team Management.</p>';
 team.forEach(person=>{
  const label=document.createElement("label");label.className="person-opt";
  const checkbox=document.createElement("input");checkbox.type="checkbox";checkbox.value=person.email||"";checkbox.disabled=!person.email;
  const name=document.createElement("span");name.textContent=person.name;
  const email=document.createElement("small");email.textContent=person.email||"(no email – add it in Team Management)";
  label.append(checkbox,name,email);box.append(label);
 });
 const customer=document.getElementById("calCustomer");customer.checked=false;customer.disabled=!request.customer_email;
 document.getElementById("calCustomerLabel").textContent="Also invite the customer ("+(request.customer_email||"no email")+")";
 setStatus("calErr","",false);document.getElementById("calModal").classList.add("show");
}
function selectedCalendarEvent(){
 const event=calEvent();
 if(!event.emails.length){setStatus("calErr","Select at least one person.",true);return null;}
 return event;
}
function openGoogleCalendar(){
 const event=selectedCalendarEvent();if(!event)return;
 const url="https://calendar.google.com/calendar/render?action=TEMPLATE&text="+encodeURIComponent(event.title)+
  "&dates="+event.start+"/"+event.end+"&ctz="+encodeURIComponent(CAIRO_TZ)+
  "&details="+encodeURIComponent(event.details)+"&add="+encodeURIComponent(event.emails.join(","));
 window.open(url,"_blank","noopener");
}
function downloadIcs(){
 const event=selectedCalendarEvent();if(!event)return;
 const esc=t=>t.replace(/\\/g,"\\\\").replace(/;/g,"\\;").replace(/,/g,"\\,").replace(/\n/g,"\\n");
 const lines=["BEGIN:VCALENDAR","VERSION:2.0","PRODID:-//CourseTopia//Demo Scheduling//EN","BEGIN:VEVENT",
  "UID:"+Date.now()+"@coursetopia","DTSTAMP:"+new Date().toISOString().replace(/[-:]/g,"").replace(/\.\d+/,""),
  "DTSTART;TZID="+CAIRO_TZ+":"+event.start,"DTEND;TZID="+CAIRO_TZ+":"+event.end,
  "SUMMARY:"+esc(event.title),"DESCRIPTION:"+esc(event.details),
  ...event.emails.map(email=>"ATTENDEE;RSVP=TRUE:mailto:"+email),"END:VEVENT","END:VCALENDAR"];
 const blob=new Blob([lines.join("\r\n")],{type:"text/calendar"});
 const anchor=document.createElement("a");anchor.href=URL.createObjectURL(blob);anchor.download="coursetopia-demo.ics";
 document.body.appendChild(anchor);anchor.click();anchor.remove();
}

document.getElementById("adminEntry").onclick=()=>currentAdmin?openAdmin():showLogin();
document.getElementById("cancelLogin").onclick=()=>document.getElementById("loginModal").classList.remove("show");
document.getElementById("loginForm").onsubmit=async event=>{
 event.preventDefault();
 const button=event.submitter;
 setBusy(button,true,"Signing in…");setStatus("loginErr","",false);
 try{
  const {data,error}=await client.auth.signInWithPassword({
   email:document.getElementById("loginUser").value.trim(),
   password:document.getElementById("loginPass").value
  });
  if(error)throw error;
  document.getElementById("loginForm").reset();
  await activateAdmin(data.user);
 }catch(error){setStatus("loginErr",explainError(error),true);}
 finally{setBusy(button,false);}
};
document.getElementById("logout").onclick=signOut;
document.getElementById("backCustomer").onclick=()=>showView("customer");
document.getElementById("prev").onclick=()=>{pageStart=addDays(pageStart,-3);if(pageStart<fromISO(cairoToday()))pageStart=fromISO(cairoToday());renderCustomer();};
document.getElementById("next").onclick=()=>{pageStart=addDays(pageStart,3);if(addDays(pageStart,2)>maxDate)pageStart=addDays(maxDate,-2);renderCustomer();};
document.getElementById("continue").onclick=()=>{
 if(!selected)return;
 const slot=customerSlots.find(s=>s.slot_date===selected.date&&sqlTimeLabel(s.start_time)===selected.time);
 if(!slot)return;
 const d=fromISO(selected.date);
 document.getElementById("modalSlotText").textContent=`Chosen time: ${DAY_NAMES[d.getDay()]} ${dateLabel(d)} — ${selected.time} | ${slot.duration_minutes} min`;
 setStatus("formStatus","",false);document.getElementById("customerModal").classList.add("show");
};
document.getElementById("cancelModal").onclick=()=>document.getElementById("customerModal").classList.remove("show");
document.getElementById("customerForm").onsubmit=submitCustomerRequest;
document.getElementById("adminDate").onchange=event=>{adminDate=event.target.value;renderAdminSlots();};
document.getElementById("selAll").onclick=()=>setBaseHours(true);
document.getElementById("selNone").onclick=()=>setBaseHours(false);
document.getElementById("copyAll").onclick=copySlotsToAllDays;
document.getElementById("addTeam").onclick=addTeamMember;
document.getElementById("teamDate").onchange=async event=>{
 teamDate=event.target.value;
 try{await loadTeam()}catch(error){setStatus("teamStatus",explainError(error),true);}
};
document.getElementById("addAdmin").onclick=addAdmin;
document.getElementById("calCancel").onclick=()=>document.getElementById("calModal").classList.remove("show");
document.getElementById("calGoogle").onclick=openGoogleCalendar;
document.getElementById("calIcs").onclick=downloadIcs;
document.querySelectorAll(".tab").forEach(button=>button.onclick=async()=>{
 document.querySelectorAll(".tab").forEach(tab=>tab.classList.toggle("active",tab===button));
 document.querySelectorAll(".admin-section").forEach(section=>section.style.display=section.id===button.dataset.tab?"block":"none");
 try{
  if(button.dataset.tab==="customerSlots")await loadAdminSlots();
  if(button.dataset.tab==="teamAvailability")await loadTeam();
  if(button.dataset.tab==="requests")await loadRequests();
  if(button.dataset.tab==="admins"&&currentAdmin&&currentAdmin.role==="owner")await loadAdmins();
 }catch(error){setStatus("appStatus","Could not load admin data: "+explainError(error),true);}
});
document.querySelectorAll(".calmode").forEach(button=>button.onclick=()=>{
 calMode=button.dataset.mode;
 document.querySelectorAll(".calmode").forEach(item=>item.classList.toggle("active",item===button));
 renderTeamCalendar();renderTeam();
});

async function initialize(){
 const todayString=cairoToday();
 if(sent&&sent.date<todayString){
  sent=null;selected=null;
  try{sessionStorage.removeItem("ct_sent")}catch{}
 }
 const today=fromISO(todayString);maxDate=addDays(today,7);
 pageStart=today;adminDate=dateISO(today);teamDate=dateISO(today);
 if(sent){
  while(addDays(pageStart,2)<fromISO(sent.date))pageStart=addDays(pageStart,3);
  if(addDays(pageStart,2)>maxDate)pageStart=addDays(maxDate,-2);
 }
 document.getElementById("adminDate").min=dateISO(today);
 document.getElementById("adminDate").max=dateISO(maxDate);
 document.getElementById("adminDate").value=adminDate;
 document.getElementById("teamDate").min=dateISO(today);
 document.getElementById("teamDate").max=dateISO(maxDate);
 document.getElementById("teamDate").value=teamDate;
 if(!isConfigured()){
  const config=window.CT_SUPABASE_CONFIG;
  const message=!config||!config.url||!config.publishableKey||
   config.url.includes("YOUR_SUPABASE")||config.publishableKey.includes("YOUR_SUPABASE")
    ?"Add the Supabase Project URL and publishable key to supabase-config.js, then reload."
    :"The Supabase JavaScript library did not load. Check your internet connection and reload.";
  setStatus("appStatus",message,true);
  document.getElementById("continue").disabled=true;
  document.getElementById("adminEntry").disabled=true;
  return;
 }
 client=window.supabase.createClient(window.CT_SUPABASE_CONFIG.url,window.CT_SUPABASE_CONFIG.publishableKey);
 const {data,error}=await client.auth.getSession();
 if(error){setStatus("appStatus","Could not restore the Supabase session: "+explainError(error),true);return;}
 try{await loadCustomerSlots()}catch(loadError){setStatus("appStatus","Could not load available times: "+explainError(loadError),true);}
 if(data.session)await activateAdmin(data.session.user);
 client.auth.onAuthStateChange((_event,session)=>{
  window.setTimeout(()=>{
   if(!session){currentAdmin=null;showView("customer");return;}
   if(!currentAdmin||currentAdmin.user_id!==session.user.id)activateAdmin(session.user);
  },0);
 });
}
renderCustomer();
initialize().catch(error=>setStatus("appStatus","Application initialization failed: "+explainError(error),true));
