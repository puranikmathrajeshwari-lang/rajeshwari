const db=supabase.createClient(SUPABASE_URL,SUPABASE_KEY);
const $=s=>document.querySelector(s);
const STATUS=['Received','Diagnosing','Awaiting approval','Repairing','Ready','Delivered','Cancelled'];
const NEXT={Received:['Diagnosing'],Diagnosing:['Awaiting approval','Repairing'],'Awaiting approval':['Repairing'],Repairing:['Ready','Awaiting approval'],Ready:['Delivered','Repairing'],Delivered:[],Cancelled:[]};
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const rs=n=>'₹'+Number(n||0).toFixed(2);
const opt=(v,t=v)=>`<option value="${esc(v)}">${esc(t)}</option>`;
const today=()=>new Date().toLocaleDateString('en-CA');
const closed=j=>j.status==='Delivered'||j.status==='Cancelled';
const luhn=s=>[...s].reduce((a,c,i)=>{let n=+c*(i%2?2:1);return a+(n>9?n-9:n)},0)%10===0;
const say=(t='')=>{$('#msg').textContent=t;if(t)scrollTo(0,0)};
let jobs=[],techs=[],cur=null;

function show(v){say();$('#track').hidden=v!=='track';$('#staff').hidden=v!=='staff'}
document.querySelectorAll('nav button').forEach(b=>b.onclick=()=>show(b.dataset.v));
$('#shop').textContent=SHOP;

$('#tf').onsubmit=async e=>{e.preventDefault();say();$('#result').innerHTML='';
 const f=e.target.elements;
 const {data,error}=await db.rpc('track_job',{p_code:f.code.value,p_last4:f.last4.value});
 if(error)return say('Could not check right now. Please try again.');
 if(!data)return say('No job matches that code and number. Check your slip.');
 $('#result').innerHTML=`<article class="ticket"><h2>${esc(data.status)}</h2><p>${esc(data.model)}, job ${esc(data.code)}</p>
 <p>Promised: ${esc(data.due||'Not set yet')}<br>Estimate: ${rs(data.estimate)}<br>Bill so far: ${rs(data.total)}, advance ${rs(data.advance)}<br>${data.paid?'Paid':'To pay: '+rs(Math.max(data.total-data.advance,0))}</p>
 <ol>${(data.history||[]).map(h=>`<li>${esc(h.status)}, ${esc(new Date(h.at).toLocaleString('en-IN'))}</li>`).join('')}</ol></article>`};

async function load(){
 const [t,j]=await Promise.all([db.from('technicians').select('*').order('name'),db.from('jobs').select('*').order('id',{ascending:false}).limit(1000)]);
 if(t.error||j.error)return say((t.error||j.error).message);
 techs=t.data;jobs=j.data;draw()}
function draw(){
 const q=$('#q').value.trim().toLowerCase(),f=$('#f').value;
 const late=j=>!closed(j)&&j.status!=='Ready'&&j.due&&j.due<today();
 $('#sum').textContent=`${jobs.filter(j=>!closed(j)).length} open, ${jobs.filter(j=>j.status==='Ready').length} ready for pickup, ${jobs.filter(late).length} late`;
 const rows=jobs.filter(j=>(f==='All'||(f==='Open'?!closed(j):f==='Late'?late(j):j.status===f))&&[j.customer,j.phone,j.imei,j.code,j.model].join(' ').toLowerCase().includes(q));
 $('#list').innerHTML=rows.map(j=>`<button class="row ${late(j)?'late':''}" data-id="${j.id}"><b>${esc(j.code)}</b><span>${esc(j.customer)}, ${esc(j.model)}<br><small>${esc(techs.find(t=>t.id===j.technician_id)?.name||'Unassigned')}${j.due?', due '+esc(j.due):''}</small></span><em>${esc(j.status)}${late(j)?' (late)':''}</em></button>`).join('')||'<p>No job cards here.</p>'}
$('#f').innerHTML=['Open','Late','All',...STATUS].map(s=>opt(s)).join('');
$('#q').oninput=$('#f').onchange=draw;
$('#list').onclick=e=>{const b=e.target.closest('.row');if(b)edit(jobs.find(j=>j.id==b.dataset.id))};

