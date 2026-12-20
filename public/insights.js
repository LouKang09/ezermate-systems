'use strict';
const insightTabs={summary:'Summary',items:'Items',categories:'Categories',employees:'Employees',payments:'Payments',receipts:'Receipts',modifiers:'Modifiers',discounts:'Discounts',taxes:'Taxes',branches:'Branches'};
const mainMeasures={net:'Net sales',gross:'Gross sales',refunds:'Refunds',discounts:'Discounts',profit:'Gross profit'};
const labels={...mainMeasures,units:'Net quantity',cost:'Cost of goods',rewards:'Points used',orders:'Sales',refundCount:'Returns',tax:'Included tax',margin:'Margin',average:'Avg. sale',signups:'New members',collected:'Collected',when:'Date & time',employee:'Sold by',branch:'Branch',customer:'Customer',payment:'Method',type:'Event',reference:'Reference',group:'Group',rate:'Rate',unit:'Unit',sku:'SKU'};
const commonFields=['gross','refunds','discounts','rewards','net','cost','profit','margin','tax'];
const detailFields={
 summary:[...commonFields,'orders','refundCount','average'],
 items:['sku','unit','units','gross','refunds','discounts','net','cost','tax','profit','margin'],
 categories:['units','gross','refunds','discounts','net','cost','profit','margin','tax'],
 employees:['orders','average','signups',...commonFields],branches:['orders','average',...commonFields],
 payments:['orders','collected','refundCount','refunds','net'],
 receipts:['when','employee','branch','customer','payment','reference','type','net'],
 modifiers:['group','unit','units','gross','refunds','net'],
 discounts:['orders','discounts','refundCount','refunds','net'],
 taxes:['rate','net','tax']
};
const fieldTitle=(tab,k)=>({
 items:{discounts:'Discounts & points'},categories:{discounts:'Discounts & points'},receipts:{net:'Amount'},
 discounts:{orders:'Applied',discounts:'Discounted',refunds:'Reversed',net:'Net discount'},modifiers:{net:'After returns'},payments:{net:'Net amount'}
}[tab]?.[k]||labels[k]);
const displayValue=(k,v)=>v==null?'—':['rate','margin'].includes(k)?v+'%':typeof v==='number'&&!['orders','refundCount','units','signups'].includes(k)?money(v):String(v);
const shiftDate=(date,n)=>new Date(Date.parse(date)+n*86400000).toISOString().slice(0,10);
function datePair(mode){
 const now=day(),y=shiftDate(now,-1),m=now.slice(0,8)+'01',mon=shiftDate(now,-((new Date(now).getUTCDay()+6)%7)),prior=shiftDate(m,-1);
 const n=Math.round((Date.parse(to)-Date.parse(from))/86400000)+1;
 return ({today:[now,now],yesterday:[y,y],week:[mon,now],lastWeek:[shiftDate(mon,-7),shiftDate(mon,-1)],month:[m,now],lastMonth:[prior.slice(0,8)+'01',prior],seven:[shiftDate(now,-6),now],thirty:[shiftDate(now,-29),now],prev:[shiftDate(from,-n),shiftDate(to,-n)],next:[shiftDate(from,n),shiftDate(to,n)]})[mode];
}
let reportState;
function resetInsights(){
 reportState={tab:'summary',metric:'net',data:null,employee:'',start:'',end:'',interval:'hour',term:'',type:'',sort:'',desc:false,page:0,size:10,focus:-1};
}
resetInsights();
function resetGrid(){
 Object.assign(reportState,{page:0,term:'',type:'',sort:'',desc:false,focus:-1});
}
const reportBtn=(key,label,extra='')=>`<button type="button" data-insight="${key}" ${extra}>${label}</button>`;
async function showInsights(token){
 const s=reportState;
 content().innerHTML=loadingMarkup();
 const data=await api('/insights'+query({branch,from,to,employee:s.employee,start:s.start,end:s.end}));
 if(token!==version)return;
 resetGrid();s.data=data;
 if(s.lastFrom!==from||s.lastTo!==to){s.interval=from===to?'hour':'day';s.lastFrom=from;s.lastTo=to}
 const quick={custom:'Date shortcuts',today:'Today',yesterday:'Yesterday',week:'This week',lastWeek:'Last week',month:'This month',lastMonth:'Last month',seven:'Last 7 days',thirty:'Last 30 days'};
 content().innerHTML=page('Reports','Philippine time · '+(cat.branches.find(c=>c.id===branch)?.name||'All branches'),`<div class="op-tools">${reportBtn('reset','Reset filters')+reportBtn('export','Export CSV','class="primary"')}</div>`)+
 `<section class="card report-filters"><div class="period-pick">${reportBtn('prev','‹','aria-label="Previous period"')}<select aria-label="Date shortcuts" id="range-preset">${optionList(quick,'custom')}</select>${reportBtn('next','›','aria-label="Next period"')}</div>
 ${box('from','From',from,'date','required')+box('to','To',to,'date','required')}
 <label>Hours<select id="time-mode">${optionList({all:'All day',part:'Custom hours'},s.start?'part':'all')}</select></label>
 <label>Employee<select id="report-staff">${opt(data.staff,s.employee,'All employees')}</select></label>
 <div id="custom-time" ${s.start?'':'hidden'}>${box('start','Daily start',s.start||'08:00','time')+box('end','Daily end',s.end||'17:00','time')}${reportBtn('time','Set hours')}<small>Includes the end minute. Overnight ranges use both portions of each selected date.</small></div></section>
 <div id="insight-body" class="studio"></div>`;
 R('#range-preset').onchange=e=>{if(e.target.value!=='custom')setPeriod(...datePair(e.target.value))};
 const dateField=k=>R('.report-filters [name='+k+']');
 for(const key of ['from','to'])dateField(key).onchange=e=>{
   const v=e.target.value;if(!v)return;
   setPeriod(key==='from'?v:v<from?v:from,key==='to'?v:v>to?v:to);
 };
 R('#report-staff').onchange=e=>{s.employee=e.target.value;render()};
 R('#time-mode').onchange=e=>{
   const all=e.target.value==='all';R('#custom-time').hidden=all;
   if(all){s.start=s.end='';render()}
 };
 drawInsights();
}
function setPeriod(a,b){from=a;to=b;reportState.interval=a===b?'hour':'day';render()}
function timeRows(rows,interval){
 if(interval==='hour')return Array.from({length:24},(_,i)=>{
   const label=String(i).padStart(2,'0')+':00';
   return rows.find(r=>r.label===label)||emptyTotals(label);
 });
 const map=new Map();
 const labelFor=date=>interval==='month'?date.slice(0,7):interval==='week'?shiftDate(date,-((new Date(date).getUTCDay()+6)%7)):date;
 if((Date.parse(to)-Date.parse(from))/86400000<=730)for(let d=from;d<=to;d=shiftDate(d,1))map.set(labelFor(d),emptyTotals(labelFor(d)));
 for(const r of rows){
   const key=labelFor(r.label),entry=map.get(key)||emptyTotals(key);
   for(const k of Object.keys(entry))if(k!=='label')entry[k]+=Number(r[k]||0);
   entry.average=entry.orders?Math.round(entry.collected/entry.orders):0;
   entry.margin=entry.net?+(entry.profit*100/entry.net).toFixed(2):null;
   map.set(key,entry);
 }
 return [...map.values()].sort((a,b)=>a.label.localeCompare(b.label));
}
function emptyTotals(label){
 return {label,net:0,cost:0,tax:0,orders:0,refundCount:0,collected:0,gross:0,refunds:0,discounts:0,rewards:0,profit:0,average:0,margin:null};
}
function groupedRows(){
 const {data,tab,interval}=reportState;
 return tab==='summary'?timeRows(interval==='hour'?data.hourly:data.daily,interval):data[tab];
}
const intervalChooser=()=>`<select aria-label="Group by" id="report-interval">${optionList({hour:'Hour of day',day:'Daily',week:'Weekly',month:'Monthly'},reportState.interval)}</select>`;
function amountChart(rows,key,title,choices=['area','line','bar']){
 return EzAppearance.chart(rows,'label',key,choices[0],title,choices);
}
function insightHeader(){
 const s=reportState,{data:r,tab:t,metric,interval}=s;
 if(t==='summary'){
   const cards=Object.entries(mainMeasures).map(([k,label])=>{
     const past=r.previous[k],diff=r.total[k]-past;
     const change=past?(diff>0?'+':'')+(100*diff/Math.abs(past)).toFixed(1)+'%':'';
     return reportBtn(k,`<span>${label}</span><b>${money(r.total[k])}</b><small>${change} ${past?'vs':'Prior'} ${money(past)}</small>`,`aria-pressed="${metric===k}"`);
   }).join('');
   return `<div class="report-metrics">${cards}</div>
   <section class="card report-plot"><div class="section-line"><h2>${mainMeasures[metric]}</h2>${intervalChooser()}</div>
   ${amountChart(groupedRows(),metric,'Compared above with '+shiftDate(from,-(1+(Date.parse(to)-Date.parse(from))/86400000))+' – '+shiftDate(from,-1))}
   <div class="summary-line"><span>${r.total.orders} sales</span><span>Average ${money(r.total.average)}</span><span>Points used ${money(r.total.rewards)}</span><span>Margin ${displayValue('margin',r.total.margin)}</span></div></section>`;
 }
 if(t==='items'){
   const top=r.items.slice(0,5),selected=top[s.focus];
   if(!top.length)return '';
   const values=new Map();
   for(const row of selected?[selected]:top)for(const [key,val] of Object.entries(row.trend)){
     const label=interval==='hour'?key.slice(-2)+':00':key.slice(0,10);
     values.set(label,(values.get(label)||0)+val);
   }
   const rows=timeRows([...values].map(([label,net])=>({label,net})),interval);
   return `<div class="leader-grid"><section class="card"><div class="section-line"><h2>Top 5 · Net sales</h2>${reportBtn('all-top','All five')}</div>
     ${top.map((p,i)=>`<button class="leader-row" data-leader="${i}" aria-pressed="${i===s.focus}"><span>${i+1}</span><b>${esc(p.label)}<small>${p.units} ${p.unit}</small></b><strong>${money(p.net)}</strong></button>`).join('')}</section>
     <section class="card report-plot"><div class="section-line"><h2>${esc(selected?.label||'Top items combined')}</h2>${intervalChooser()}</div>
     ${amountChart(rows,'net','Net sales',['line','bar','area'])}</section></div>
     ${top.every(x=>x.net>=0)&&top.some(x=>x.net>0)?'<details class="card"><summary>Top five share · pie, donut or bar</summary>'+amountChart(top,'net','Top five only',['pie','donut','bar'])+'</details>':''}`;
 }
 if(t==='receipts')return `<div class="studio-tabs">${['','Sale','Refund'].map(k=>reportBtn('receipt-type',(k||'All events')+' · '+(k==='Sale'?r.total.orders:k==='Refund'?r.total.refundCount:r.receipts.length),`data-type="${k}" aria-pressed="${s.type===k}"`)).join('')}</div>`;
 if(t==='taxes'){
   const sum=fn=>r.taxes.filter(fn).reduce((v,x)=>v+x.net,0);
   return `<div class="metrics">${cell('With included tax',money(sum(x=>x.rate>0)),'Tax portion '+money(r.total.tax))}${cell('No tax or zero rate',money(sum(x=>x.rate===0)),'Legacy unclassified '+money(sum(x=>x.legacy)))}${cell('Net sales',money(r.total.net),'Includes configured taxes')}</div>`;
 }
 const rows=r[t];
 if(!rows.length)return '';
 return `<section class="card report-plot"><h2>${insightTabs[t]} · top 8</h2>${amountChart(rows.slice(0,8),'net',fieldTitle(t,'net'),rows.slice(0,8).some(r=>r.net<0)?['bar','line']:['bar','pie','donut'])}</section>`;
}
function visibleCols(){
 const {tab}=reportState;
 try{
   const stored=JSON.parse(localStorage.getItem('ez.columns.'+user.id+'.'+tab));
   const cols=detailFields[tab].filter(k=>stored?.includes(k));if(cols.length)return cols;
 }catch{}
 return detailFields[tab];
}
function detailRows(){
 const s=reportState;
 const rows=groupedRows().filter(row=>(!s.type||row.type===s.type)&&(!s.term||[row.label,row.id,...detailFields[s.tab].map(k=>row[k])].some(v=>String(v??'').toLowerCase().includes(s.term))));
 const k=s.sort;
 if(k)rows.sort((a,b)=>(s.desc?-1:1)*(typeof a[k]==='number'&&typeof b[k]==='number'?a[k]-b[k]:String(a[k]).localeCompare(String(b[k]),'en',{numeric:true})));
 return rows;
}
function groupHeading(tab){
 return ({summary:{week:'Week starting',day:'Date',hour:'Hour',month:'Month'}[reportState.interval],items:'Item',payments:'Payment',receipts:'Receipt',modifiers:'Option',categories:'Category',taxes:'Tax label',employees:'Employee',branches:'Branch',discounts:'Discount'})[tab];
}
function drawInsights(){
 const s=reportState,t=s.tab;
 const hint={summary:'Gross profit subtracts included tax and cost of goods from net sales. Comparisons use the preceding period of equal length.',items:'Discounts include redeemed points. Select a top item to see its trend.',categories:'Quantity combines selling units. See Items for the unit breakdown.',employees:'Returns follow the original seller. Signups count new customers added at the register.',payments:'Amounts include configured taxes.',modifiers:'Option charges are included in item sales. Values are before ticket discounts.',discounts:'Each return reverses the original discount. Points are reported separately.',taxes:'Configured rates are included in selling prices. Older receipts without recorded tax settings remain unclassified.',receipts:'Sales and refunds appear on the date each occurred. Select a receipt to view or print it.'};
 R('#insight-body').innerHTML=fileTabs(insightTabs,t,'report-view')+insightHeader()+`<section class="card"><div class="section-line"><h2>${insightTabs[t]} · Details</h2>
 <div class="op-tools"><input type="search" id="filter-report" value="${esc(s.term)}" placeholder="Search rows" aria-label="Search report">${reportBtn('columns','Columns')}</div></div>
 <p class="small muted">${hint[t]||'Compare sales by location.'}</p><div id="report-rows"></div></section>`;
 R('#filter-report').oninput=e=>{s.term=e.target.value.toLowerCase().trim();s.page=0;renderDetails()};
 if(R('#report-interval'))R('#report-interval').onchange=e=>{s.interval=e.target.value;s.page=0;drawInsights()};
 renderDetails();
}
function renderDetails(){
 const s=reportState,t=s.tab,rows=detailRows(),cols=visibleCols();
 const head=(key,title)=>`<button class="studio-sort" data-col="${key}">${esc(title)} ${s.sort===key?s.desc?'↓':'↑':''}</button>`;
 s.page=Math.min(s.page,Math.max(0,Math.ceil(rows.length/s.size)-1));
 R('#report-rows').innerHTML=rows.length?studioTable([head('label',groupHeading(t)),...cols.map(k=>head(k,fieldTitle(t,k)))],
   rows.slice(s.page*s.size,(s.page+1)*s.size).map(x=>[t==='receipts'?`<button data-receipt="${x.id}">${esc(x.label)}</button>`:esc(x.label),...cols.map(k=>esc(displayValue(k,x[k]))) ]))+pager(s,rows.length,'report'):empty('No matching activity. Check the branch, employee and time range.');
 if(R('#report-size'))R('#report-size').onchange=e=>{s.size=+e.target.value;s.page=0;renderDetails()};
}
document.addEventListener('click',e=>{
 const btn=e.target.closest('button');if(!btn||view!=='reports'||platform||!canView('reports'))return;
 const a=btn.dataset,s=reportState,t=s.tab,k=a.insight;
 if(a.reportView){s.tab=a.reportView;resetGrid();drawInsights();return}
 if(a.leader!==undefined){s.focus=+a.leader;drawInsights()}
 if(a.col){s.desc=a.col===s.sort?!s.desc:false;s.sort=a.col;s.page=0;renderDetails()}
 if(a.reportPage){s.page+=+a.reportPage;renderDetails()}
 if(!k)return;
 if(Object.hasOwn(mainMeasures,k)){s.metric=k;drawInsights();return}
 if(k==='prev'||k==='next')setPeriod(...datePair(k));
 if(k==='reset'){resetInsights();reportState.tab=t;from=to=day();render()}
 if(k==='time'){
   const start=R('#custom-time [name=start]').value,end=R('#custom-time [name=end]').value;
   if(!start||!end)return toast('Set both times');
   s.start=start;s.end=end;render();
 }
 if(k==='all-top'){s.focus=-1;drawInsights()}
 if(k==='receipt-type'){s.type=a.type;s.page=0;drawInsights()}
 if(k==='columns'){
   const cols=visibleCols();
   retailDialog('Displayed columns',detailFields[t].map(c=>tick('column',fieldTitle(t,c),cols.includes(c),c)).join(''),(b,f)=>{
     const selected=new FormData(f).getAll('column');
     if(!selected.length)throw Error('Keep at least one column.');
     localStorage.setItem('ez.columns.'+user.id+'.'+t,JSON.stringify(selected));renderDetails();
   },'Apply');
 }
 if(k==='export'){
   const cols=visibleCols(),rows=detailRows();
   downloadRows([['Report',insightTabs[t]],['Filter',s.term||'All rows',s.type||''],['Branch',cat.branches.find(x=>x.id===branch)?.name||'All branches'],['From',from,'To',to],['Hours',s.start||'00:00',s.end||'23:59'],['Employee',s.data.staff.find(x=>x.id===s.employee)?.name||'All employees'],['Currency','PHP'],
    [groupHeading(t),...cols.map(c=>fieldTitle(t,c))],...rows.map(x=>[x.id||x.label,...cols.map(c=>typeof x[c]==='number'&&displayValue(c,x[c]).includes('₱')?(x[c]/100).toFixed(2):displayValue(c,x[c]))])],'ezermate-'+t+'-'+from+'-'+to+'.csv');
 }
});