function edit(j){
 say();cur=j;const f=$('#jf'),e=f.elements;f.reset();f.hidden=false;
 e.technician_id.innerHTML=opt('','Unassigned')+techs.map(t=>opt(t.id,t.name)).join('');
 e.status.innerHTML=(j?[j.status,...NEXT[j.status],...(closed(j)?[]:['Cancelled'])]:['Received']).map(s=>opt(s)).join('');
 $('#jt').textContent=j?'Job '+j.code:'New job card';
 if(j)for(const el of e){if(el.name&&el.name in j){if(el.type==='checkbox')el.checked=j[el.name];else el.value=j[el.name]??''}}
 $('#print').hidden=!j;f.scrollIntoView()}
$('#new').onclick=()=>edit(null);
$('#close').onclick=()=>$('#jf').hidden=true;

$('#jf').onsubmit=async ev=>{ev.preventDefault();say();
 const f=ev.target,btn=ev.submitter,row={};
 for(const el of f.elements)if(el.name)row[el.name]=el.type==='checkbox'?el.checked:el.value.trim();
 if(!luhn(row.imei))return say('IMEI is wrong. Dial *#06# and type all 15 digits again.');
 row.technician_id=row.technician_id?+row.technician_id:null;row.due=row.due||null;
 for(const k of ['estimate','parts','labour','advance'])row[k]=+row[k]||0;
 btn.disabled=true;
 // updated_at check stops one staff member overwriting another's change
 const r=cur?await db.from('jobs').update(row).eq('id',cur.id).eq('updated_at',cur.updated_at).select()
  :await db.from('jobs').insert(row).select();
 btn.disabled=false;
 if(r.error)return say(r.error.code==='23505'?'This IMEI already has an open job card.':r.error.message);
 if(!r.data.length){await load();return say('Someone else changed this job. Open it again.')}
 await load();edit(r.data[0]);say('Saved. Job code: '+r.data[0].code)};

$('#print').onclick=()=>{const j=cur,total=+j.parts + +j.labour;
 $('#slip').innerHTML=`<h2>${esc(SHOP)}</h2><h1>Job ${esc(j.code)}</h1><p>${esc(j.customer)}, ${esc(j.phone)}<br>${esc(j.model)}, IMEI ${esc(j.imei)}<br>Problem: ${esc(j.problem)}<br>Received with: ${esc(j.accessories||'Nothing noted')}<br>Status: ${esc(j.status)}<br>Promised: ${esc(j.due||'-')}</p>
 <p>Estimate ${rs(j.estimate)}<br>Parts ${rs(j.parts)}<br>Labour ${rs(j.labour)}<br>Total ${rs(total)}<br>Advance ${rs(j.advance)}<br>${j.paid?'Paid in full':'Balance '+rs(Math.max(total-j.advance,0))}</p>
 <p>Track at ${esc(location.origin)} with this code and the last 4 digits of your mobile.</p><p>Customer signature: ____________</p>`;
 print()};

$('#addtech').onclick=async()=>{const name=prompt('Technician name')?.trim();if(!name)return;
 const {error}=await db.from('technicians').insert({name});if(error)return say(error.message);
 await load();if(!$('#jf').hidden)$('#jf').elements.technician_id.add(new Option(name,techs.find(t=>t.name===name).id))};

$('#lf').onsubmit=async e=>{e.preventDefault();say();const f=e.target.elements;
 const {error}=await db.auth.signInWithPassword({email:f.email.value,password:f.password.value});
 if(error)return say(error.message);
 e.target.reset();session()};
$('#out').onclick=async()=>{await db.auth.signOut();jobs=[];$('#list').innerHTML=$('#slip').innerHTML='';$('#jf').reset();$('#jf').hidden=true;session()};
async function session(){
 const {data}=await db.auth.getSession();let ok=false;
 if(data.session){ok=(await db.rpc('is_staff')).data===true;if(!ok){say('This account is not approved as shop staff.');await db.auth.signOut()}}
 $('#lf').hidden=ok;$('#desk').hidden=!ok;if(ok)load()}
session();
