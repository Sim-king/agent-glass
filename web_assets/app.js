'use strict';
const $=s=>document.querySelector(s);
const icons={
  cleanup:'<path d="M3 5h10M6 5V3.5a1 1 0 0 1 1-1h2a1 1 0 0 1 1 1V5M5 5l.6 7.5a1 1 0 0 0 1 .9h2.8a1 1 0 0 0 1-.9L11 5"/>',
  refresh:'<path d="M13 6a5.5 5.5 0 1 0 .2 4M13 2v4H9"/>',
  check:'<path d="M3.2 8.4 6.5 11.6 12.8 4.8"/>',
  pin:'<rect x="1.5" y="2.5" width="13" height="11" rx="2"/><rect x="8" y="6.8" width="4.6" height="4.4" rx="1"/>',
  orb:'<circle cx="8" cy="8" r="5.5"/><circle cx="8" cy="8" r="2"/>',
 settings:'<path d="m6 2 .7-1h2.6L10 2l1.4.8 1.3.1L14 5.2l-.6 1.2v1.2l.6 1.2-1.3 2.3-1.3.1L10 12l-.7 1H6.7L6 12l-1.4-.8-1.3-.1L2 8.8l.6-1.2V6.4L2 5.2l1.3-2.3 1.3-.1Z"/><circle cx="8" cy="7" r="2"/>',
 close:'<path d="m4 4 8 8M12 4l-8 8"/>',
 chevron:'<path d="m6 3 5 5-5 5"/>',
 down:'<path d="m4 6 4 4 4-4"/>',
 up:'<path d="m4 10 4-4 4 4"/>'
};
const svg=name=>{const n=document.createElementNS('http://www.w3.org/2000/svg','svg');n.setAttribute('viewBox','0 0 16 16');n.innerHTML=icons[name];return n;};
const el=(tag,cls,text)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n;};
const set=(node,text)=>{const value=String(text??'');if(node.textContent!==value)node.textContent=value;};
const definitions=[['tokens','Tokens 用量','T'],['quotas','额度与余额','◈'],['ssh','SSH 服务器','↗']];
const sections={};
let state=null,prefs={theme:'dark',glass:'acrylic',style:'default',shadePins:['lowest','ssh'],ackOfflineSsh:[],expanded:{tokens:true,quotas:true,ssh:true}},ready=false,polling=false,toastTimer;
let windowMode='main',popoverTab='agent',popShowAll={agent:false,quotas:false,usage:false,ssh:false},popOpenRows={};
let popFilter={usage:'',ssh:''},lockedTrendDay=null,selectedHmDay=null,floatShaded=false,lowestQuotaProvider=null;
let last={},disconnected=false,miniFitTimer=null,pollTimer=null,hostVisible=true;
let modalKind=null,draggingOpacity=false,sshPending=false,donutMaskSeq=0;
const diskCheckingIds=new Set();
let diskCheckAllPending=false;
let manualRefreshPending=false,wasRefreshing=false,refreshDoneTimer=null;

function setKpiValue(node,text){
 const value=String(text??'');
 if(!node||node.textContent===value)return;
 const prev=node.textContent;
 node.textContent=value;
 if(prev&&prev!=='—'&&value&&value!=='—'){
  node.classList.remove('kpi-tick');
  void node.offsetWidth;
  node.classList.add('kpi-tick');
 }
}
function makeTideWait(text){
 const row=el('div','wait-row'),loader=el('span','tide-loader');
 loader.setAttribute('aria-hidden','true');
 loader.append(el('i','tide-track'),el('i','tide-arc'));
 row.append(loader,el('span','muted',text));
 return row;
}
function positionGlide(container,glideEl,activeEl,instant=false){
 if(!container||!glideEl||!activeEl)return;
 const apply=()=>{
  const w=activeEl.offsetWidth,x=activeEl.offsetLeft;
  if(w<=0){glideEl.style.opacity='0';return;}
  if(instant)glideEl.style.transition='none';
  else{
   container.dataset.glassMoving='1';
   clearTimeout(container._lgMoveTimer);
   container._lgMoveTimer=setTimeout(()=>{delete container.dataset.glassMoving;},280);
  }
  container.classList.add('has-glide');
  glideEl.style.width=w+'px';
  glideEl.style.transform=`translateX(${x}px)`;
  glideEl.style.opacity='1';
  if(instant){void glideEl.offsetWidth;glideEl.style.transition='';}
 };
 if(activeEl.offsetWidth>0)apply();
 else requestAnimationFrame(apply);
}
function attachSegmentGlide(seg,selector='.selected'){
 if(!seg)return null;
 let glide=seg.querySelector('.seg-glide');
 if(!glide){glide=el('span','seg-glide');glide.setAttribute('aria-hidden','true');seg.prepend(glide);}
 const sync=(instant=false)=>positionGlide(seg,glide,seg.querySelector(selector),instant);
 requestAnimationFrame(()=>sync(true));
 return sync;
}
function makeHoldConfirmButton({label,holdingLabel='继续按住以确认…',holdHint='按住 0.8s 确认',className='pill danger-pill hold-btn',durationMs=800,onConfirm}){
 const btn=el('button',className);btn.type='button';
 const labelEl=el('span','hold-label',label);btn.append(labelEl);
 let rafId=0,startTs=0,holding=false,hintTimer=null;
 const resetVisual=()=>{
  holding=false;cancelAnimationFrame(rafId);rafId=0;
  btn.classList.remove('is-holding','is-near');
  btn.style.setProperty('--hold-p','0');
 };
 const flashHint=()=>{
  set(labelEl,holdHint);
  btn.classList.remove('is-hint');void btn.offsetWidth;btn.classList.add('is-hint');
  clearTimeout(hintTimer);
  hintTimer=setTimeout(()=>{set(labelEl,label);btn.classList.remove('is-hint');},1400);
 };
 const step=()=>{
  if(!holding)return;
  const p=Math.min(1,(performance.now()-startTs)/durationMs);
  btn.style.setProperty('--hold-p',p.toFixed(3));
  btn.classList.toggle('is-near',p>=0.72);
  if(p>=1){
   resetVisual();
   set(labelEl,label);
   btn.disabled=true;
   onConfirm();
   return;
  }
  rafId=requestAnimationFrame(step);
 };
 const begin=()=>{
  if(btn.disabled||holding)return;
  clearTimeout(hintTimer);btn.classList.remove('is-hint');
  holding=true;startTs=performance.now();
  btn.classList.add('is-holding');
  set(labelEl,holdingLabel);
  rafId=requestAnimationFrame(step);
 };
 const cancel=()=>{
  if(!holding)return;
  const held=performance.now()-startTs;
  resetVisual();
  if(held<220)flashHint();
  else set(labelEl,label);
 };
 btn.addEventListener('pointerdown',e=>{if(e.button===0){e.preventDefault();try{btn.setPointerCapture(e.pointerId);}catch{}begin();}});
 btn.addEventListener('pointerup',cancel);
 btn.addEventListener('pointercancel',cancel);
 btn.addEventListener('lostpointercapture',cancel);
 btn.addEventListener('keydown',e=>{if(!e.repeat&&(e.key===' '||e.key==='Enter')){e.preventDefault();begin();}});
 btn.addEventListener('keyup',e=>{if(e.key===' '||e.key==='Enter'){e.preventDefault();cancel();}});
 btn.addEventListener('blur',cancel);
 return btn;
}
function makeChipInput(initialCsv,{defaults=['antigravity','CodexSimulations'],placeholder='回车添加自定义关键词…'}={}){
 const box=el('div','chip-box');
 const defaultSet=new Set(defaults.map(d=>d.toLowerCase()));
 for(const d of defaults){
  const chip=el('span','chip-item is-default',d);
  chip.title='内置已识别关键词';
  box.append(chip);
 }
 let custom=String(initialCsv||'').split(/[,;\n，；]+/).map(s=>s.trim()).filter(Boolean);
 custom=[...new Map(custom.filter(s=>!defaultSet.has(s.toLowerCase())).map(s=>[s.toLowerCase(),s])).values()];
 const inp=document.createElement('input');
 inp.type='text';inp.className='chip-input';inp.placeholder=placeholder;
 const shake=()=>{box.classList.remove('is-shake');void box.offsetWidth;box.classList.add('is-shake');};
 const syncChips=()=>{
  for(const n of [...box.querySelectorAll('.chip-item:not(.is-default)')])n.remove();
  for(const kw of custom){
   const chip=el('span','chip-item'),txt=el('span','',kw),rm=el('button','chip-rm','×');
   rm.type='button';rm.setAttribute('aria-label','移除 '+kw);
   rm.onclick=e=>{e.stopPropagation();custom=custom.filter(x=>x!==kw);syncChips();inp.focus();};
   chip.append(txt,rm);box.insertBefore(chip,inp);
  }
 };
 const tryAdd=raw=>{
  const val=String(raw||'').trim();if(!val)return;
  const low=val.toLowerCase();
  if(defaultSet.has(low)||custom.some(c=>c.toLowerCase()===low)){shake();inp.value='';return;}
  custom.push(val);inp.value='';syncChips();
 };
 inp.addEventListener('keydown',e=>{
  if(e.isComposing||e.keyCode===229)return;
  if(e.key==='Enter'||e.key===','||e.key==='，'){
   e.preventDefault();tryAdd(inp.value);
  }else if(e.key==='Backspace'&&!inp.value&&custom.length){
   custom.pop();syncChips();
  }
 });
 inp.addEventListener('blur',()=>{if(inp.value.trim())tryAdd(inp.value);});
 box.addEventListener('click',()=>inp.focus());
 box.append(inp);syncChips();
 return {
  element:box,
  getValue(){
   const extra=inp.value.trim();
   const list=[...custom];
   if(extra&&!defaultSet.has(extra.toLowerCase())&&!list.some(c=>c.toLowerCase()===extra.toLowerCase()))list.push(extra);
   return list.join(', ');
  }
 };
}

function calcMiniHeight(){
 const headerH=$('#drag')?.offsetHeight||48;
 const tabsH=$('#pop-tabs')?.offsetHeight||36;
 const footH=$('footer')?.offsetHeight||35;
 const cardH=$('#pop-view')?.scrollHeight||160;
 return Math.min(560,Math.max(296,Math.ceil(headerH+tabsH+cardH+footH+26)));
}
function scheduleMiniFit(){
 if(windowMode!=='popover')return;
 clearTimeout(miniFitTimer);
 miniFitTimer=setTimeout(()=>call('fit',{height:calcMiniHeight()}),35);
}

const colLeft=el('div','bento-col'),colRight=el('div','bento-col');
colLeft.id='col-left';colRight.id='col-right';
$('#sections').append(colLeft,colRight);

for(const [key,title,symbol] of definitions){
 const section=el('section','section');section.dataset.key=key;
 const head=el('button','section-head');head.type='button';head.setAttribute('aria-controls','body-'+key);head.setAttribute('aria-keyshortcuts',String(definitions.findIndex(d=>d[0]===key)+1));
 const mark=el('span','symbol',symbol),heading=el('div','heading'),name=el('h2','',title),summary=el('p','summary','正在读取…'),badge=el('span','badge','—'),chev=svg('chevron');chev.classList.add('chevron');
 heading.append(name,summary);head.append(mark,heading,badge,chev);
 const fold=el('div','fold'),clip=el('div','clip'),body=el('div','section-body');body.id='body-'+key;clip.append(body);fold.append(clip);section.append(head,fold);
 (key==='tokens'?colLeft:colRight).append(section);
 sections[key]={section,head,summary,badge,fold,body};
 head.addEventListener('click',()=>{
  const wasCompact=Boolean(prefs.compact);
  const wasOpen=!wasCompact&&Boolean(prefs.expanded[key]);
  if(wasCompact){
   prefs.expanded=Object.fromEntries(definitions.map(d=>[d[0],false]));
  }
  prefs.compact=false;
  prefs.expanded[key]=!wasOpen;
  applyPrefs();
  savePrefs({compact:false,expanded:prefs.expanded});
 });
}

const trendCard=(()=>{
 const section=el('section','section');section.dataset.key='trend';
 const head=el('button','section-head');head.type='button';head.setAttribute('aria-controls','body-trend');head.setAttribute('aria-keyshortcuts','4');
 const mark=el('span','symbol','7D'),heading=el('div','heading'),name=el('h2','','近 7 天用量趋势'),summary=el('p','summary','正在读取…'),badge=el('span','badge','—'),chev=svg('chevron');chev.classList.add('chevron');
 heading.append(name,summary);head.append(mark,heading,badge,chev);
 const fold=el('div','fold'),clip=el('div','clip'),body=el('div','section-body');body.id='body-trend';clip.append(body);fold.append(clip);section.append(head,fold);
 colLeft.append(section);
 head.addEventListener('click',()=>{
  const open=!(prefs.expanded?.trend!==false);
  prefs.compact=false;
  prefs.expanded={...prefs.expanded,trend:open};
  applyPrefs();
  savePrefs({compact:false,expanded:prefs.expanded});
 });
 return {section,head,summary,badge,fold,body};
})();
const heatmapCard=(()=>{
 const section=el('section','section');section.dataset.key='heatmap';
 const head=el('button','section-head');head.type='button';head.setAttribute('aria-controls','body-heatmap');head.setAttribute('aria-keyshortcuts','5');
 const mark=el('span','symbol','▦'),heading=el('div','heading'),name=el('h2','','用量热力图'),summary=el('p','summary','正在整理历史记录…'),badge=el('span','badge','—'),chev=svg('chevron');chev.classList.add('chevron');
 heading.append(name,summary);head.append(mark,heading,badge,chev);
 const fold=el('div','fold'),clip=el('div','clip'),body=el('div','section-body');body.id='body-heatmap';clip.append(body);fold.append(clip);section.append(head,fold);
 colLeft.append(section);
 head.addEventListener('click',()=>{
  const open=!(prefs.expanded?.heatmap!==false);
  prefs.compact=false;
  prefs.expanded={...prefs.expanded,heatmap:open};
  applyPrefs();
  savePrefs({compact:false,expanded:prefs.expanded});
 });
 return {section,head,summary,badge,fold,body};
})();
let wangPetCount=0,wangPetTimer=null,wangBubbleTimer=null,wangBubbleHover=false,wangLastMood='chill';
let ballDragState=null,hubDragState=null,lastBallExpandAt=0,platterCollapseTimer=null,platterHubTimer=null;
let ballHoverTimer=null,platterLeaveTimer=null,platterOpenedAt=0,hoverCooldownUntil=0;
let platterCardKind=null,platterCardOpen=false,platterCardSide='left',platterCardHoverTimer=null,platterCardRenderKey='';
function prefersReducedMotion(){
 return Boolean(window.matchMedia&&window.matchMedia('(prefers-reduced-motion: reduce)').matches);
}
function cancelBallHoverExpand(){
 clearTimeout(ballHoverTimer);ballHoverTimer=null;
}
function cancelPlatterAutoCollapse(){
 clearTimeout(platterLeaveTimer);platterLeaveTimer=null;
}
function schedulePlatterAutoCollapse(ms=320){
 cancelPlatterAutoCollapse();
 if(windowMode!=='float'||floatShaded||hubDragState?.dragged)return;
 const wait=Math.max(ms,platterOpenedAt+650-Date.now());
 platterLeaveTimer=setTimeout(()=>{
  platterLeaveTimer=null;
  if(windowMode==='float'&&!floatShaded&&!hubDragState?.dragged){
   collapseToFloatBall(false,false);
  }
 },wait);
}
function expandFromFloatBall(){
 const now=Date.now();
 if(now-lastBallExpandAt<180)return;
 lastBallExpandAt=now;
 cancelBallHoverExpand();
 cancelPlatterAutoCollapse();
 clearTimeout(platterCollapseTimer);platterCollapseTimer=null;
 if(windowMode==='float'&&floatShaded){
  if(window.pywebview?.api){
   // Wait for native resize to 384x384 before blooming so there is zero clip or double animation
   call('set_shade',{shaded:false});
  }else{
   applyShadeUI(false);
  }
 }
}
function collapseToFloatBall(immediate=false,manual=true){
 if(windowMode!=='float'||floatShaded)return;
 cancelBallHoverExpand();
 cancelPlatterAutoCollapse();
 clearTimeout(platterCardHoverTimer);platterCardHoverTimer=null;
 clearTimeout(platterCollapseTimer);platterCollapseTimer=null;
 hoverCooldownUntil=Date.now()+(manual?650:320);
 closePlatterCardUI(false);
 const platter=$('#orbital-platter');
 if(immediate||prefersReducedMotion()||!platter){
  applyShadeUI(true);
  call('set_shade',{shaded:true});
  return;
 }
 platter.classList.remove('is-open');
 platter.classList.add('is-collapsing');
 platterCollapseTimer=setTimeout(()=>{
  platterCollapseTimer=null;
  platter.classList.remove('is-collapsing');
  applyShadeUI(true);
  call('set_shade',{shaded:true});
 },215);
}
function openMainAndJump(kind){
 clearTimeout(platterCollapseTimer);platterCollapseTimer=null;
 clearTimeout(platterCardHoverTimer);platterCardHoverTimer=null;
 closePlatterCardUI(false);
 applyModeUI('main',false);
 call('set_mode',{mode:'main'});
 if(kind==='cleanup'){setTimeout(()=>showCleanup(),90);return;}
 if(kind==='settings'){setTimeout(()=>showSettings(),90);return;}
 if(kind&&kind!=='main'){
  setTimeout(()=>jumpToKpi(kind),90);
 }
}
function setPlatterSideUI(side){
 platterCardSide=(side==='right')?'right':'left';
 const platter=$('#orbital-platter');
 if(platter)platter.dataset.cardSide=platterCardSide;
}
function syncSelectedWedge(){
 for(const [id,item]of Object.entries(orbPodEls)){
  const on=Boolean(platterCardOpen&&platterCardKind===id);
  item.pod?.classList.toggle('is-selected',on);
  item.wedge?.classList.toggle('is-selected',on);
 }
}
function closePlatterCardUI(notifyHost=true){
 clearTimeout(platterCardHoverTimer);platterCardHoverTimer=null;
 const wasOpen=platterCardOpen;
 platterCardOpen=false;
 platterCardKind=null;
 platterCardRenderKey='';
 const card=$('#platter-card');
 if(card){
  card.classList.remove('is-open');
  card.setAttribute('aria-hidden','true');
 }
 syncSelectedWedge();
 if(notifyHost&&wasOpen&&windowMode==='float'&&!floatShaded){
  call('set_platter_card',{open:false});
 }
}
function applyPlatterCardState(openFlag,side){
 if(side)setPlatterSideUI(side);
 const card=$('#platter-card');
 if(!card)return;
 if(openFlag&&windowMode==='float'&&!floatShaded&&platterCardKind){
  platterCardOpen=true;
  renderPlatterDetailCard(platterCardKind,state,true);
  card.setAttribute('aria-hidden','false');
  requestAnimationFrame(()=>card.classList.add('is-open'));
  syncSelectedWedge();
 }else if(!openFlag){
  platterCardOpen=false;
  card.classList.remove('is-open');
  card.setAttribute('aria-hidden','true');
  syncSelectedWedge();
 }
}
function openPlatterCard(kind){
 if(!kind||windowMode!=='float'||floatShaded)return;
 cancelPlatterAutoCollapse();
 const alreadyOpen=platterCardOpen;
 platterCardKind=kind;
 platterCardOpen=true;
 renderPlatterDetailCard(kind,state,true);
 syncSelectedWedge();
 const card=$('#platter-card');
 if(alreadyOpen||!window.pywebview?.api){
  if(card){
   card.setAttribute('aria-hidden','false');
   requestAnimationFrame(()=>card.classList.add('is-open'));
  }
 }else{
  call('set_platter_card',{open:true});
 }
}
function schedulePlatterCardOpen(kind){
 if(!kind||windowMode!=='float'||floatShaded||hubDragState?.dragged)return;
 clearTimeout(platterCardHoverTimer);
 if(platterCardOpen&&platterCardKind===kind)return;
 const delay=platterCardOpen?45:130;
 platterCardHoverTimer=setTimeout(()=>{
  platterCardHoverTimer=null;
  if(windowMode==='float'&&!floatShaded&&!hubDragState?.dragged){
   openPlatterCard(kind);
  }
 },delay);
}
function renderPlatterDetailCard(kind,data,force=false){
 const card=$('#platter-card');
 if(!card||!kind)return;
 const spec=ORBITAL_SPECS.find(s=>s.id===kind)||ORBITAL_SPECS[0];
 const snapKey=JSON.stringify({
  kind,
  t:data?.tokens?.total,a:data?.tokens?.active_ts,s:data?.tokens?.sources,m:data?.tokens?.models?.slice(0,3),
  q:data?.quotas,b:data?.balance,ssh:data?.ssh,ack:prefs.ackOfflineSsh,h:data?.sources_health,r:data?.refreshing,
  stale:quotaOverview(data||{}).failedProviders.map(p=>p.provKey),dsOld:balanceOutdated(data),
  e:data?.errors,st:prefs.style,th:prefs.theme
 });
 if(!force&&platterCardRenderKey===snapKey)return;
 platterCardRenderKey=snapKey;
 card.dataset.hue=spec.hue;
 card.dataset.pod=kind;

 const head=el('div','pcard-head');
 const dot=el('i','pcard-swatch');
 const titleWrap=el('div','pcard-title-wrap');
 const titleEl=el('strong','pcard-title',spec.label);
 const badgeEl=el('span','pcard-badge','');
 titleWrap.append(titleEl);
 head.append(dot,titleWrap,badgeEl);

 const body=el('div','pcard-body');
 const foot=el('div','pcard-foot');

 const addFootBtn=(label,primary,fn)=>{
  const b=el('button','mini-btn'+(primary?' primary':''),label);b.type='button';
  b.onclick=e=>{e.stopPropagation();fn();};
  foot.append(b);
 };

 if(kind==='tokens'){
  const tot=data?.tokens?.total;
  const live=getLiveAgents(data?.tokens);
  set(titleEl,'今日用量');
  set(badgeEl,formatCnTokens(tot));
  if(live.length)badgeEl.dataset.tone='ok';
  const sources=Object.entries(data?.tokens?.sources||{}).filter(([,v])=>Number(v)>0).sort((a,b)=>b[1]-a[1]);
  const liveMap=new Map(live.map(x=>[x.name,x.ts]));
  if(sources.length){
   const maxV=Math.max(sources[0][1],1);
   for(const [name,val]of sources.slice(0,5)){
    const row=el('div','pcard-meter');
    const top=el('div','pcard-meter-top');
    const left=el('span','pcard-name');
    left.append(document.createTextNode(name));
    if(liveMap.has(name))left.append(makeLivePulse(liveMap.get(name),`${name} 活跃写入中`));
    top.append(left,el('strong','pcard-val',formatCnTokens(val)));
    const bar=el('div','pcard-bar'),fill=el('span','pcard-fill');
    fill.style.width=Math.max(4,Math.round((val/maxV)*100))+'%';
    fill.dataset.tone='ok';
    bar.append(fill);
    row.append(top,bar);
    body.append(row);
   }
  }else{
   body.append(el('p','pcard-note','今日暂无本机消耗记录'));
  }
  const topM=topModelsSummary(data?.tokens?.models);
  if(topM)body.append(el('p','pcard-subline',topM));
  addFootBtn('近 7 天明细',true,()=>openMainAndJump('tokens'));
 }else if(kind==='quotas'){
  set(titleEl,'额度概览');
  const ov=quotaOverview(data||{});
  const current=ov.current[0]?.meter;
  set(badgeEl,current?`最低 ${Math.round(current.remaining)}%`:ov.failedProviders.length?'待更新':'等待中');
  if(current){
   badgeEl.dataset.tone=current.limited||current.remaining<20?'danger':current.remaining<50||ov.failedProviders.length?'warn':'ok';
  }else if(ov.failedProviders.length)badgeEl.dataset.tone='warn';
  let anyMeter=false;
  for(const [k,label]of [['codex','GPT / Codex'],['opencode','OpenCode Go'],['antigravity','反重力']]){
   const q=data?.quotas?.[k];
   const meters=q?.meters||[];
   if(!meters.length&&!q?.error)continue;
   anyMeter=true;
   const grp=el('div','pcard-group');
   const old=ov.failedProviders.some(p=>p.provKey===k);
   const status=q?.login_required?'需重新登录':old?(meters.length?'上次数据':'读取异常'):'';
   grp.append(el('div','pcard-group-title',label+(status?' · '+status:'')));
   for(const m of meters.slice(0,4)){
    const rem=Number.isFinite(m.remaining)?Math.max(0,Math.min(100,m.remaining)):null;
    const tone=old?'warn':m.limited||(rem!==null&&rem<20)?'danger':rem!==null&&rem<50?'warn':'ok';
    const row=el('div','pcard-meter');
    const top=el('div','pcard-meter-top');
    const lblText=shortQuotaLabel(m.label)+(m.reset?' · '+m.reset.replace(/后重置$/,''):'');
    const valEl=el('strong','pcard-val',rem===null?'—':(m.limited?'限 ':'')+Math.round(rem)+'%');
    valEl.dataset.tone=tone;
    top.append(el('span','pcard-name',lblText),valEl);
    const bar=el('div','pcard-bar'),fill=el('span','pcard-fill');
    fill.style.width=(rem??0)+'%';fill.dataset.tone=tone;
    bar.append(fill);
    row.append(top,bar);
    grp.append(row);
   }
   body.append(grp);
  }
  if(!anyMeter)body.append(el('p','pcard-note','正在同步各工具实时额度…'));
  addFootBtn('刷新',false,()=>{$('#refresh')?.click();toast('正在同步额度…','info');});
  addFootBtn('查看详情',true,()=>openMainAndJump('quotas'));
 }else if(kind==='ssh'){
  const all=data?.ssh||[];
  const acked=all.filter(isServerAckedOffline);
  const active=all.filter(s=>!isServerAckedOffline(s));
  const up=active.filter(isServerOnline).length;
  set(titleEl,'SSH 服务器');
  set(badgeEl,!all.length?'未配置':active.length?`${up}/${active.length} 在线`:`省略 ${acked.length}`);
  badgeEl.dataset.tone=!all.length?'':active.some(isServerOfflineUnacked)?'danger':active.some(s=>isServerWarn(s)||s.login_warning)?'warn':'ok';
  const sorted=[...all].sort((a,b)=>Number(isServerAckedOffline(a))-Number(isServerAckedOffline(b)));
  if(!sorted.length){
   body.append(el('p','pcard-note','尚未配置 SSH 服务器'));
  }else{
   for(const srv of sorted.slice(0,5)){
    const isAck=isServerAckedOffline(srv),unacked=isServerOfflineUnacked(srv);
    const ok=isServerOk(srv),warn=isServerWarn(srv);
    const item=el('div','pcard-srv'+(isAck?' is-acked':''));
    const top=el('div','pcard-srv-top');
    const stText=isAck?'已省略':sshShortState(srv);
    const stPill=el('span','pcard-pill',stText);
    stPill.dataset.tone=isAck?'muted':unacked?'danger':warn?'warn':(srv.occupancy?.status==='other'?'warn':'ok');
    top.append(el('strong','pcard-name',srv.name),stPill);
    item.append(top);
    const metaParts=isAck?['已确认断线 · 上线自动恢复']:ok?[srv.cpu,srv.memory,srv.disk_worst?`${srv.disk_worst.drive} 剩 ${srv.disk_worst.free_text}`:srv.available].filter(x=>x&&!x.endsWith('—')):[srv.state];
    const bot=el('div','pcard-srv-bot');
    const subEl=el('span','pcard-subline',metaParts.join(' · ')||'—');
    if(srv.disk_summary)subEl.title=(ok?[srv.cpu,srv.memory,srv.available].filter(Boolean).join(' · ')+' · ':'')+'磁盘 '+srv.disk_summary;
    bot.append(subEl);
    if(unacked){
     const b=el('button','pcard-act primary','已知晓');b.type='button';
     b.onclick=e=>{e.stopPropagation();ackOfflineServers([srv.id]);};
     bot.append(b);
    }else if(isAck){
     const b=el('button','pcard-act','恢复');b.type='button';
     b.onclick=e=>{e.stopPropagation();unackOfflineServer(srv.id);};
     bot.append(b);
    }else if(srv.connect_cmd){
     const b=el('button','pcard-act','复制 SSH');b.type='button';
     b.title=srv.connect_cmd;
     b.onclick=e=>{e.stopPropagation();copyText(srv.connect_cmd,'已复制：'+srv.connect_cmd);};
     bot.append(b);
    }
    item.append(bot);
    body.append(item);
   }
  }
  addFootBtn('打开 SSH 面板',true,()=>openMainAndJump('ssh'));
 }else if(kind==='deepseek'){
  const bal=data?.balance||{balances:[],available:null,error:''};
  const b0=bal.balances?.[0];
  set(titleEl,'DeepSeek API');
  const old=balanceOutdated(data);
  set(badgeEl,old&&b0?'上次余额':b0?(bal.available===false?'不可调用':'可调用'):(bal.error?'异常':'待更新'));
  badgeEl.dataset.tone=old?'warn':b0?(bal.available===false?'danger':'ok'):'';
  if(b0){
   const sign=b0.currency==='CNY'?'¥':'$';
   const hero=el('div','pcard-hero',sign+fmtMoney(b0.total));
   if(!old&&bal.available===false)hero.dataset.tone='danger';
   body.append(hero);
   const chips=el('div','pcard-chips');
   chips.append(el('span','pcard-chip',`充值 ${sign}${fmtMoney(b0.topped_up)}`),el('span','pcard-chip',`赠金 ${sign}${fmtMoney(b0.granted)}`));
   body.append(chips);
   const tot=Math.max(Number(b0.total)||0,(Number(b0.topped_up)||0)+(Number(b0.granted)||0));
   if(tot>0){
    const bar=el('div','ds-fuel');
    const tp=Math.round(((Number(b0.topped_up)||0)/tot)*100);
    const gp=Math.round(((Number(b0.granted)||0)/tot)*100);
    if(tp>0){const s=el('span','ds-fuel-seg topup');s.style.width=tp+'%';bar.append(s);}
    if(gp>0){const s=el('span','ds-fuel-seg grant');s.style.width=gp+'%';bar.append(s);}
    body.append(bar);
   }
   if(Number.isFinite(bal.updated_ts))body.append(el('p','pcard-subline','更新于 '+formatRelAge(bal.updated_ts)));
  }else{
   body.append(el('p','pcard-note',bal.error||'等待余额同步或尚未配置 API 密钥'));
  }
  addFootBtn('刷新余额',false,()=>refreshSource('deepseek','DeepSeek API'));
  addFootBtn('查看详情',true,()=>openMainAndJump('deepseek'));
 }else if(kind==='refresh'){
  set(titleEl,'数据源同步');
  set(badgeEl,data?.refreshing?'同步中…':'实时');
  if(data?.refreshing)badgeEl.dataset.tone='ok';
  const health=Array.isArray(data?.sources_health)?data.sources_health:[];
  const toneMap={ok:'ok',warn:'warn',stale:'warn',error:'danger',loading:'ok',pending:'muted'};
  const lblMap={ok:'正常',warn:'部分异常',stale:'已过期',error:'失败',loading:'同步中',pending:'待更新'};
  if(health.length){
   for(const h of health.slice(0,6)){
    const row=el('div','pcard-hrow');
    const st=el('span','pcard-pill',h.refreshing?'刷新中':(lblMap[h.state]||'待更新'));
    st.dataset.tone=h.refreshing?'ok':(toneMap[h.state]||'muted');
    const age=Number.isFinite(h.updated_ts)?formatRelAge(h.updated_ts):(h.updated||'—');
    row.append(el('span','pcard-name',h.label),el('span','pcard-age',age),st);
    body.append(row);
   }
  }else{
   body.append(el('p','pcard-note','各项数据源独立采集，点击下方立即全部刷新。'));
  }
  addFootBtn('立即全部刷新',true,()=>{$('#refresh')?.click();toast('已发起全部数据源刷新','info');});
 }else{
  set(titleEl,'汪汪工作台');
  set(badgeEl,'快捷入口');
  const info=computeWangMood(data);
  body.append(el('p','pcard-note',info.detail||'一键切换至完整双栏工作台或执行快捷操作。'));
  const grid=el('div','pcard-quick-grid');
  const mkQuick=(txt,fn)=>{
   const b=el('button','pcard-quick',txt);b.type='button';
   b.onclick=e=>{e.stopPropagation();fn();};
   return b;
  };
  grid.append(
   mkQuick('打开双栏大窗口',()=>openMainAndJump('main')),
   mkQuick('清理 Temp 缓存',()=>openMainAndJump('cleanup')),
   mkQuick('外观与偏好设置',()=>openMainAndJump('settings'))
  );
  body.append(grid);
  addFootBtn('收起悬浮球',false,()=>collapseToFloatBall());
 }

 card.replaceChildren(head,body,foot);
}
function buildWangMascotSvg(){
 const ns='http://www.w3.org/2000/svg';
 const s=document.createElementNS(ns,'svg');
 s.setAttribute('viewBox','0 0 32 32');s.setAttribute('class','wang-svg');s.setAttribute('aria-hidden','true');
 // Static hardcoded geometric Shiba/Corgi mascot SVG (zero untrusted content)
 s.innerHTML=
  '<g class="pet-body">'
  +'<g class="pet-ear-l"><path class="pet-fur" d="M6.4 14.4 5.1 5.6c-.1-1 1-1.5 1.8-.9l6.3 5Z"/><path class="pet-ear-in" d="M7.6 12.2 6.9 7.2l3.8 3.1Z"/></g>'
  +'<g class="pet-ear-r"><path class="pet-fur" d="M25.6 14.4 26.9 5.6c.1-1-1-1.5-1.8-.9l-6.3 5Z"/><path class="pet-ear-in" d="M24.4 12.2 25.1 7.2l-3.8 3.1Z"/></g>'
  +'<path class="pet-fur" d="M6 16c0-5.7 4.4-8.2 10-8.2S26 10.3 26 16c0 6.8-4 11-10 11S6 22.8 6 16Z"/>'
  +'<path class="pet-muzzle" d="M8.4 20.1c0-2.9 3.3-4.2 7.6-4.2s7.6 1.3 7.6 4.2c0 4.1-3.3 6.3-7.6 6.3s-7.6-2.2-7.6-6.3Z"/>'
  +'<circle class="pet-blush" cx="9.8" cy="19.2" r="1.7"/><circle class="pet-blush" cx="22.2" cy="19.2" r="1.7"/>'
  +'<g class="pet-eyes eyes-working"><circle class="pet-eye" cx="12.1" cy="15.2" r="1.75"/><circle class="pet-eye" cx="19.9" cy="15.2" r="1.75"/><circle class="pet-glint" cx="12.7" cy="14.5" r=".6"/><circle class="pet-glint" cx="20.5" cy="14.5" r=".6"/></g>'
  +'<g class="pet-eyes eyes-alert"><circle class="pet-eye" cx="12.1" cy="15.3" r="2.05"/><circle class="pet-eye" cx="19.9" cy="15.3" r="2.05"/><circle class="pet-glint" cx="12.7" cy="14.5" r=".7"/><circle class="pet-glint" cx="20.5" cy="14.5" r=".7"/><path class="pet-brow" d="M9.8 12.2 13.7 13.1M22.2 12.2 18.3 13.1"/></g>'
  +'<g class="pet-eyes eyes-warn"><circle class="pet-eye" cx="12.1" cy="15.3" r="1.65"/><circle class="pet-eye" cx="19.9" cy="15.3" r="1.65"/><circle class="pet-glint" cx="12.6" cy="14.7" r=".55"/><circle class="pet-glint" cx="20.4" cy="14.7" r=".55"/><path class="pet-brow" d="M10.2 12.6h3.6M18.4 12.1l3.6.9"/></g>'
  +'<g class="pet-eyes eyes-chill"><path class="pet-arc" d="M10.1 15.6q2-1.7 4 0M17.9 15.6q2-1.7 4 0"/></g>'
  +'<g class="pet-eyes eyes-happy"><path class="pet-arc" d="M10.1 15.8q2-2.2 4 0M17.9 15.8q2-2.2 4 0"/></g>'
  +'<path class="pet-nose" d="M14.3 18.7q1.7-.9 3.4 0-1.7 1.9-3.4 0Z"/>'
  +'<path class="pet-mouth" d="M13.6 21.3q1.2 1.1 2.4 0 1.2 1.1 2.4 0"/>'
  +'</g>';
 return s;
}
function initWangMascot(){
 const btn=$('#wang-mascot');
 if(btn){
  btn.replaceChildren(buildWangMascotSvg(),el('span','pet-badge',''));
  btn.addEventListener('mousedown',e=>{e.stopPropagation();});
  btn.addEventListener('click',e=>{
   e.stopPropagation();
   petWangMascot();
  });
 }
 const ball=$('#float-ball');
 if(ball){
  ball.replaceChildren(buildWangMascotSvg(),el('span','pet-badge',''),el('span','ball-pill','—'));
  ball.addEventListener('pointerenter',()=>{
   if(windowMode!=='float'||!floatShaded||ballDragState)return;
   if(Date.now()<hoverCooldownUntil)return;
   cancelBallHoverExpand();
   ballHoverTimer=setTimeout(()=>{
    ballHoverTimer=null;
    if(windowMode==='float'&&floatShaded&&!ballDragState)expandFromFloatBall();
   },160);
  });
  ball.addEventListener('pointerleave',()=>{
   cancelBallHoverExpand();
  });
  ball.addEventListener('pointerdown',e=>{
   if(e.button!==0)return;
   cancelBallHoverExpand();
   ballDragState={sx:e.screenX,sy:e.screenY,dragged:false,pointerId:e.pointerId};
   try{ball.setPointerCapture(e.pointerId);}catch{}
  });
  ball.addEventListener('pointermove',e=>{
   if(!ballDragState||ballDragState.dragged)return;
   if(Math.hypot(e.screenX-ballDragState.sx,e.screenY-ballDragState.sy)>=5){
    ballDragState.dragged=true;
    try{ball.releasePointerCapture(ballDragState.pointerId);}catch{}
    nativeGesture(e,null);
   }
  });
  ball.addEventListener('pointerup',e=>{
   if(!ballDragState)return;
   const wasDragged=ballDragState.dragged;
   ballDragState=null;
   if(!wasDragged&&e.button===0)expandFromFloatBall();
  });
  ball.addEventListener('pointercancel',()=>{cancelBallHoverExpand();ballDragState=null;});
  ball.addEventListener('lostpointercapture',()=>{if(ballDragState?.dragged)ballDragState=null;});
  ball.addEventListener('click',e=>{
   if(ballDragState?.dragged)return;
   e.stopPropagation();
   expandFromFloatBall();
  });
 }
 initOrbitalPlatter();
 const bub=$('#wang-bubble');
 if(bub){
  bub.addEventListener('pointerenter',()=>{wangBubbleHover=true;clearTimeout(wangBubbleTimer);});
  bub.addEventListener('pointerleave',()=>{wangBubbleHover=false;scheduleWangBubbleHide(2200);});
 }
}
function computeWangMood(data){
 if(!data)return {mood:'chill',tag:'待命',quips:['汪～正在唤醒采集器'],detail:'稍等片刻即可同步本机用量、额度与服务器状态。',action:null};
 const liveAgents=getLiveAgents(data.tokens);
 const servers=data.ssh||[];
 const checkOnline=s=>typeof isServerOnline==='function'?isServerOnline(s):isServerOk(s);
 const offlineSsh=servers.filter(isServerOfflineUnacked);
 const warnSsh=servers.filter(s=>isServerWarn(s)||Boolean(s.login_warning));
 const mineSsh=servers.filter(s=>checkOnline(s)&&(s.occupancy?.status==='mine'||s.occupancy?.status==='mixed'));
 const otherSsh=servers.filter(s=>checkOnline(s)&&(s.occupancy?.status==='other'||s.occupancy?.status==='busy'));
 const idleSsh=servers.filter(s=>checkOnline(s)&&s.occupancy?.status==='idle')
  .sort((a,b)=>((Number.isFinite(b.available_gb)?b.available_gb:-1)-(Number.isFinite(a.available_gb)?a.available_gb:-1)));

 const overview=quotaOverview(data);
 const liveQuota=overview.current[0];
 const worst=liveQuota?{label:liveQuota.provLabel,m:liveQuota.meter}:null;
 const healthBad=(data.sources_health||[]).filter(h=>h.state==='error'||h.state==='warn'||h.state==='stale');
 const balUnavailable=data.balance?.available===false&&!balanceOutdated(data);
 const tokText=data.tokens?.total!=null?`今日已用 ${formatCnTokens(data.tokens.total)} tokens`:'今日用量读取中';

 // Priority 1: Alert (quota <20% / limited, unacknowledged offline SSH, or DeepSeek unavailable)
 if((worst&&(worst.m.limited||worst.m.remaining<20))||offlineSsh.length||balUnavailable){
  const reasons=[];
  let action=null,secondaryAction=null;
  if(worst&&(worst.m.limited||worst.m.remaining<20)){
   reasons.push(`${worst.label} ${shortQuotaLabel(worst.m.label)} ${worst.m.limited?'已受限':`仅剩 ${Math.round(worst.m.remaining)}%`}`);
   action={label:'定位低额度窗口',run:()=>jumpToKpi('quotas')};
  }
  if(offlineSsh.length){
   const offNames=offlineSsh.slice(0,2).map(s=>s.name).join('、')+(offlineSsh.length>2?` 等 ${offlineSsh.length} 台`:'');
   reasons.push(`${offNames} 连接中断`);
   const offIds=offlineSsh.map(s=>s.id);
   const ackAct={label:offlineSsh.length>1?'已知晓 · 全部省略':'已知晓 · 省略',run:()=>ackOfflineServers(offIds)};
   if(!action){
    action=ackAct;
    secondaryAction={label:'查看服务器',run:()=>jumpToKpi('ssh')};
   }else{
    secondaryAction=ackAct;
   }
  }
  if(balUnavailable){
   reasons.push('DeepSeek 余额不可调用');
   if(!action)action={label:'查看 DeepSeek',run:()=>jumpToKpi('deepseek')};
  }
  return {
   mood:'alert',
   tag:'警觉',
   quips:['汪！有情况要处理','汪汪！竖起耳朵提醒你','警报汪！快瞄一眼这里'],
   detail:`${reasons.join(' · ')}。${tokText}。`,
   action,
   secondaryAction
  };
 }

 // Priority 2: Working (live local Agents or own SSH simulation running)
 if(liveAgents.length||mineSsh.length){
  const parts=[];
  if(liveAgents.length)parts.push(`${liveAgents.slice(0,2).map(a=>a.name).join(' + ')} 活跃写入中`);
  if(mineSsh.length)parts.push(`${mineSsh[0].name} 正在跑你的任务`);
  parts.push(tokText);
  if(worst)parts.push(`最低额度 ${worst.label} ${Math.round(worst.m.remaining)}%`);
  return {
   mood:'working',
   tag:'活跃',
   quips:['汪！算力全开狂飙中','干活汪！陪你一起盯进度','火力全开汪，记得补水'],
   detail:parts.join(' · '),
   action:{label:'看近 7 天明细',run:()=>showHistory()}
  };
 }

 // Priority 3: Warn (source error/stale, quota 20-49%, SSH warning/other busy)
 if(healthBad.length||overview.failedProviders.length||balanceOutdated(data)||(worst&&worst.m.remaining<50)||warnSsh.length||otherSsh.length){
  const parts=[];
  let action=null;
  if(healthBad.length){
   parts.push(`${healthBad[0].label}${healthBad[0].state==='stale'?'数据已过期':'读取异常'}`);
   action={label:'查看刷新状态',run:()=>$('#status').click()};
  }else if(overview.failedProviders.length||balanceOutdated(data)){
   parts.push('部分额度或余额没有最新数据');
   action={label:'查看额度详情',run:()=>jumpToKpi('quotas')};
  }
  if(worst&&worst.m.remaining<50){
   parts.push(`${worst.label} 剩余 ${Math.round(worst.m.remaining)}%`);
   if(!action)action={label:'查看额度详情',run:()=>jumpToKpi('quotas')};
  }
  if(warnSsh.length){
   parts.push(`${warnSsh[0].name} 状态异常`);
   if(!action)action={label:'定位服务器',run:()=>jumpToKpi('ssh')};
  }else if(otherSsh.length&&idleSsh.length){
   parts.push(`${otherSsh[0].name} 忙碌，但 ${idleSsh[0].name} 空闲`);
   if(!action&&idleSsh[0].connect_cmd)action={label:`复制 ${idleSsh[0].name} SSH`,run:()=>copyText(idleSsh[0].connect_cmd,'已复制：'+idleSsh[0].connect_cmd)};
  }else if(otherSsh.length){
   parts.push(`${otherSsh[0].name} 他人占用中`);
  }
  parts.push(tokText);
  return {
   mood:'warn',
   tag:'留神',
   quips:['汪～顺手留意一下','歪头观察汪，有条小提醒','汪～这几项可以顺眼看看'],
   detail:parts.join(' · '),
   action
  };
 }

 // Priority 4: Chill (all healthy & idle!)
 const chillParts=[tokText];
 if(worst)chillParts.push(`最低额度 ${worst.label} ${Math.round(worst.m.remaining)}%`);
 if(idleSsh.length){
  const best=idleSsh[0];
  chillParts.push(`${best.name} 空闲`+(Number.isFinite(best.available_gb)?`（可用 ${best.available_gb.toFixed(1)} GB）`:''));
 }
 const action=idleSsh[0]?.connect_cmd
  ?{label:`复制 ${idleSsh[0].name} SSH`,run:()=>copyText(idleSsh[0].connect_cmd,'已复制：'+idleSsh[0].connect_cmd)}
  :{label:'看近 7 天明细',run:()=>showHistory()};
 return {
  mood:'chill',
  tag:'惬意',
  quips:['汪～一切稳稳的，打个小盹','全线绿灯汪！随时可以开跑','今天状态很丝滑汪～'],
  detail:chillParts.join(' · '),
  action
 };
}
function computeBallPill(data,info){
 if(!data)return {text:'待命',tone:''};
 if(info.mood==='alert'){
  const current=quotaOverview(data).current[0]?.meter;
  if(current&&(current.limited||current.remaining<20)){
   return {text:current.limited?'受限':Math.round(current.remaining)+'%',tone:'danger'};
  }
  const servers=data.ssh||[];
  if(servers.some(isServerOfflineUnacked))return {text:'断线',tone:'danger'};
  if(data.balance?.available===false&&!balanceOutdated(data))return {text:'余额!',tone:'danger'};
  return {text:'警报',tone:'danger'};
 }
 if(info.mood==='working'){
  const live=getLiveAgents(data.tokens);
  return {text:live.length>1?`${live.length}活跃`:'活跃',tone:'ok'};
 }
 const firstPin=getShadePins()[0]||'lowest';
 if(firstPin==='tokens'){
  return {text:formatCnTokens(data.tokens?.total),tone:''};
 }
 if(firstPin==='deepseek'){
  const b=data.balance?.balances?.[0];
  if(balanceOutdated(data))return {text:'待更新',tone:'warn'};
  if(b)return {text:(b.currency==='CNY'?'¥':'$')+Math.round(Number(b.total)||0),tone:data.balance?.available===false?'danger':'ok'};
  return {text:'DS',tone:data.errors?.deepseek?'warn':''};
 }
 if(firstPin==='ssh'){
  const list=(data.ssh||[]).filter(s=>!isServerAckedOffline(s));
  const checkOnline=s=>typeof isServerOnline==='function'?isServerOnline(s):isServerOk(s);
  const up=list.filter(checkOnline).length;
  return {text:list.length?`${up}/${list.length}`:((data.ssh||[]).length?'已省略':'SSH'),tone:list.length&&up<list.length?'warn':'ok'};
 }
 const ov=quotaOverview(data);
 if(ov.current.length){
  const pct=Math.round(ov.current[0].meter.remaining);
  return {text:pct+'%',tone:pct<20?'danger':pct<50||ov.failedProviders.length?'warn':'ok'};
 }
 if(ov.failedProviders.length)return {text:'待更新',tone:'warn'};
 return {text:info.tag||'在线',tone:''};
}
const ORBITAL_SPECS=[
 {id:'tokens',angle:-90,label:'今日用量',hue:'mint'},
 {id:'quotas',angle:-30,label:'最低额度',hue:'sky'},
 {id:'ssh',angle:30,label:'SSH',hue:'iris'},
 {id:'main',angle:90,label:'大窗口',hue:'cobalt'},
 {id:'deepseek',angle:150,label:'DeepSeek',hue:'orchid'},
 {id:'refresh',angle:-150,label:'刷新',hue:'amber'}
];
const orbPodEls={};
function polarPt(cx,cy,r,deg){
 const rad=deg*Math.PI/180;
 return [cx+r*Math.cos(rad),cy+r*Math.sin(rad)];
}
function annularWedgePath(cx,cy,rIn,rOut,startDeg,endDeg){
 const [ox0,oy0]=polarPt(cx,cy,rOut,startDeg);
 const [ox1,oy1]=polarPt(cx,cy,rOut,endDeg);
 const [ix1,iy1]=polarPt(cx,cy,rIn,endDeg);
 const [ix0,iy0]=polarPt(cx,cy,rIn,startDeg);
 const large=Math.abs(endDeg-startDeg)>180?1:0;
 return `M ${ox0.toFixed(2)} ${oy0.toFixed(2)} A ${rOut} ${rOut} 0 ${large} 1 ${ox1.toFixed(2)} ${oy1.toFixed(2)} L ${ix1.toFixed(2)} ${iy1.toFixed(2)} A ${rIn} ${rIn} 0 ${large} 0 ${ix0.toFixed(2)} ${iy0.toFixed(2)} Z`;
}
function initOrbitalPlatter(){
 const host=$('#orb-pods'),wheelHost=$('#orb-wheel'),hub=$('#platter-hub'),platter=$('#orbital-platter');
 if(!host||!wheelHost||!hub||!platter)return;
 const ns='http://www.w3.org/2000/svg';
 const cx=192,cy=192,rIn=54,rOut=154,rMid=105,rSwatch=146.5;

 // Build sculpted Apple-style annular glass palette SVG (384x384 canvas -> 38px shadow safety margin)
 const wheelSvg=document.createElementNS(ns,'svg');
 wheelSvg.setAttribute('viewBox','0 0 384 384');
 wheelSvg.setAttribute('class','orb-wheel-svg');
 const defs=document.createElementNS(ns,'defs');
 // Static gradient definitions for Apple glass bezel, specular rim, and chromatic swatch shine
 defs.innerHTML=
  '<radialGradient id="pal-disc-dark" cx="34%" cy="22%" r="76%">'
  +'<stop offset="0%" stop-color="rgba(56,62,86,0.92)"/>'
  +'<stop offset="52%" stop-color="rgba(26,29,42,0.93)"/>'
  +'<stop offset="100%" stop-color="rgba(16,18,28,0.96)"/>'
  +'</radialGradient>'
  +'<radialGradient id="pal-disc-light" cx="34%" cy="22%" r="76%">'
  +'<stop offset="0%" stop-color="rgba(255,255,255,0.96)"/>'
  +'<stop offset="58%" stop-color="rgba(244,246,252,0.94)"/>'
  +'<stop offset="100%" stop-color="rgba(232,236,248,0.95)"/>'
  +'</radialGradient>'
  +'<linearGradient id="pal-rim-grad" x1="15%" y1="5%" x2="85%" y2="95%">'
  +'<stop offset="0%" stop-color="rgba(255,255,255,0.58)"/>'
  +'<stop offset="40%" stop-color="rgba(255,255,255,0.16)"/>'
  +'<stop offset="72%" stop-color="rgba(255,255,255,0.06)"/>'
  +'<stop offset="100%" stop-color="rgba(255,255,255,0.28)"/>'
  +'</linearGradient>'
  +'<linearGradient id="pal-rim-light" x1="15%" y1="5%" x2="85%" y2="95%">'
  +'<stop offset="0%" stop-color="rgba(255,255,255,0.98)"/>'
  +'<stop offset="50%" stop-color="rgba(148,163,184,0.22)"/>'
  +'<stop offset="100%" stop-color="rgba(255,255,255,0.82)"/>'
  +'</linearGradient>';
 wheelSvg.append(defs);

 // Sculpted frosted outer glass annulus (with central cutout via evenodd)
 const outerBase=document.createElementNS(ns,'path');
 outerBase.setAttribute('class','pal-base-ring');
 outerBase.setAttribute('fill-rule','evenodd');
 outerBase.setAttribute('d',
  `M ${cx} ${cy-rOut} A ${rOut} ${rOut} 0 1 0 ${cx} ${cy+rOut} A ${rOut} ${rOut} 0 1 0 ${cx} ${cy-rOut} Z `
  +`M ${cx} ${cy-rIn} A ${rIn} ${rIn} 0 1 1 ${cx} ${cy+rIn} A ${rIn} ${rIn} 0 1 1 ${cx} ${cy-rIn} Z`
 );
 wheelSvg.append(outerBase);

 // Inner glass moat bezel + subtle outer bevel
 const innerBezel=document.createElementNS(ns,'circle');
 innerBezel.setAttribute('cx',String(cx));innerBezel.setAttribute('cy',String(cy));innerBezel.setAttribute('r',String(rIn));
 innerBezel.setAttribute('class','pal-inner-bezel');
 const outerBezel=document.createElementNS(ns,'circle');
 outerBezel.setAttribute('cx',String(cx));outerBezel.setAttribute('cy',String(cy));outerBezel.setAttribute('r',String(rOut-0.6));
 outerBezel.setAttribute('class','pal-outer-bezel');
 wheelSvg.append(innerBezel,outerBezel);

 const wedgeGroupHost=document.createElementNS(ns,'g');
 wedgeGroupHost.setAttribute('class','pal-wedges');
 wheelSvg.append(wedgeGroupHost);

 host.replaceChildren();
 const triggerPod=id=>{
  if(id==='refresh'){
   $('#refresh')?.click();
   toast('正在同步全部状态…','info');
   return;
  }
  openMainAndJump(id);
 };

 ORBITAL_SPECS.forEach((spec,idx)=>{
  const startDeg=spec.angle-29.15,endDeg=spec.angle+29.15;
  const g=document.createElementNS(ns,'g');
  g.setAttribute('class','pal-wedge');
  g.dataset.pod=spec.id;
  g.dataset.hue=spec.hue;
  const rad=spec.angle*Math.PI/180;
  g.style.setProperty('--hx',(Math.cos(rad)*3).toFixed(2)+'px');
  g.style.setProperty('--hy',(Math.sin(rad)*3).toFixed(2)+'px');
  g.style.setProperty('--delay',`${idx*24}ms`);

  const slice=document.createElementNS(ns,'path');
  slice.setAttribute('class','pal-slice');
  slice.setAttribute('d',annularWedgePath(cx,cy,rIn+2,rOut-2,startDeg,endDeg));

  const swatch=document.createElementNS(ns,'path');
  swatch.setAttribute('class','pal-swatch');
  swatch.setAttribute('d',arcPath(cx,cy,rSwatch,spec.angle-22.5,spec.angle+22.5));

  const glint=document.createElementNS(ns,'path');
  glint.setAttribute('class','pal-glint');
  glint.setAttribute('d',arcPath(cx,cy,rIn+4.5,spec.angle-22,spec.angle+22));

  g.append(slice,swatch,glint);
  wedgeGroupHost.append(g);

  // Centroid HTML typography & accessible button overlay
  const ox=(Math.cos(rad)*rMid).toFixed(1)+'px';
  const oy=(Math.sin(rad)*rMid).toFixed(1)+'px';
  const pod=el('button','orb-pod');pod.type='button';pod.dataset.pod=spec.id;pod.dataset.hue=spec.hue;
  pod.style.setProperty('--ox',ox);
  pod.style.setProperty('--oy',oy);
  pod.style.setProperty('--delay',`${idx*26}ms`);
  pod.style.setProperty('--rev-delay',`${(ORBITAL_SPECS.length-1-idx)*16}ms`);
  const val=el('strong','orb-val','—');
  const lbl=el('span','orb-lbl',spec.label);
  const sub=el('small','orb-sub','');
  if(spec.id==='main'){
   const ico=svg('pin');ico.classList.add('orb-ico');
   val.replaceChildren(ico);
   sub.textContent='主工作台';
  }else if(spec.id==='refresh'){
   const ico=svg('refresh');ico.classList.add('orb-ico');
   val.replaceChildren(ico);
   sub.textContent='同步全部';
  }
  const dot=el('i','orb-dot');dot.hidden=true;
  pod.append(dot,val,lbl,sub);

  const setHover=on=>{
   g.classList.toggle('is-hover',on);
   pod.classList.toggle('is-hover',on);
   if(on){
    cancelPlatterAutoCollapse();
    schedulePlatterCardOpen(spec.id);
   }else{
    clearTimeout(platterCardHoverTimer);platterCardHoverTimer=null;
   }
  };
  g.addEventListener('pointerenter',()=>setHover(true));
  g.addEventListener('pointerleave',()=>setHover(false));
  pod.addEventListener('pointerenter',()=>setHover(true));
  pod.addEventListener('pointerleave',()=>setHover(false));
  g.addEventListener('click',e=>{e.stopPropagation();triggerPod(spec.id);});
  pod.addEventListener('click',e=>{e.stopPropagation();triggerPod(spec.id);});

  host.append(pod);
  orbPodEls[spec.id]={pod,wedge:g,val,lbl,sub,dot};
 });
 wheelHost.replaceChildren(wheelSvg);

 hub.replaceChildren(buildWangMascotSvg(),el('span','pet-badge',''),el('span','ball-pill','收起'));
 hub.addEventListener('pointerdown',e=>{
  if(e.button!==0)return;
  e.stopPropagation();
  hubDragState={sx:e.screenX,sy:e.screenY,dragged:false,pointerId:e.pointerId};
  try{hub.setPointerCapture(e.pointerId);}catch{}
 });
 hub.addEventListener('pointermove',e=>{
  if(!hubDragState||hubDragState.dragged)return;
  if(Math.hypot(e.screenX-hubDragState.sx,e.screenY-hubDragState.sy)>=5){
   hubDragState.dragged=true;
   if(platterCardOpen)closePlatterCardUI(true);
   try{hub.releasePointerCapture(hubDragState.pointerId);}catch{}
   nativeGesture(e,null);
  }
 });
 hub.addEventListener('pointerup',e=>{
  if(!hubDragState)return;
  const wasDragged=hubDragState.dragged;
  hubDragState=null;
  if(!wasDragged&&e.button===0)collapseToFloatBall();
 });
 hub.addEventListener('pointercancel',()=>{hubDragState=null;});
 hub.addEventListener('lostpointercapture',()=>{if(hubDragState?.dragged)hubDragState=null;});
 hub.addEventListener('keydown',e=>{
  if(e.key==='Enter'||e.key===' '){e.preventDefault();collapseToFloatBall();}
 });
 // Clicking the transparent exterior around the palette wheel collapses smoothly back to the ball
 const stage=$('#orb-stage'),card=$('#platter-card');
 platter.addEventListener('click',e=>{
  if(e.target===platter||e.target===stage||e.target===wheelHost||e.target===wheelSvg||e.target===host){
   collapseToFloatBall();
  }
 });
 if(card){
  card.addEventListener('pointerenter',()=>{cancelPlatterAutoCollapse();});
  card.addEventListener('click',e=>{e.stopPropagation();});
 }
 // Hovering inside the circular palette OR the open detail card (plus seamless bridge corridor) keeps it open
 platter.addEventListener('pointermove',e=>{
  if(windowMode!=='float'||floatShaded||hubDragState?.dragged)return;
  const sRect=(stage||platter).getBoundingClientRect();
  const dist=Math.hypot(e.clientX-(sRect.left+sRect.width/2),e.clientY-(sRect.top+sRect.height/2));
  let inCard=false;
  if(platterCardOpen&&card){
   const cRect=card.getBoundingClientRect();
   const padLeft=platterCardSide==='right'?28:12;
   const padRight=platterCardSide==='left'?28:12;
   inCard=(e.clientX>=cRect.left-padLeft&&e.clientX<=cRect.right+padRight&&e.clientY>=cRect.top-14&&e.clientY<=cRect.bottom+14);
  }
  if(dist<=166||inCard)cancelPlatterAutoCollapse();
  else schedulePlatterAutoCollapse(320);
 });
 platter.addEventListener('pointerleave',()=>{
  if(windowMode==='float'&&!floatShaded&&!hubDragState?.dragged){
   schedulePlatterAutoCollapse(340);
  }
 });
 document.addEventListener('mouseleave',()=>{
  if(windowMode==='float'&&!floatShaded&&!hubDragState?.dragged){
   schedulePlatterAutoCollapse(340);
  }
 });
}
function renderOrbitalPlatter(data,info){
 const platter=$('#orbital-platter');
 if(!platter||!orbPodEls.tokens)return;
 platter.dataset.mood=info?.mood||'chill';
 const syncTone=(item,tone)=>{
  item.pod.dataset.tone=tone||'';
  if(item.wedge)item.wedge.dataset.tone=tone||'';
 };
 // 1. Tokens pod
 const tok=orbPodEls.tokens;
 const live=getLiveAgents(data?.tokens);
 set(tok.val,formatCnTokens(data?.tokens?.total));
 set(tok.sub,live.length?`${live.length} 活跃中`:'今日 Tokens');
 tok.dot.hidden=!live.length;
 tok.dot.dataset.tone='ok';
 syncTone(tok,data?.errors?.tokens?'warn':live.length?'ok':'');
 tok.pod.title=data?.tokens?.total!=null?`今日已用 ${format(data.tokens.total)} tokens（点击查看 7 天明细）`:'点击查看用量明细';
 // 2. Lowest quota pod
 const qPod=orbPodEls.quotas;
 const ov=quotaOverview(data||{});
 if(ov.worst){
  const pct=Math.round(ov.worst.meter.remaining);
  const old=ov.worst.hasErr||ov.worst.isStale;
  const tone=old?'warn':ov.worst.meter.limited||pct<20?'danger':pct<50?'warn':'ok';
  set(qPod.val,(ov.worst.meter.limited?'限 ':'')+pct+'%');
  set(qPod.lbl,ov.worst.provLabel);
  set(qPod.sub,old?'上次数据':shortQuotaLabel(ov.worst.meter.label));
  syncTone(qPod,tone);
  qPod.dot.hidden=!(tone==='danger'||tone==='warn');
  qPod.dot.dataset.tone=tone;
  qPod.pod.title=`${ov.worst.provLabel} · ${ov.worst.meter.label} 剩余 ${pct}%（点击打开大窗口定位）`;
 }else{
  set(qPod.val,ov.failedProviders.length?'异常':'—');
  set(qPod.lbl,'最低额度');
  set(qPod.sub,ov.failedProviders.length?'读取失败':'等待中');
  syncTone(qPod,ov.failedProviders.length?'warn':'');
  qPod.dot.hidden=!ov.failedProviders.length;
  qPod.dot.dataset.tone='warn';
  qPod.pod.title='点击查看额度与余额详情';
 }
 // 3. SSH pod
 const sPod=orbPodEls.ssh;
 const allSsh=data?.ssh||[];
 const ackedOff=allSsh.filter(isServerAckedOffline);
 const activeSsh=allSsh.filter(s=>!isServerAckedOffline(s));
 const up=activeSsh.filter(isServerOnline).length;
 const unackedOff=activeSsh.filter(isServerOfflineUnacked);
 const warnSsh=activeSsh.filter(s=>isServerWarn(s)||Boolean(s.login_warning));
 const sshTone=!allSsh.length?'':unackedOff.length?'danger':warnSsh.length?'warn':activeSsh.length&&up===activeSsh.length?'ok':'';
 set(sPod.val,!allSsh.length?'—':activeSsh.length?`${up}/${activeSsh.length}`:'已省略');
 const focusSrv=sshFocus(activeSsh);
 set(sPod.sub,unackedOff.length?`${unackedOff.length} 台断线`:warnSsh.length?'状态异常':ackedOff.length?`省 ${ackedOff.length} 台`:(focusSrv?sshShortState(focusSrv):'未配置'));
 syncTone(sPod,sshTone);
 sPod.dot.hidden=!(unackedOff.length||warnSsh.length);
 sPod.dot.dataset.tone=unackedOff.length?'danger':'warn';
 sPod.pod.title=allSsh.length?`SSH ${up}/${activeSsh.length} 在线`+(ackedOff.length?`（已省略 ${ackedOff.length} 台断线）`:'')+' · 点击查看详情':'点击配置 SSH 服务器';
 // 4. DeepSeek pod
 const dPod=orbPodEls.deepseek;
 const dsBal=data?.balance?.balances?.[0];
 const dsErr=Boolean(data?.balance?.error||data?.errors?.deepseek);
 const dsStale=isStaleTs(data?.balance?.updated_ts,'deepseek');
 if(dsBal){
  const sign=dsBal.currency==='CNY'?'¥':'$';
  const total=Number(dsBal.total)||0;
  set(dPod.val,sign+(total>=100?Math.round(total):fmtMoney(total)));
  set(dPod.sub,dsErr||dsStale?'上次余额':data.balance?.available===false?'不可调用':'可调用');
  const dTone=dsErr||dsStale?'warn':data.balance?.available===false?'danger':'ok';
  syncTone(dPod,dTone);
  dPod.dot.hidden=!(dTone==='danger'||dTone==='warn');
  dPod.dot.dataset.tone=dTone;
  dPod.pod.title=`DeepSeek 余额 ${sign}${fmtMoney(dsBal.total)}（点击查看详情）`;
 }else{
  set(dPod.val,dsErr?'异常':'—');
  set(dPod.sub,dsErr?'需检查':'待更新');
  syncTone(dPod,dsErr?'warn':'');
  dPod.dot.hidden=!dsErr;
  dPod.dot.dataset.tone='warn';
  dPod.pod.title=dsErr?`DeepSeek 读取异常：${data.errors.deepseek}`:'点击查看 DeepSeek 余额';
 }
 // 5. Refresh pod spinning state
 const rPod=orbPodEls.refresh;
 const busy=Boolean(data?.refreshing);
 rPod.pod.classList.toggle('is-spinning',busy);
 set(rPod.sub,busy?'同步中…':'同步全部');
 rPod.pod.title=busy?'正在刷新全部数据源…':'单击立即刷新全部状态';
 if(platterCardOpen&&platterCardKind&&windowMode==='float'&&!floatShaded){
  renderPlatterDetailCard(platterCardKind,data,false);
 }
}
function updateWangMascot(data){
 const info=computeWangMood(data);
 wangLastMood=info.mood;
 const badgeChar=info.mood==='alert'?'!':info.mood==='chill'?'z':'';
 const btn=$('#wang-mascot');
 if(btn){
  if(!btn.classList.contains('is-petted'))btn.dataset.mood=info.mood;
  const badge=btn.querySelector('.pet-badge');
  if(badge)badge.textContent=badgeChar;
  btn.title=`汪汪伙伴 · ${info.tag}（点击互动看速报）\n${info.detail}`;
  btn.setAttribute('aria-label',`汪汪伙伴：${info.tag}，点击查看实时速报`);
 }
 const pillInfo=computeBallPill(data,info);
 for(const [sel,tipPrefix]of [['#float-ball','汪汪悬浮球 · '],['#platter-hub','汪汪中枢 · ']]){
  const node=$(sel);
  if(!node)continue;
  if(!node.classList.contains('is-petted'))node.dataset.mood=info.mood;
  const badge=node.querySelector('.pet-badge');
  if(badge)badge.textContent=badgeChar;
  const pill=node.querySelector('.ball-pill');
  if(pill){
   set(pill,sel==='#platter-hub'?'收起':pillInfo.text);
   pill.dataset.tone=sel==='#platter-hub'?'':pillInfo.tone;
  }
  const hint=sel==='#float-ball'?'悬停或单击展开调色盘 · 拖动移动':'移出或单击收起悬浮球 · 拖动移动';
  node.title=`${tipPrefix}${info.tag}（${hint}）\n${info.detail}`;
  node.setAttribute('aria-label',`${tipPrefix}${info.tag}，${pillInfo.text}，${hint}`);
 }
 renderOrbitalPlatter(data,info);
}
function closeWangBubble(){
 const bub=$('#wang-bubble');
 if(!bub||bub.hidden)return;
 clearTimeout(wangBubbleTimer);
 bub.classList.remove('is-open');
 $('#wang-mascot')?.setAttribute('aria-expanded','false');
 setTimeout(()=>{if(!bub.classList.contains('is-open'))bub.hidden=true;},150);
}
function scheduleWangBubbleHide(ms=5600){
 clearTimeout(wangBubbleTimer);
 wangBubbleTimer=setTimeout(()=>{if(!wangBubbleHover)closeWangBubble();},ms);
}
function petWangMascot(){
 const btn=$('#wang-mascot'),bub=$('#wang-bubble');
 if(!btn||!bub)return;
 const info=computeWangMood(state);
 wangPetCount+=1;

 clearTimeout(wangPetTimer);
 btn.classList.remove('is-petted');
 void btn.offsetWidth;
 btn.classList.add('is-petted');
 btn.dataset.mood='happy';
 wangPetTimer=setTimeout(()=>{
  btn.classList.remove('is-petted');
  btn.dataset.mood=wangLastMood;
 },1500);

 const quips=info.quips||['汪！一切就绪'];
 const headline=quips[(wangPetCount-1)%quips.length];
 const head=el('div','wang-bub-head');
 const pill=el('span','wang-bub-tag',info.tag);pill.dataset.mood=info.mood;
 const closeX=el('button','wang-bub-x','×');closeX.type='button';closeX.setAttribute('aria-label','关闭速报');
 closeX.onclick=e=>{e.stopPropagation();closeWangBubble();};
 head.append(pill,el('strong','wang-bub-title',headline),closeX);
 const bodyP=el('p','wang-bub-text',info.detail);
 bub.replaceChildren(head,bodyP);
 if(info.action||info.secondaryAction){
  const actRow=el('div','wang-bub-actions');
  if(info.secondaryAction){
   const secBtn=el('button','mini-btn',info.secondaryAction.label);secBtn.type='button';
   secBtn.onclick=e=>{e.stopPropagation();closeWangBubble();info.secondaryAction.run();};
   actRow.append(secBtn);
  }
  if(info.action){
   const actBtn=el('button','mini-btn primary',info.action.label);actBtn.type='button';
   actBtn.onclick=e=>{e.stopPropagation();closeWangBubble();info.action.run();};
   actRow.append(actBtn);
  }
  bub.append(actRow);
 }
 const rect=btn.getBoundingClientRect();
 const maxW=Math.min(284,Math.max(210,innerWidth-24));
 bub.style.width=maxW+'px';
 const left=Math.max(10,Math.min(innerWidth-maxW-10,rect.left-2));
 const top=Math.min(innerHeight-110,rect.bottom+8);
 bub.style.left=left.toFixed(0)+'px';
 bub.style.top=top.toFixed(0)+'px';
 bub.style.setProperty('--tail-x',Math.max(14,Math.min(maxW-20,(rect.left+rect.width/2)-left)).toFixed(0)+'px');
 bub.hidden=false;
 btn.setAttribute('aria-expanded','true');
 requestAnimationFrame(()=>bub.classList.add('is-open'));
 scheduleWangBubbleHide(5600);
}
for(const name of ['cleanup','refresh','settings','close'])$('#'+name).append(svg(name));
$('#shade-toggle')?.replaceChildren(svg('orb'),el('span','','收起球'));
initWangMascot();

function formatRelAge(ts){
 if(!Number.isFinite(ts)||ts<=0)return '';
 const diff=Math.max(0,Math.floor(Date.now()/1000-ts));
 if(diff<5)return '刚刚';
 if(diff<60)return diff+'s 前';
 if(diff<3600)return Math.floor(diff/60)+'m 前';
 return Math.floor(diff/3600)+'h 前';
}
const AGENT_ACTIVE_WINDOW_S=120;
const SOURCE_REFRESH_KEY={codex:'codex',opencode:'opencode',deepseek:'deepseek',antigravity:'antigravity_quota',antigravity_quota:'antigravity_quota',tokens:'tokens'};
function isStaleTs(ts,key){
 if(!Number.isFinite(ts)||ts<=0)return false;
 const source=SOURCE_REFRESH_KEY[key]||key;
 return (Date.now()/1000-ts)>(state?.stale_after?.[source]??(source==='antigravity_quota'?900:300));
}
function isAgentLive(ts){
 if(!Number.isFinite(ts)||ts<=0)return false;
 const age=Date.now()/1000-ts;
 return age>=-5&&age<=AGENT_ACTIVE_WINDOW_S;
}
function getLiveAgents(tokens){
 const map=tokens?.active_ts||{};
 return Object.entries(map)
  .map(([name,ts])=>({name,ts:Number(ts)}))
  .filter(item=>isAgentLive(item.ts))
  .sort((a,b)=>b.ts-a.ts);
}
function makeLivePulse(ts,label=''){
 const dot=el('span','live-pulse');
 dot.dataset.liveTs=String(ts);
 dot.title=label||('活跃中 · 最近写入 '+formatRelAge(ts));
 dot.setAttribute('aria-label',dot.title);
 dot.append(el('i','live-ring'),el('b','live-core'));
 return dot;
}
async function copyText(text,okMsg='已复制到剪贴板'){
 const value=String(text||'').trim();
 if(!value){toast('没有可复制的内容','warn');return false;}
 try{
  if(navigator.clipboard?.writeText){
   await navigator.clipboard.writeText(value);
   toast(okMsg,'ok');
   return true;
  }
 }catch{}
 try{
  const ta=document.createElement('textarea');
  ta.value=value;ta.setAttribute('readonly','');
  ta.style.cssText='position:fixed;left:-9999px;top:0;opacity:0';
  document.body.append(ta);ta.select();
  const ok=document.execCommand('copy');
  ta.remove();
  if(ok){toast(okMsg,'ok');return true;}
 }catch{}
 toast('复制失败，请手动复制','error');
 return false;
}
async function refreshSource(key,label=''){
 const src=SOURCE_REFRESH_KEY[key]||key;
 const res=await (src?call('refresh',{source:src}):call('refresh'));
 if(res){
  if(label)toast(`正在刷新 ${label}…`,'info');
  poll();
 }
 return res;
}
function refreshFreshnessNodes(){
 for(const node of document.querySelectorAll('[data-fresh-ts]')){
  const ts=Number(node.dataset.freshTs);
  if(!Number.isFinite(ts)||ts<=0)continue;
  const rel=formatRelAge(ts),prefix=node.dataset.freshPrefix||'',suffix=node.dataset.freshSuffix||'';
  set(node,prefix+rel+suffix);
  const staleKey=node.dataset.staleKey;
  if(staleKey)node.classList.toggle('is-stale',isStaleTs(ts,staleKey));
 }
 for(const node of document.querySelectorAll('[data-live-ts]')){
  const ts=Number(node.dataset.liveTs);
  const alive=isAgentLive(ts);
  node.hidden=!alive;
 }
 const bar=sections.tokens?.body?.querySelector('.active-agents-bar');
 if(bar){
  const anyLive=[...bar.querySelectorAll('.live-agent-chip')].some(c=>!c.hidden);
  bar.hidden=!anyLive;
 }
 if(sections.tokens?.section){
  const liveNow=getLiveAgents(state?.tokens);
  sections.tokens.section.dataset.live=String(liveNow.length>0);
 }
 if(state)updateWangMascot(state);
}
function flashTarget(node){
 if(!node)return;
 node.classList.remove('flash-pulse');
 void node.offsetWidth;
 node.classList.add('flash-pulse');
 setTimeout(()=>node.classList.remove('flash-pulse'),900);
}
function applyShadeUI(shaded){
 floatShaded=Boolean(shaded)&&windowMode==='float';
 document.documentElement.dataset.shaded=floatShaded?'true':'false';
 if(windowMode==='float')closeWangBubble();
 const wrap=$('#float-ball-wrap');
 if(wrap)wrap.setAttribute('aria-hidden',String(!(windowMode==='float'&&floatShaded)));
 const platter=$('#orbital-platter');
 if(platter){
  const showPlatter=(windowMode==='float'&&!floatShaded);
  platter.setAttribute('aria-hidden',String(!showPlatter));
  platter.classList.remove('is-collapsing');
  cancelPlatterAutoCollapse();
  if(!showPlatter)closePlatterCardUI(false);
  if(showPlatter){
   platterOpenedAt=Date.now();
   platter.classList.remove('is-open');
   void platter.offsetWidth;
   requestAnimationFrame(()=>platter.classList.add('is-open'));
   const hub=$('#platter-hub');
   if(hub&&!prefersReducedMotion()){
    clearTimeout(platterHubTimer);
    hub.classList.remove('is-petted');
    void hub.offsetWidth;
    hub.classList.add('is-petted');
    hub.dataset.mood='happy';
    platterHubTimer=setTimeout(()=>{
     hub.classList.remove('is-petted');
     hub.dataset.mood=wangLastMood;
    },680);
   }
  }else{
   platter.classList.remove('is-open');
  }
 }
 const btn=$('#shade-toggle');
 if(btn){
  btn.replaceChildren(svg('orb'),el('span','',floatShaded?'展开':'收起球'));
  btn.title=floatShaded?'展开环绕拼盘':'收起为桌面悬浮球';
  btn.setAttribute('aria-label',btn.title);
 }
}

const toastStack=(()=>{
 const items=[];
 let host=null,paused=false;
 const ensureHost=()=>{
  if(host)return host;
  host=$('#toast');
  if(!host)return null;
  host.classList.add('toast-stack');
  host.addEventListener('pointerenter',()=>{paused=true;host.classList.add('is-expanded');});
  host.addEventListener('pointerleave',()=>{paused=false;host.classList.remove('is-expanded');for(const it of items)schedule(it,1800);});
  return host;
 };
 const layout=()=>{
  const h=ensureHost();if(!h)return;
  items.forEach((it,idx)=>{it.el.dataset.idx=String(idx);});
  if(!items.length)h.hidden=true;
 };
 const dismiss=it=>{
  const idx=items.indexOf(it);if(idx<0)return;
  clearTimeout(it.timer);items.splice(idx,1);
  it.el.classList.remove('is-in');it.el.classList.add('is-out');
  layout();
  setTimeout(()=>{it.el.remove();if(!items.length&&host)host.hidden=true;},220);
 };
 const schedule=(it,ms)=>{
  clearTimeout(it.timer);
  it.timer=setTimeout(()=>{if(!paused)dismiss(it);},ms);
 };
 const inferTone=text=>{
  const s=String(text||'');
  if(/(失败|异常|错误|无法|无效|超时|拒绝|中断|不存在)/.test(s))return 'error';
  if(/(已保存|已恢复|已完成|已清理|成功|已复制|已开启)/.test(s))return 'ok';
  if(/(警告|注意|提示|请先|按住)/.test(s))return 'warn';
  return 'info';
 };
 return (text,tone='')=>{
  if($('#modal')?.open){
   const alertEl=$('#modal-alert');
   alertEl.hidden=false;set(alertEl,text);
   clearTimeout(toastTimer);toastTimer=setTimeout(()=>alertEl.hidden=true,6500);
   return;
  }
  const h=ensureHost();if(!h)return;
  const msg=String(text||'');
  // Deduplicate identical active message by refreshing its timer
  const existing=items.find(it=>it.text===msg);
  if(existing){schedule(existing,4500);return;}
  const kind=tone||inferTone(msg);
  const node=el('button','toast-item');node.type='button';node.dataset.tone=kind;
  node.setAttribute('aria-label',msg+'（点击关闭）');
  const dot=el('i','toast-dot');dot.setAttribute('aria-hidden','true');
  const txt=el('span','toast-msg',msg);
  const closeX=el('span','toast-x','×');closeX.setAttribute('aria-hidden','true');
  node.append(dot,txt,closeX);
  const entry={el:node,text:msg,timer:null};
  node.onclick=()=>dismiss(entry);
  h.hidden=false;
  h.prepend(node);
  items.unshift(entry);
  while(items.length>3)dismiss(items[items.length-1]);
  layout();
  requestAnimationFrame(()=>node.classList.add('is-in'));
  schedule(entry,kind==='error'?6500:4200);
 };
})();
function toast(text,tone=''){toastStack(text,tone);}
async function call(command,args={}){try{return await window.pywebview.api.action(command,args);}catch(error){toast(error.message||String(error));return null;}}
function savePrefs(patch=prefs){return call('prefs',patch);}
function applyModeUI(mode,fit=false){
 windowMode=(mode==='popover'||mode==='float')?mode:'main';
 document.documentElement.dataset.mode=windowMode;
 if(windowMode!=='float')applyShadeUI(false);
 const pinBtn=$('#pin-float');
 if(pinBtn){
  const isFloat=windowMode==='float';
  pinBtn.setAttribute('aria-pressed',String(isFloat));
  pinBtn.replaceChildren(svg(isFloat?'pin':'orb'),el('span','',isFloat?'大窗口':'悬浮球'));
  pinBtn.title=isFloat?'还原为矩形大窗口（快捷键 F）':'收起为桌面悬浮球（快捷键 F）';
  pinBtn.setAttribute('aria-label',pinBtn.title);
 }
 if(windowMode==='popover'&&state){
  renderPopTabs(state);
  renderPopView(state);
  if(fit)scheduleMiniFit();
 }
}
function applyPrefs(){
 document.documentElement.dataset.theme=prefs.theme||'dark';
 document.documentElement.dataset.glass=prefs.glass||'acrylic';
 document.documentElement.dataset.style=prefs.style||'default';
 const op=Number.isInteger(prefs.opacity)?prefs.opacity:100;
 document.documentElement.style.setProperty('--glass-t',(Math.max(0,Math.min(100,op))/100).toFixed(3));
 for(const [key,s]of Object.entries(sections)){
  const open=!prefs.compact&&Boolean(prefs.expanded?.[key]);
  s.section.classList.toggle('open',open);
  s.head.setAttribute('aria-expanded',String(open));
  s.fold.inert=!open;
 }
 const trendOpen=!prefs.compact&&(prefs.expanded?.trend!==false);
 trendCard.section.classList.toggle('open',trendOpen);
 trendCard.head.setAttribute('aria-expanded',String(trendOpen));
 trendCard.fold.inert=!trendOpen;
 const hmOpen=!prefs.compact&&(prefs.expanded?.heatmap!==false);
 heatmapCard.section.classList.toggle('open',hmOpen);
 heatmapCard.head.setAttribute('aria-expanded',String(hmOpen));
 heatmapCard.fold.inert=!hmOpen;
}

function isChanged(key,value){const encoded=JSON.stringify(value);if(last[key]===encoded)return false;last[key]=encoded;return true;}
const format=n=>n==null?'—':Number(n).toLocaleString('zh-CN');
const fmtMoney=v=>{const num=Number(v);return Number.isFinite(num)?num.toFixed(2):String(v??'0.00');};
function formatCnTokens(n){
 if(n==null||!Number.isFinite(n))return '—';
 if(n>=99995000)return Number((n/1e8).toFixed(2))+'亿';
 if(n>=1e4)return Number((n/1e4).toFixed(1))+'万';
 return format(n);
}
const short=formatCnTokens;
function formatPct(value,total){
 if(!total||!value)return '0%';
 const pct=(value/total)*100;
 if(pct>=10)return Math.round(pct)+'%';
 if(pct>=0.1)return Number(pct.toFixed(1))+'%';
 return '<0.1%';
}
function topModelsSummary(models){
 const grouped=new Map();
 for(const item of models||[]){
  if(!item.name||!Number.isFinite(item.tokens)||item.tokens<=0)continue;
  const key=item.key||item.name.toLocaleLowerCase(),entry=grouped.get(key)||{name:item.name,tokens:0};
  entry.tokens+=item.tokens;grouped.set(key,entry);
 }
 return [...grouped.values()].sort((a,b)=>b.tokens-a.tokens).slice(0,3)
  .map(e=>`${e.name} ${formatCnTokens(e.tokens)}`).join(' · ');
}

const isServerOk=s=>s.health?s.health==='ok':(s.state.includes('正常')&&!s.state.includes('异常'));
const isServerWarn=s=>s.health?s.health==='warn':(s.state.includes('异常')||s.state.includes('过期'));

const isServerOnline=s=>s.online??(isServerOk(s)||s.state?.startsWith('会话正常'));
const isServerOffline=s=>Boolean(s&&!isServerOnline(s)&&!isServerWarn(s)&&s.health!=='unknown');
function getAckOfflineSet(){
 return new Set(Array.isArray(prefs.ackOfflineSsh)?prefs.ackOfflineSsh:[]);
}
const isServerAckedOffline=s=>isServerOffline(s)&&getAckOfflineSet().has(s.id);
const isServerOfflineUnacked=s=>isServerOffline(s)&&!getAckOfflineSet().has(s.id);
function pruneRecoveredAckOffline(servers){
 const cur=Array.isArray(prefs.ackOfflineSsh)?prefs.ackOfflineSsh:[];
 if(!cur.length||!Array.isArray(servers))return;
 const byId=new Map(servers.map(s=>[s.id,s]));
 const kept=cur.filter(id=>{
  const srv=byId.get(id);
  return srv&&!isServerOnline(srv);
 });
 if(kept.length!==cur.length){
  prefs.ackOfflineSsh=kept;
  savePrefs({ackOfflineSsh:kept});
 }
}
async function ackOfflineServers(ids){
 const list=(Array.isArray(ids)?ids:[ids]).filter(Boolean);
 if(!list.length)return;
 const prev=Array.isArray(prefs.ackOfflineSsh)?[...prefs.ackOfflineSsh]:[];
 const prevExp={...(prefs.serverExpanded||{})};
 const next=[...new Set([...prev,...list])];
 prefs.ackOfflineSsh=next;
 const nextExp={...(prefs.serverExpanded||{})};
 for(const id of list)delete nextExp[id];
 prefs.serverExpanded=nextExp;
 const names=list.map(id=>state?.ssh?.find(s=>s.id===id)?.name||id);
 if(state)render(state);
 const saved=await savePrefs({ackOfflineSsh:next,serverExpanded:nextExp});
 if(saved===null){
  prefs.ackOfflineSsh=prev;
  prefs.serverExpanded=prevExp;
  if(state)render(state);
  return;
 }
 toast(`已省略 ${names.join('、')} 的断线提醒（重新上线后自动恢复监控）`,'ok');
}
async function unackOfflineServer(id){
 if(!id)return;
 const prev=Array.isArray(prefs.ackOfflineSsh)?[...prefs.ackOfflineSsh]:[];
 const next=prev.filter(x=>x!==id);
 if(next.length===prev.length)return;
 prefs.ackOfflineSsh=next;
 const name=state?.ssh?.find(s=>s.id===id)?.name||id;
 if(state)render(state);
 const saved=await savePrefs({ackOfflineSsh:next});
 if(saved===null){
  prefs.ackOfflineSsh=prev;
  if(state)render(state);
  return;
 }
 toast(`已恢复 ${name} 的断线提醒`,'info');
}
const sshFocus=servers=>servers.find(s=>!isServerOk(s)&&!isServerAckedOffline(s))||servers.find(s=>isServerOnline(s)&&s.occupancy?.status&&s.occupancy.status!=='idle')||servers.find(isServerOnline)||servers[0];
function sshShortState(server){
 if(server.login_warning||server.state?.includes('登录异常'))return '登录异常';
 if(server.state?.includes('过期'))return '已过期';
 if(server.health==='unknown')return server.state?.includes('检测')?'检测中':'未知';
 return isServerOk(server)?(server.occupancy?.short||'在线'):isServerWarn(server)?'异常':'离线';
}

const qShortName={codex:'Codex',opencode:'Go',antigravity:'反重力'};
function balanceOutdated(data){
 return Boolean(data?.balance?.error||data?.errors?.deepseek||isStaleTs(data?.balance?.updated_ts,'deepseek'));
}
function quotaOverview(data){
 const current=[],previous=[],failedProviders=[];
 for(const [provKey,q] of Object.entries(data.quotas||{})){
  const hasErr=Boolean(q?.error||data.errors?.[SOURCE_REFRESH_KEY[provKey]||provKey]);
  const isStale=isStaleTs(q?.updated_ts,provKey);
  const info={provKey,provLabel:qShortName[provKey]||provKey,hasErr,isStale,updated:q?.updated||''};
  if(hasErr||isStale)failedProviders.push(info);
  for(const meter of q?.meters||[]){
   if(Number.isFinite(meter.remaining))(hasErr||isStale?previous:current).push({...info,meter});
  }
 }
 const rank=(a,b)=>Number(Boolean(b.meter.limited))-Number(Boolean(a.meter.limited))||a.meter.remaining-b.meter.remaining;
 current.sort(rank);previous.sort(rank);
 return {current,previous,failedProviders,worst:current[0]||previous[0]||null};
}

function render(data){
 state=data;disconnected=false;document.body.classList.remove('disconnected');
 if(!ready){
  const mergedExpanded={...prefs.expanded,...data.prefs?.expanded};
  if(data.prefs?.expanded&&data.prefs.expanded.quotas===undefined){
   mergedExpanded.quotas=Boolean(mergedExpanded.codex||mergedExpanded.opencode||mergedExpanded.deepseek);
  }
  if(!data.prefs?.mainLayoutInit){
   mergedExpanded.tokens=true;mergedExpanded.quotas=true;mergedExpanded.ssh=true;
  }
  prefs={...prefs,...data.prefs,expanded:mergedExpanded,compact:false};
  popoverTab=data.prefs?.popoverTab||'agent';
  if(data.prefs?.popoverExpanded)popShowAll={...popShowAll,...data.prefs.popoverExpanded};
  applyPrefs();
  applyModeUI(data.mode||windowMode,false);
  if((data.mode||windowMode)==='float'){
   applyShadeUI(data.shaded!==false);
   if(data.previewCard&&data.shaded===false){
    platterCardKind=data.previewCard;
    applyPlatterCardState(true,platterCardSide);
   }
  }
  ready=true;
  if(!data.prefs?.mainLayoutInit){
   prefs.mainLayoutInit=true;
   savePrefs({mainLayoutInit:true,compact:false,expanded:prefs.expanded});
  }
 }else if(data.mode&&data.mode!==windowMode){
  applyModeUI(data.mode,false);
 }
 if(!draggingOpacity&&Number.isInteger(data.prefs?.opacity)&&prefs.opacity!==data.prefs.opacity){
  prefs.opacity=data.prefs.opacity;
  document.documentElement.style.setProperty('--glass-t',(Math.max(0,Math.min(100,prefs.opacity))/100).toFixed(3));
  const slider=$('#opacity-range');
  if(slider&&$('#modal').open&&modalKind==='settings'){
   slider.value=String(prefs.opacity);
   slider.style.setProperty('--pct',prefs.opacity+'%');
   set($('#opacity-value'),prefs.opacity+'%');
  }
 }
 if(ready)pruneRecoveredAckOffline(data.ssh);
 const ackedOff=(data.ssh||[]).filter(isServerAckedOffline);
 const activeSsh=(data.ssh||[]).filter(s=>!isServerAckedOffline(s));
 const overview=quotaOverview(data);
 const qInfo=summarizeQuotas(data,overview);
 for(const [key,s]of Object.entries(sections)){
  let summaryText=data.sections[key]?.summary||'正在读取…';
  let badgeText=data.sections[key]?.badge||'—';
  let stale=Boolean(data.errors?.[key]);
  let health=data.sections[key]?.health||'unknown';
  if(key==='tokens'&&!data.errors?.tokens&&data.tokens?.total!=null){
   badgeText=formatCnTokens(data.tokens.total);
   const modelLine=topModelsSummary(data.tokens.models);
   if(modelLine)summaryText=modelLine;
  }else if(key==='quotas'){
   summaryText=qInfo.summary;badgeText=qInfo.badge;stale=qInfo.stale;health=qInfo.health;
  }else if(key==='ssh'&&ackedOff.length){
   const up=activeSsh.filter(isServerOnline).length;
   const warnCnt=activeSsh.filter(sr=>isServerWarn(sr)||Boolean(sr.login_warning)).length;
   const unackedOffCnt=activeSsh.filter(isServerOfflineUnacked).length;
   if(activeSsh.length===0){
    badgeText=`已省略 ${ackedOff.length} 台断线`;
    health='unknown';
   }else if(unackedOffCnt>0){
    badgeText=`${up}/${activeSsh.length} 在线 · ${unackedOffCnt} 台断线`;
    health=up>0?'warn':'danger';
   }else if(warnCnt>0){
    badgeText=`${up}/${activeSsh.length} 在线 · ${warnCnt} 台异常`;
    health='warn';
   }else{
    badgeText=`${up}/${activeSsh.length} 在线（省略 ${ackedOff.length} 台）`;
    health='ok';
   }
  }
  set(s.summary,summaryText);
  set(s.badge,badgeText);
  s.summary.title=s.summary.textContent;
  s.section.dataset.stale=String(stale);
  s.section.dataset.health=health;
 }
 setKpiValue($('#total'),formatCnTokens(data.tokens.total));
 $('#total').title=data.tokens.total!=null?`${format(data.tokens.total)} tokens`:'';

 const {worst,failedProviders,previous}=overview;
 lowestQuotaProvider=worst?.provKey||failedProviders[0]?.provKey||null;
 const lowLblEl=$('#lowest-label'),lowValEl=$('#lowest'),lowSubEl=$('#lowest-sub');
 if(lowSubEl)lowSubEl.title='';
 lowValEl.closest('.kpi-btn').title='点击查看额度详情';
 if(worst){
  const winName=shortQuotaLabel(worst.meter.label);
  if(lowLblEl)set(lowLblEl,`${worst.provLabel} · ${winName}`);
  const pctText=(worst.hasErr||worst.isStale?'上次 ':'')+Math.round(worst.meter.remaining)+'%';
  setKpiValue(lowValEl,pctText);
  const otherFails=failedProviders.filter(f=>f.provKey!==worst.provKey);
  let subText='';
  if(worst.hasErr){
   subText=worst.updated?`更新失败 · 上次 ${worst.updated.slice(0,5)}`:'更新失败 · 上次数据';
  }else if(worst.isStale){
   subText=worst.updated?`数据过期 · ${worst.updated.slice(0,5)}`:'数据可能已过期';
  }else if(worst.meter.reset){
   subText=worst.meter.reset;
  }else if(worst.updated){
   subText='更新于 '+worst.updated.slice(0,5);
  }
  if(otherFails.length&&!worst.hasErr&&!worst.isStale){
   const lastKnown=previous[0];
   subText=lastKnown
    ?`${lastKnown.provLabel} 上次 ${Math.round(lastKnown.meter.remaining)}% · ${lastKnown.hasErr?'更新失败':'已过期'}`
    :`${otherFails.length} 项异常 · 仅计已更新`;
  }
  if(lowSubEl){lowSubEl.title=subText;set(lowSubEl,subText);lowSubEl.dataset.warn=String(worst.hasErr||worst.isStale||otherFails.length>0);}
  const worstColor=(worst.hasErr||worst.isStale)?'var(--amber)':worst.meter.limited?'var(--red)':worst.meter.remaining<20?'var(--red)':worst.meter.remaining<50?'var(--amber)':'var(--green)';
  lowValEl.style.color=worstColor;
  const kpiBtn=lowValEl.closest('.kpi-btn');
  if(kpiBtn)kpiBtn.title=`${worst.provLabel} · ${worst.meter.label} ${worst.hasErr||worst.isStale?'上次':''}剩余 ${Math.round(worst.meter.remaining)}%`+(subText?' · '+subText:'')+'（点击直达）';
 }else if(failedProviders.length){
  const f0=failedProviders[0];
  if(lowLblEl)set(lowLblEl,(qShortName[f0.provKey]||'额度')+' · 读取异常');
  setKpiValue(lowValEl,'失败');
  lowValEl.style.color='var(--amber)';
  if(lowSubEl){set(lowSubEl,f0.updated?`上次成功于 ${f0.updated.slice(0,5)}`:'点击查看详情或重试');lowSubEl.dataset.warn='true';}
 }else{
  if(lowLblEl)set(lowLblEl,'最低剩余额度');
  setKpiValue(lowValEl,'—');
  lowValEl.style.color='var(--muted)';
  if(lowSubEl){set(lowSubEl,'等待读取…');lowSubEl.dataset.warn='false';}
 }

 const dsBal=data.balance?.balances?.[0];
 const dsErr=Boolean(data.balance?.error||data.errors?.deepseek);
 const dsStale=isStaleTs(data.balance?.updated_ts,'deepseek');
 const dsNode=$('#ds-balance');
 if(dsNode){
  if(dsBal){
   const sign=dsBal.currency==='CNY'?'¥':'$';
   setKpiValue(dsNode,sign+fmtMoney(dsBal.total)+(dsErr||dsStale?'*':''));
   dsNode.style.color=(dsErr||dsStale)?'var(--amber)':data.balance?.available===false?'var(--red)':'var(--green)';
  }else{
   setKpiValue(dsNode,'—');
   dsNode.style.color=dsErr?'var(--amber)':'var(--muted)';
  }
  dsNode.title=dsErr?('读取异常 · '+(data.balance?.error||data.errors?.deepseek)):dsStale?'DeepSeek 余额数据已过期，建议刷新':'DeepSeek API 可用余额';
 }
 const online=activeSsh.filter(isServerOnline).length;
 const hasWarnSsh=activeSsh.some(s=>isServerWarn(s)||s.health==='unknown');
 const activeTotal=activeSsh.length;
 setKpiValue($('#online'),!data.ssh.length?'—':activeTotal?online+'/'+activeTotal:'已省略');
 $('#online').style.color=!data.ssh.length||!activeTotal?'var(--muted)':(online===activeTotal&&!hasWarnSsh)?'var(--green)':(online>0||hasWarnSsh)?'var(--amber)':'var(--red)';
 $('#online').title=ackedOff.length?`${sections.ssh?.badge?.textContent||''}（已省略：${ackedOff.map(s=>s.name).join('、')}）`:(data.sections.ssh?.badge||'');
 const sshNotice=$('#ssh-sub');
 const loginWarnings=activeSsh.filter(s=>s.login_warning).length;
 if(loginWarnings){
  set(sshNotice,`${loginWarnings} 台登录异常`);
  sshNotice.dataset.warn='true';
 }else if(hasWarnSsh){
  set(sshNotice,sshShortState(sshFocus(activeSsh)));
  sshNotice.dataset.warn='true';
 }else if(ackedOff.length){
  set(sshNotice,`已省略 ${ackedOff.length} 台断线`);
  sshNotice.dataset.warn='false';
 }else{
  set(sshNotice,'');
  sshNotice.dataset.warn='false';
 }
 if(data.errors?.tokens)$('#total').style.color='var(--amber)';else $('#total').style.color='';

 // P1-1: Float shaded strip with 2 user-pinned high-contrast clickable chips
 renderShadeStrip(data,{worst,failedProviders,dsBal,dsErr,dsStale});
 updateWangMascot(data);
 if(isChanged('tokens',data.tokens)){
  renderTokens(data.tokens);
  if($('#modal').open&&modalKind==='history'&&data.tokens.days?.length)refreshHistory();
 }
 if(isChanged('heatmap',data.heatmap))renderHeatmap(data.heatmap);
 const staleFlags=[...Object.entries(data.quotas||{}).map(([k,q])=>isStaleTs(q?.updated_ts,k)),dsStale];
 if(isChanged('quotas_bundle',{staleFlags,quotas:data.quotas,balance:data.balance,antigravity:data.antigravity,ag:data.tokens?.sources?.['反重力'],agNote:data.tokens?.model_note})){
  renderQuotasSection(data);
 }
 if(isChanged('ssh',{servers:data.ssh,server:prefs.server,exp:prefs.serverExpanded,ack:prefs.ackOfflineSsh}))renderSSH(data.ssh);
 if($('#modal').open&&modalKind==='status'&&isChanged('modal_status',{h:data.sources_health,e:data.errors,r:data.refreshing})){
  renderStatusModalBody();
 }
 if(windowMode==='popover'){
  renderPopTabs(data);
  const typingFilter=document.activeElement?.classList?.contains('pop-filter-input');
  if(!typingFilter&&isChanged('pop_view',{staleFlags,tab:popoverTab,tokens:data.tokens,quotas:data.quotas,balance:data.balance,ag:data.antigravity,ssh:data.ssh,errors:data.errors,ack:prefs.ackOfflineSsh})){
   renderPopView(data);
  }
 }
 refreshFreshnessNodes();
 set($('#footer'),data.footer);
 const healthAlert=(data.sources_health||[]).some(item=>item.state==='error'||item.state==='warn'||item.state==='stale');
 $('.status-dot').style.background=(Object.keys(data.errors||{}).length||healthAlert)?'var(--amber)':'var(--green)';
 const statusTips=(data.sources_health||[]).filter(item=>item.detail||item.state==='stale')
  .map(item=>`${item.label}：${item.detail||'数据已过期'}`);
 $('#status').title=statusTips.join('\n')||Object.values(data.errors||{}).join('\n')||'点击查看各数据源健康状态';
 const isBusy=Boolean(data.refreshing);
 const refBtn=$('#refresh');
 refBtn.classList.toggle('refreshing',isBusy);
 refBtn.setAttribute('aria-busy',String(isBusy));
 if(manualRefreshPending&&wasRefreshing&&!isBusy){
  manualRefreshPending=false;
  clearTimeout(refreshDoneTimer);
  refBtn.classList.add('done');
  refBtn.replaceChildren(svg('check'));
  refreshDoneTimer=setTimeout(()=>{refBtn.classList.remove('done');refBtn.replaceChildren(svg('refresh'));},1400);
 }
 wasRefreshing=isBusy;
 $('#live').textContent=data.time.slice(0,5);
}

const agentMeta={
 Codex:{tone:'codex',badge:'C'},
 WorkBuddy:{tone:'workbuddy',badge:'W'},
 ZCode:{tone:'zcode',badge:'Z'},
 OpenCode:{tone:'opencode',badge:'O'},
 'DeepSeek Harness':{tone:'harness',badge:'D'},
 '反重力':{tone:'antigravity',badge:'A'}
};

function makeSigBars(level,tone=''){
 const wrap=el('span','sig-bars');
 if(tone)wrap.dataset.tone=tone;
 for(let i=0;i<3;i++){const bar=el('i',i<level?'lit':'');wrap.append(bar);}
 return wrap;
}

function makePopRow({key,tone,badge,title,alertBadge,metaText,metaTone,sigLevel,sigTone,detailBuilder}){
 const wrap=el('div','pop-row-wrap');
 const open=Boolean(popOpenRows[key]);
 if(open)wrap.classList.add('open');
 const btn=el('button','pop-row');btn.type='button';
 if(detailBuilder)btn.setAttribute('aria-expanded',String(open));
 const ico=el('span','pop-ico tone-'+tone,badge);
 const name=el('span','pop-title',title);
 btn.append(ico,name);
 if(alertBadge){
  const ab=el('span','pop-badge '+(alertBadge.tone||'warn'));
  if(alertBadge.tone==='live'){
   ab.append(el('i','live-mini-dot'),document.createTextNode(alertBadge.text));
   if(Number.isFinite(alertBadge.liveTs))ab.dataset.liveTs=String(alertBadge.liveTs);
  }else{
   ab.textContent=alertBadge.text;
  }
  if(alertBadge.title)ab.title=alertBadge.title;
  btn.append(ab);
 }
 const meta=el('span','pop-meta'+(metaTone?' '+metaTone:''),metaText);
 btn.append(meta);
 if(Number.isInteger(sigLevel))btn.append(makeSigBars(sigLevel,sigTone));
 if(detailBuilder){
  const chev=svg('chevron');chev.classList.add('pop-chev');btn.append(chev);
  btn.onclick=()=>{
   popOpenRows[key]=!popOpenRows[key];
   renderPopView(state);
   scheduleMiniFit();
  };
 }
 wrap.append(btn);
 if(open&&detailBuilder){
  const detail=el('div','pop-detail');
  detailBuilder(detail);
  wrap.append(detail);
 }
 return wrap;
}

function appendMoreToggle(card,tabKey,hiddenCount){
 if(hiddenCount<=0&&!popShowAll[tabKey])return;
 const expanded=Boolean(popShowAll[tabKey]);
 const btn=el('button','pop-more');btn.type='button';
 btn.append(el('span','',expanded?'收起更多':`显示其余 ${hiddenCount} 个`),svg(expanded?'up':'down'));
 btn.onclick=()=>{
  popShowAll[tabKey]=!expanded;
  savePrefs({popoverExpanded:popShowAll});
  renderPopView(state);
  scheduleMiniFit();
 };
 card.append(btn);
}

function renderPopTabs(data){
 const container=$('#pop-tabs');if(!container)return;
 const sources=Object.keys(data?.tokens?.sources||{});
 const agentCount=sources.length||6;
 const qInfo=summarizeQuotas(data||{quotas:{},balance:{},tokens:{},errors:{}});
 const servers=data?.ssh||[],activeServers=servers.filter(s=>!isServerAckedOffline(s)),online=activeServers.filter(isServerOnline).length;
 const tabs=[
  {id:'agent',label:'Agent',count:String(agentCount)},
  {id:'quotas',label:'额度',dot:qInfo.health==='danger'?'danger':qInfo.health==='warn'?'warn':''},
  {id:'usage',label:'用量'},
  {id:'ssh',label:'SSH',count:activeServers.length?`${online}/${activeServers.length}`:(servers.length?'省':'')}
 ];
 let glide=container.querySelector('.tab-glide');
 const firstBuild=!glide||container.querySelectorAll('.pop-tab').length!==tabs.length;
 if(firstBuild){
  container.replaceChildren();
  glide=el('span','tab-glide');glide.setAttribute('aria-hidden','true');
  container.append(glide);
  for(const t of tabs){
   const btn=el('button','pop-tab');btn.type='button';btn.dataset.tabId=t.id;
   btn.setAttribute('role','tab');
   btn.append(el('span','tab-label',t.label));
   btn.onclick=()=>{
    if(popoverTab===t.id)return;
    popoverTab=t.id;
    savePrefs({popoverTab});
    renderPopTabs(state);
    renderPopView(state);
    scheduleMiniFit();
   };
   btn.addEventListener('keydown',e=>{
    const all=[...container.querySelectorAll('.pop-tab')];
    const idx=all.indexOf(btn);
    if(idx<0)return;
    let nextIdx=-1;
    if(e.key==='ArrowRight')nextIdx=(idx+1)%all.length;
    else if(e.key==='ArrowLeft')nextIdx=(idx-1+all.length)%all.length;
    else if(e.key==='Home')nextIdx=0;
    else if(e.key==='End')nextIdx=all.length-1;
    if(nextIdx>=0){e.preventDefault();all[nextIdx].focus();all[nextIdx].click();}
   });
   container.append(btn);
  }
 }
 let activeBtn=null;
 for(const t of tabs){
  const btn=container.querySelector(`.pop-tab[data-tab-id="${t.id}"]`);if(!btn)continue;
  const selected=popoverTab===t.id;
  btn.setAttribute('aria-selected',String(selected));
  if(selected)activeBtn=btn;
  let cnt=btn.querySelector('.tab-count');
  if(t.count){if(!cnt){cnt=el('span','tab-count');btn.append(cnt);}set(cnt,t.count);}
  else cnt?.remove();
  let dot=btn.querySelector('.tab-dot');
  if(t.dot){if(!dot){dot=el('i');btn.append(dot);}dot.className='tab-dot '+t.dot;}
  else dot?.remove();
 }
 positionGlide(container,glide,activeBtn,firstBuild);
}

function renderAgentTab(data,card){
 const sources=data.tokens?.sources||{};
 const activeTs=data.tokens?.active_ts||{};
 const models=data.tokens?.models||[];
 const hasData=Object.keys(sources).length>0;
 const entries=hasData?Object.entries(sources):Object.keys(agentMeta).map(name=>[name,null]);
 const list=entries.map(([name,val])=>({name,tokens:Number.isFinite(val)?val:0,pending:val==null,ts:Number(activeTs[name])||0}))
  .sort((a,b)=>(Number(isAgentLive(b.ts))-Number(isAgentLive(a.ts)))||(b.tokens-a.tokens));
 const maxVal=Math.max(1,...list.map(x=>x.tokens));
 const shown=popShowAll.agent?list:list.slice(0,3);
 for(const item of shown){
  const meta=agentMeta[item.name]||{tone:'codex',badge:item.name.slice(0,1)};
  const itemModels=models.filter(m=>m.source===item.name&&Number.isFinite(m.tokens)&&m.tokens>0)
   .sort((a,b)=>b.tokens-a.tokens);
  const sig=item.tokens<=0?0:item.tokens>=maxVal*0.45?3:item.tokens>=maxVal*0.08?2:1;
  const summaryText=item.pending?'读取中…':item.tokens>0
   ?(`${formatCnTokens(item.tokens)} tokens`+(itemModels.length?` · ${itemModels.length} 模型`:''))
   :'今日 0 tokens';
  const live=isAgentLive(item.ts);
  const alertBadge=item.name==='反重力'&&data.antigravity?.error
   ?{text:'!',tone:'warn',title:data.antigravity.error}
   :live?{text:'活跃',tone:'live',liveTs:item.ts,title:'活跃中 · 最近写入 '+formatRelAge(item.ts)}:null;
  card.append(makePopRow({
   key:'agent:'+item.name,
   tone:meta.tone,badge:meta.badge,title:item.name,alertBadge,
   metaText:summaryText,metaTone:item.tokens>0?'ok':'',sigLevel:sig,sigTone:item.tokens>0?'ok':'',
   detailBuilder:detail=>{
    if(item.ts>0){
     const kvAct=el('div','pop-kv');
     const ageEl=el('strong','',formatRelAge(item.ts));
     ageEl.dataset.freshTs=String(item.ts);
     kvAct.append(el('span','',live?'状态 · 活跃写入中':'最近写入'),ageEl);
     detail.append(kvAct);
    }
    if(itemModels.length){
     for(const m of itemModels.slice(0,5)){
      const kv=el('div','pop-kv');
      kv.append(el('span','',m.name),el('strong','',formatCnTokens(m.tokens)));
      detail.append(kv);
     }
     if(itemModels.length>5)detail.append(el('div','pop-kv-note',`其余 ${itemModels.length-5} 个模型详见主窗口`));
    }else{
     detail.append(el('div','pop-kv-note','今日暂无本机消耗记录。'));
    }
    if(item.name==='反重力'){
     detail.append(el('div','pop-kv-note','提示：客户端内使用 /usage 可查看实时剩余额度'));
    }
   }
  }));
 }
 if(list.length>3)appendMoreToggle(card,'agent',list.length-3);
}

function renderQuotasTab(data,card){
 const items=[];
 for(const [key,title,tone,badge] of [['codex','GPT / Codex','codex','C'],['opencode','OpenCode Go','opencode','O']]){
  const q=data.quotas?.[key]||{meters:[],error:'',updated:''};
  const meters=q.meters||[];
  const minVal=meters.length?Math.min(...meters.map(m=>Number.isFinite(m.remaining)?m.remaining:100)):null;
  const isLim=meters.some(m=>m.limited);
  const old=q.error||isStaleTs(q.updated_ts,key);
  const metaTone=old?'warn':isLim||(minVal!==null&&minVal<20)?'danger':minVal!==null&&minVal<50?'warn':'ok';
  const text=meters.length
   ?meters.map(m=>`${({'5 小时':'5h','1 周':'7d','每周':'7d','每月':'月'})[m.label]||m.label} ${Math.round(m.remaining)}%`).join(' · ')
   :(q.error?'读取失败':'等待中');
  const sig=minVal===null?0:isLim||minVal<15?1:minVal<50?2:3;
  items.push({
   key:'q:'+key,tone,badge,title,
   alertBadge:q.error?{text:'!',tone:'warn',title:q.error}:null,
   metaText:(old&&meters.length?'上次 ':'')+text,metaTone,sigLevel:sig,sigTone:metaTone,
   detailBuilder:detail=>{
    if(!meters.length)detail.append(el('div','pop-kv-note',q.error||'等待额度采集…'));
    for(const m of meters){
     const kv=el('div','pop-kv pop-kv-meter');
     const rem=Number.isFinite(m.remaining)?Math.max(0,Math.min(100,m.remaining)):null;
     const lvl=old?'warn':m.limited||(rem!==null&&rem<20)?'danger':rem!==null&&rem<50?'warn':'ok';
     const topRow=el('div','pop-kv-top');
     const paceTag=(m.pace&&(m.pace.level==='warn'||m.pace.level==='danger')&&m.pace.label)?` · ${m.pace.label}`:'';
     topRow.append(el('span','',m.label+(m.reset?' · '+m.reset:'')+paceTag),el('strong','pop-kv-pct '+lvl,rem===null?'—':Math.round(rem)+'%'));
     const bar=el('div','pop-mini-bar'),fill=el('span','pop-mini-fill '+lvl);
     fill.style.width=(rem??0)+'%';bar.append(fill);
     kv.append(topRow,bar);
     if(m.pace?.detail)kv.title=m.pace.detail;
     detail.append(kv);
    }
    if(q.error)detail.append(el('div','pop-kv-note',q.error));
   }
  });
 }
 const bal=data.balance||{available:null,balances:[],error:''};
 const b0=bal.balances?.[0];
 const sign=b0?(b0.currency==='CNY'?'¥':'$'):'¥';
 const dsOld=bal.error||isStaleTs(bal.updated_ts,'deepseek');
 const dsTone=dsOld?'warn':bal.available===false?'danger':b0?'ok':'';
 items.push({
  key:'q:deepseek',tone:'deepseek',badge:'D',title:'DeepSeek API',
  alertBadge:bal.error?{text:'!',tone:'warn',title:bal.error}:null,
  metaText:b0?`${dsOld?'上次 ':''}${sign}${fmtMoney(b0.total)} · ${bal.available?'可调用':'不可用'}`:(bal.error?'读取失败':'等待中'),
  metaTone:dsTone,sigLevel:b0?(bal.available?3:1):0,sigTone:dsTone,
  detailBuilder:detail=>{
   if(b0){
    const kv=el('div','pop-kv');
    kv.append(el('span','',`赠金 ${sign}${fmtMoney(b0.granted)} · 充值 ${sign}${fmtMoney(b0.topped_up)}`),el('strong','',sign+fmtMoney(b0.total)));
    detail.append(kv);
   }else{
    detail.append(el('div','pop-kv-note',bal.error||'等待余额数据…'));
   }
  }
 });
 const ag=data.antigravity||{};
 const agToday=ag.today??data.tokens?.sources?.['反重力']??null;
 const agQ=data.quotas?.antigravity||{meters:[],error:'',updated:''};
 const agMeters=agQ.meters||[];
 const agMin=agMeters.length?Math.min(...agMeters.map(m=>Number.isFinite(m.remaining)?m.remaining:100)):null;
 const agLim=agMeters.some(m=>m.limited);
 const agOld=agQ.error||isStaleTs(agQ.updated_ts,'antigravity');
 const agTone=agOld?'warn':agLim||(agMin!==null&&agMin<20)?'danger':agMin!==null&&agMin<50?'warn':agMeters.length?'ok':'';
 const agShortLabel=l=>l.replace('Gemini ','G').replace('Claude ','C');
 const agText=agMeters.length
  ?agMeters.slice(0,3).map(m=>`${agShortLabel(m.label)} ${Math.round(m.remaining)}%`).join(' · ')
  :(agToday!=null?`今日 ${formatCnTokens(agToday)}`:(agQ.error?'读取失败':'等待中'));
 const agSig=agMin===null?(agToday>0?2:0):(agLim||agMin<15?1:agMin<50?2:3);
 items.push({
  key:'q:antigravity',tone:'antigravity',badge:'A',title:'反重力',
  alertBadge:agQ.error?{text:'!',tone:'warn',title:agQ.error}:null,
  metaText:(agOld&&agMeters.length?'上次 ':'')+agText,
  metaTone:agTone,sigLevel:agSig,sigTone:agTone||(agToday>0?'ok':''),
  detailBuilder:detail=>{
   for(const m of agMeters){
    const kv=el('div','pop-kv pop-kv-meter');
    const rem=Number.isFinite(m.remaining)?Math.max(0,Math.min(100,m.remaining)):null;
    const lvl=agOld?'warn':m.limited||(rem!==null&&rem<20)?'danger':rem!==null&&rem<50?'warn':'ok';
    const topRow=el('div','pop-kv-top');
    const paceTag=(m.pace&&(m.pace.level==='warn'||m.pace.level==='danger')&&m.pace.label)?` · ${m.pace.label}`:'';
    topRow.append(el('span','',m.label+(m.reset?' · '+m.reset:'')+paceTag),el('strong','pop-kv-pct '+lvl,rem===null?'—':Math.round(rem)+'%'));
    const bar=el('div','pop-mini-bar'),fill=el('span','pop-mini-fill '+lvl);
    fill.style.width=(rem??0)+'%';bar.append(fill);
    kv.append(topRow,bar);
    if(m.pace?.detail)kv.title=m.pace.detail;
    detail.append(kv);
   }
   const kv=el('div','pop-kv');
   kv.append(el('span','','今日已记录用量'),el('strong','',agToday!=null?formatCnTokens(agToday):'—'));
   detail.append(kv);
   if(agQ.error)detail.append(el('div','pop-kv-note',agQ.error));
  }
 });
 const shown=popShowAll.quotas?items:items.slice(0,3);
 for(const spec of shown)card.append(makePopRow(spec));
 if(items.length>3)appendMoreToggle(card,'quotas',items.length-3);
}

function buildPopFilter(tabKey,placeholder,onUpdate){
 const wrap=el('div','pop-filter-wrap');
 const inp=document.createElement('input');
 inp.type='search';inp.className='pop-filter-input';inp.placeholder=placeholder;
 inp.value=popFilter[tabKey]||'';inp.setAttribute('aria-label',placeholder);
 const clearBtn=el('button','pop-filter-clear','×');clearBtn.type='button';clearBtn.hidden=!inp.value;clearBtn.setAttribute('aria-label','清除筛选');
 inp.addEventListener('input',()=>{
  popFilter[tabKey]=inp.value;
  clearBtn.hidden=!inp.value;
  onUpdate();
  scheduleMiniFit();
 });
 clearBtn.onclick=()=>{
  popFilter[tabKey]='';inp.value='';clearBtn.hidden=true;
  onUpdate();scheduleMiniFit();inp.focus();
 };
 wrap.append(inp,clearBtn);
 return wrap;
}

function renderUsageTab(data,card){
 const total=data.tokens?.total;
 const days=Array.isArray(data.tokens?.days)?data.tokens.days.slice(0,7):[];
 const hero=el('div','usage-hero'),top=el('div','usage-hero-top');
 const prior=days.slice(1),valid=prior.length===6&&prior.every(d=>Number.isFinite(d.total)&&d.total>=0),avg=valid?prior.reduce((s,d)=>s+d.total,0)/prior.length:0;
 const paceShort=(data.tokens?.complete&&avg>0&&Number.isFinite(days[0]?.total))
  ?`较6日均 ${Math.round(days[0].total/avg*100)}% · 均 ${short(avg)}`:'本机今日已记录';
 top.append(el('strong','',total!=null?`${formatCnTokens(total)} tokens`:'—'),el('span','',paceShort));
 hero.append(top);
 const grouped=new Map();
 for(const item of data.tokens?.models||[]){
  if(!item.name||!Number.isFinite(item.tokens)||item.tokens<=0)continue;
  const k=item.key||item.name.toLocaleLowerCase(),e=grouped.get(k)||{name:item.name,tokens:0};
  e.tokens+=item.tokens;grouped.set(k,e);
 }
 const models=[...grouped.values()].sort((a,b)=>b.tokens-a.tokens);
 const sum=models.reduce((s,m)=>s+m.tokens,0)||total||0;
 if(models.length&&sum>0){
  const bar=el('div','pop-bar-track');
  models.slice(0,6).forEach((m,i)=>{
   const seg=el('span','');seg.style.width=Math.max(2,(m.tokens/sum*100))+'%';
   seg.style.background=`var(--donut-${i%6})`;bar.append(seg);
  });
  hero.append(bar);
 }
 card.append(hero);
 const listBox=el('div','pop-list-box');
 const fillModels=()=>{
  listBox.replaceChildren();
  const q=(popFilter.usage||'').trim().toLocaleLowerCase();
  const filtered=q?models.filter(m=>m.name.toLocaleLowerCase().includes(q)):models;
  const shown=(q||popShowAll.usage)?filtered:filtered.slice(0,3);
  if(!shown.length){
   listBox.append(el('div','pop-empty',q?'没有匹配的模型':'今日暂无可归属模型的用量记录'));
  }else{
   shown.forEach((m,i)=>{
    const wrap=el('div','pop-row-wrap'),row=el('div','pop-row');
    const dot=el('span','pop-ico','');
    dot.style.background=`var(--donut-${i%6})`;dot.style.width='10px';dot.style.height='10px';dot.style.borderRadius='50%';
    const bar=el('span','usage-model-bar'),fill=el('span','');
    fill.style.width=sum?Math.max(3,Math.round(m.tokens/sum*100))+'%':'0%';
    fill.style.background=`var(--donut-${i%6})`;bar.append(fill);
    row.append(dot,el('span','pop-title',m.name),el('span','pop-meta',`${formatCnTokens(m.tokens)} · ${formatPct(m.tokens,sum)}`),bar);
    wrap.append(row);listBox.append(wrap);
   });
  }
  if(!q&&models.length>3)appendMoreToggle(listBox,'usage',models.length-3);
 };
 if(models.length>5||(popFilter.usage||'').trim())card.append(buildPopFilter('usage','筛选模型…',fillModels));
 fillModels();
 card.append(listBox);
 const histBtn=el('button','pop-more');histBtn.type='button';
 histBtn.append(el('span','','查看近 7 天趋势与明细'),svg('chevron'));
 histBtn.onclick=showHistory;
 card.append(histBtn);
}

function renderSshTab(data,card){
 const servers=data.ssh||[];
 if(!servers.length){
  const empty=el('div','pop-empty');
  empty.append(el('p','muted','暂无 SSH 服务器配置'));
  const add=el('button','pill primary-pill','添加服务器');add.type='button';add.style.marginTop='8px';
  add.onclick=()=>openSshEdit('new');
  empty.append(add);card.append(empty);return;
 }
 const listBox=el('div','pop-list-box');
 const fillServers=()=>{
  listBox.replaceChildren();
  const q=(popFilter.ssh||'').trim().toLocaleLowerCase();
  const filtered=q?servers.filter(s=>(s.name+' '+(s.target||'')+' '+(s.state||'')+' '+(s.occupancy?.label||'')+' '+(s.occupancy?.short||'')).toLocaleLowerCase().includes(q)):servers;
  const shown=(q||popShowAll.ssh)?filtered:filtered.slice(0,3);
  if(!shown.length){
   listBox.append(el('div','pop-empty','没有匹配的服务器'));
  }else{
   for(const s of shown){
    const ok=isServerOk(s),warn=isServerWarn(s),occ=s.occupancy||{};
    const acked=isServerAckedOffline(s),unackedOff=isServerOfflineUnacked(s);
    const tone=acked?'':ok?(occ.status==='other'?'warn':'ok'):warn?'warn':'danger';
    const brief=acked?'离线 · 已省略':!ok?sshShortState(s):(ok&&occ.short?[occ.short,s.cpu,s.latency]:[s.latency,s.cpu]).filter(Boolean).join(' · ')||s.state;
    listBox.append(makePopRow({
     key:'ssh:'+s.id,tone:'ssh',badge:'↗',title:s.name,
     alertBadge:(!ok&&!acked)?{text:'!',tone:warn?'warn':'danger',title:s.state}:null,
     metaText:brief,metaTone:tone,sigLevel:acked?0:ok?3:warn?2:1,sigTone:acked?'':ok?'ok':tone,
     detailBuilder:detail=>{
      const kv1=el('div','pop-kv');kv1.append(el('span','',acked?`${s.state}（已确认省略）`:s.state),el('strong','',s.latency||'—'));
      const kv2=el('div','pop-kv');kv2.append(el('span','',[s.cpu,s.memory,s.available].filter(Boolean).join(' · ')||'—'),el('strong',''));
      detail.append(kv1,kv2);
      if(Array.isArray(s.disks)&&s.disks.length){
       const kvDisk=el('div','pop-kv');
       const dVal=el('strong','pop-kv-pct '+(s.disk_level||'ok'),s.disk_summary);
       dVal.title=s.disks.map(d=>`${d.drive} 剩 ${d.free_text} / ${d.total_text}（已用 ${d.used_percent}%）`).join('\n');
       kvDisk.append(el('span','','磁盘剩余'),dVal);
       detail.append(kvDisk);
      }
      if(occ.label){
       const kvOcc=el('div','pop-kv');kvOcc.append(el('span','','占用状态'),el('strong','',occ.label));
       detail.append(kvOcc);
       if(occ.summary)detail.append(el('div','pop-kv-note',occ.summary));
      }
      if(s.target)detail.append(el('div','pop-kv-note',s.target));
      const acts=el('div','inline-actions');
      if(unackedOff){
       const ackBtn=el('button','mini-btn primary','已知晓 · 省略');ackBtn.type='button';
       ackBtn.onclick=()=>ackOfflineServers([s.id]);
       acts.append(ackBtn);
      }else if(acked){
       const unackBtn=el('button','mini-btn','恢复提醒');unackBtn.type='button';
       unackBtn.onclick=()=>unackOfflineServer(s.id);
       acts.append(unackBtn);
      }
      if(s.connect_cmd){
       const copyBtn=el('button','mini-btn','复制 SSH');copyBtn.type='button';
       copyBtn.title=s.connect_cmd;
       copyBtn.onclick=()=>copyText(s.connect_cmd,'已复制：'+s.connect_cmd);
       acts.append(copyBtn);
      }
      const diskBtn=el('button','mini-btn',diskCheckingIds.has(s.id)?'检查中…':'查磁盘');diskBtn.type='button';
      diskBtn.disabled=diskCheckingIds.has(s.id);
      diskBtn.onclick=()=>checkServerDisk(s);
      const checkBtn=el('button','mini-btn','重测');checkBtn.type='button';
      checkBtn.onclick=async()=>{const res=await call('ssh_check',{id:s.id});if(res){toast(`正在检测 ${s.name}…`,'info');poll();}};
      const editBtn=el('button','mini-btn','编辑');editBtn.type='button';
      editBtn.onclick=()=>openSshEdit(s.id);
      acts.append(diskBtn,checkBtn,editBtn);
      detail.append(acts);
     }
    }));
   }
  }
  if(!q&&servers.length>3)appendMoreToggle(listBox,'ssh',servers.length-3);
 };
 if(servers.length>3||(popFilter.ssh||'').trim())card.append(buildPopFilter('ssh','筛选服务器…',fillServers));
 fillServers();
 card.append(listBox);
}

function renderPopView(data){
 const host=$('#pop-view');if(!host||!data)return;
 const card=el('div','pop-card');
 if(popoverTab==='agent')renderAgentTab(data,card);
 else if(popoverTab==='quotas')renderQuotasTab(data,card);
 else if(popoverTab==='usage')renderUsageTab(data,card);
 else renderSshTab(data,card);
 host.replaceChildren(card);
}

function buildTokenBreakdown(items,centerTotal,emptyText){
 const wrap=el('div','token-breakdown'),donut=el('div','token-donut'),rows=el('div','token-rows');
 const activeItems=items.filter(x=>x.tokens>0);
 const activeSum=activeItems.reduce((s,x)=>s+x.tokens,0);
 const displayTotal=Number.isFinite(centerTotal)?centerTotal:activeSum;
 activeItems.forEach((item,idx)=>{item.sliceIdx=idx;item.colorIdx=item.isOverflow?6:(idx%6);});

 const svgEl=document.createElementNS('http://www.w3.org/2000/svg','svg');
 svgEl.setAttribute('viewBox','0 0 160 160');
 svgEl.setAttribute('role','img');
 svgEl.setAttribute('aria-label',`今日已记录 ${format(displayTotal)} tokens`);
 const track=document.createElementNS('http://www.w3.org/2000/svg','circle');
 track.setAttribute('cx','80');track.setAttribute('cy','80');track.setAttribute('r','60');
 track.setAttribute('class','donut-track');
 svgEl.append(track);

 const sliceEls=new Map(),rowEls=new Map();
 const setActive=idx=>{
  const has=idx!==null&&idx!==undefined;
  donut.classList.toggle('has-active',has);
  for(const [k,node]of sliceEls.entries()){if(k===idx)node.setAttribute('data-active','true');else node.removeAttribute('data-active');}
  for(const [k,node]of rowEls.entries()){if(k===idx)node.setAttribute('data-active','true');else node.removeAttribute('data-active');}
 };

 if(activeItems.length&&activeSum>0){
  const ns='http://www.w3.org/2000/svg';
  const g=document.createElementNS(ns,'g');
  const minSlice=activeItems.length>1?Math.min(1.8,40/activeItems.length):100;
  const visPcts=activeItems.map(x=>(x.tokens/activeSum)*100);
  if(activeItems.length>1){
   let deficit=0;
   for(let i=0;i<visPcts.length;i++){
    if(visPcts[i]<minSlice){deficit+=minSlice-visPcts[i];visPcts[i]=minSlice;}
   }
   const excess=visPcts.reduce((s,v)=>s+Math.max(0,v-minSlice),0);
   if(deficit>0&&excess>0){
    const scale=(excess-deficit)/excess;
    for(let i=0;i<visPcts.length;i++)if(visPcts[i]>minSlice)visPcts[i]=minSlice+(visPcts[i]-minSlice)*scale;
   }
  }
  let offset=0;
  const boundaries=[];
  activeItems.forEach((item,i)=>{
   const vis=visPcts[i];
   let slice;
   if(activeItems.length===1){
    slice=document.createElementNS(ns,'circle');
    slice.setAttribute('cx','80');slice.setAttribute('cy','80');slice.setAttribute('r','60');
   }else{
    const span=Math.min(99.99,vis);
    const a0=(offset/100)*Math.PI*2-Math.PI/2;
    const a1=((offset+span)/100)*Math.PI*2-Math.PI/2;
    const x0=(80+60*Math.cos(a0)).toFixed(3),y0=(80+60*Math.sin(a0)).toFixed(3);
    const x1=(80+60*Math.cos(a1)).toFixed(3),y1=(80+60*Math.sin(a1)).toFixed(3);
    const largeArc=span>50?1:0;
    slice=document.createElementNS(ns,'path');
    slice.setAttribute('d',`M ${x0} ${y0} A 60 60 0 ${largeArc} 1 ${x1} ${y1}`);
   }
   slice.setAttribute('class','donut-slice');
   slice.setAttribute('stroke',`var(--donut-${item.colorIdx})`);
   slice.dataset.sliceIdx=String(item.sliceIdx);
   const tip=document.createElementNS(ns,'title');
   tip.textContent=`${item.name} · ${formatPct(item.tokens,activeSum)} · ${format(item.tokens)} tokens`;
   slice.append(tip);
   slice.addEventListener('mouseenter',()=>setActive(item.sliceIdx));
   slice.addEventListener('mouseleave',()=>setActive(null));
   g.append(slice);
   sliceEls.set(item.sliceIdx,slice);
   boundaries.push(offset);
   offset+=vis;
  });
  if(activeItems.length>1){
   const maskId='donut-mask-'+(++donutMaskSeq);
   const defs=document.createElementNS(ns,'defs'),mask=document.createElementNS(ns,'mask');
   mask.setAttribute('id',maskId);
   mask.setAttribute('maskUnits','userSpaceOnUse');
   mask.setAttribute('x','0');mask.setAttribute('y','0');mask.setAttribute('width','160');mask.setAttribute('height','160');
   const base=document.createElementNS(ns,'rect');
   base.setAttribute('x','0');base.setAttribute('y','0');base.setAttribute('width','160');base.setAttribute('height','160');base.setAttribute('fill','white');
   mask.append(base);
   for(const pos of boundaries){
    const rad=(pos/100)*Math.PI*2-Math.PI/2;
    const gap=document.createElementNS(ns,'line');
    gap.setAttribute('stroke','black');gap.setAttribute('stroke-width','2.2');
    gap.setAttribute('x1',(80+46*Math.cos(rad)).toFixed(2));
    gap.setAttribute('y1',(80+46*Math.sin(rad)).toFixed(2));
    gap.setAttribute('x2',(80+74*Math.cos(rad)).toFixed(2));
    gap.setAttribute('y2',(80+74*Math.sin(rad)).toFixed(2));
    mask.append(gap);
   }
   defs.append(mask);svgEl.append(defs);
   const masked=document.createElementNS(ns,'g');
   masked.setAttribute('mask',`url(#${maskId})`);
   masked.append(g);
   svgEl.append(masked);
  }else{
   svgEl.append(g);
  }
 }

 const center=el('div','donut-center');
 center.append(el('strong','',formatCnTokens(displayTotal)),el('span','','tokens'));
 donut.title=`共 ${format(displayTotal)} tokens`;
 donut.append(svgEl,center);

 if(!items.length){
  rows.append(el('span','muted',emptyText));
 }else{
  for(const item of items){
   const row=el('div','token-source'),dot=el('span','token-dot'),main=el('div','token-main'),top=el('div','token-top');
   const name=el('span','model-name',item.name);
   name.title=item.title||item.name;
   const pct=el('span','token-pct',formatPct(item.tokens,activeSum||displayTotal));
   const sub=el('div','token-sub',`${formatCnTokens(item.tokens)} tokens`);
   sub.title=`${format(item.tokens)} tokens`;
   if(item.tokens>0){
    dot.style.background=`var(--donut-${item.colorIdx})`;
    row.dataset.sliceIdx=String(item.sliceIdx);
    row.addEventListener('mouseenter',()=>setActive(item.sliceIdx));
    row.addEventListener('mouseleave',()=>setActive(null));
    rowEls.set(item.sliceIdx,row);
   }else{
    row.dataset.zero='true';
   }
   top.append(name);
   if(isAgentLive(item.liveTs)){
    top.append(makeLivePulse(item.liveTs,`${item.name} 活跃中 · 最近写入 ${formatRelAge(item.liveTs)}`));
   }
   top.append(pct);
   main.append(top,sub);
   row.append(dot,main);
   rows.append(row);
  }
 }
 wrap.append(donut,rows);
 return wrap;
}

function renderTokens(data){
 const body=sections.tokens.body;body.replaceChildren();
 const view=prefs.tokenView==='agent'?'agent':'model';
 const toolbar=el('div','toolbar'),segment=el('div','segment token-view');segment.setAttribute('role','group');segment.setAttribute('aria-label','Tokens 统计方式');
 for(const [value,label]of [['agent','按 Agent'],['model','按模型']]){
  const button=el('button',view===value?'selected':'',label);button.type='button';button.dataset.tokenView=value;button.setAttribute('aria-pressed',String(view===value));
  button.onclick=()=>{prefs.tokenView=value;renderTokens(state.tokens);sections.tokens.body.querySelector(`[data-token-view="${value}"]`)?.focus();savePrefs({tokenView:value});};
  segment.append(button);
 }
 attachSegmentGlide(segment);
 toolbar.append(segment,el('span','spacer'));const history=el('button','text-button','近 7 天明细 →');history.onclick=showHistory;toolbar.append(history);
 const periodRow=el('div','token-period-row'),periodNote=el('p','note token-period','今日 · 本机已记录');
 periodRow.append(periodNote);
 if(data.note){
  const tip=el('span','info-badge','i');
  tip.title=data.note;tip.setAttribute('aria-label',data.note);
  periodRow.append(tip);
 }
 if(Number.isFinite(data.updated_ts)){
  const fresh=el('span','fresh-tag',formatRelAge(data.updated_ts));
  fresh.dataset.freshTs=String(data.updated_ts);
  fresh.dataset.freshPrefix='更新 ';
  fresh.dataset.staleKey='tokens';
  fresh.classList.toggle('is-stale',isStaleTs(data.updated_ts,'tokens'));
  fresh.title='本机采集于 '+new Date(data.updated_ts*1000).toLocaleTimeString('zh-CN',{hour12:false});
  periodRow.append(el('span','spacer'),fresh);
 }
 body.append(toolbar,periodRow);
 const activeTs=data.active_ts||{};
 const liveAgents=getLiveAgents(data);
 sections.tokens.section.dataset.live=String(liveAgents.length>0);
 if(liveAgents.length){
  const bar=el('div','active-agents-bar');
  bar.append(el('span','active-agents-label','本机活跃'));
  for(const item of liveAgents){
   const chip=el('span','live-agent-chip');
   chip.dataset.liveTs=String(item.ts);
   const exactTime=new Date(item.ts*1000).toLocaleTimeString('zh-CN',{hour12:false});
   chip.title=`${item.name} 最近日志写入于 ${exactTime}（2 分钟内有写入判定为活跃）`;
   const ageEl=el('span','live-agent-age',formatRelAge(item.ts));
   ageEl.dataset.freshTs=String(item.ts);
   chip.append(makeLivePulse(item.ts,chip.title),el('strong','',item.name),ageEl);
   bar.append(chip);
  }
  body.append(bar);
 }
 let items=[],zeros=[],emptyText='';
 if(view==='agent'){
  const all=Object.entries(data.sources||{}).map(([name,count])=>({
   name,
   tokens:Number.isFinite(count)?count:0,
   liveTs:Number(activeTs[name])||0,
   title:activeTs[name]?`${name}\n最近写入 ${formatRelAge(Number(activeTs[name]))}`:name
  })).sort((a,b)=>b.tokens-a.tokens);
  const nonZero=all.filter(x=>x.tokens>0);
  if(nonZero.length){
   items=nonZero;
   zeros=all.filter(x=>x.tokens===0);
  }else{
   items=all;
  }
  emptyText='暂无 Agent 用量记录';
 }else{
  const grouped=new Map();
  for(const item of data.models||[]){
   if(!item.name||!Number.isFinite(item.tokens))continue;
   const key=item.key||item.name.toLocaleLowerCase(),entry=grouped.get(key)||{name:item.name,tokens:0,sources:new Set()};
   entry.tokens+=item.tokens;
   entry.sources.add(item.source+(item.original_name&&item.original_name!==item.name?' · '+item.original_name:''));
   grouped.set(key,entry);
  }
  const ordered=[...grouped.values()].filter(x=>x.tokens>0).sort((a,b)=>b.tokens-a.tokens);
  const modelSum=ordered.reduce((s,x)=>s+x.tokens,0);
  const shown=ordered.length>6?ordered.slice(0,5):ordered,rest=ordered.slice(shown.length);
  items=shown.map(entry=>({name:entry.name,tokens:entry.tokens,title:[...entry.sources].join('\n')}));
  if(rest.length){
   items.push({
    name:`其他（${rest.length} 个模型）`,
    tokens:rest.reduce((s,x)=>s+x.tokens,0),
    title:rest.map(x=>`${x.name} · ${format(x.tokens)}`).join('\n'),
    isOverflow:true
   });
  }
  if(Number.isFinite(data.total)&&data.total>modelSum){
   items.push({name:'未归属模型',tokens:data.total-modelSum,title:'未能拆分的本机记录',isOverflow:true});
  }
  emptyText='暂无可归属模型的本机记录';
 }
 const breakdown=buildTokenBreakdown(items,data.total,emptyText);
 body.append(breakdown);
 if(zeros.length)body.append(el('p','token-zeros','今日无用量：'+zeros.map(z=>z.name).join(' · ')));
 const issues=Array.isArray(data.source_issues)?data.source_issues.filter(Boolean):[];
 if(issues.length){
  const box=el('div','token-issues');
  for(const msg of issues)box.append(el('p','error',msg));
  const retryBar=el('div','inline-actions');
  const retryBtn=el('button','mini-btn','重试本机读取');retryBtn.type='button';
  retryBtn.onclick=()=>refreshSource('tokens','本机 Tokens');
  retryBar.append(retryBtn);
  box.append(retryBar);
  body.append(box);
 }else if(data.model_note){
  body.append(el('p','error',data.model_note));
 }
 renderTrendCard(data);
}

function renderTrendCard(data){
 const body=trendCard.body;
 const focusedDay=body.contains(document.activeElement)?document.activeElement.dataset.day:null;
 body.replaceChildren();
 const days=Array.isArray(data?.days)?data.days.slice(0,7):[];
 const weekTotal=days.reduce((s,d)=>s+(Number.isFinite(d.total)&&d.total>0?d.total:0),0);
 const prior=days.slice(1),validPrior=prior.length===6&&prior.every(d=>Number.isFinite(d.total)&&d.total>=0);
 const avg6=validPrior?prior.reduce((s,d)=>s+d.total,0)/6:0;
 const peakDay=days.reduce((best,d)=>((d.total||0)>(best?.total||0)?d:best),days[0]||null);
 set(trendCard.badge,days.length?`7日 ${formatCnTokens(weekTotal)}`:'—');
 set(trendCard.summary,days.length
  ?`7 日累计 ${formatCnTokens(weekTotal)}`+(avg6>0?` · 前 6 日均 ${formatCnTokens(Math.round(avg6))}`:'')+(peakDay?` · 峰值 ${formatCnTokens(peakDay.total)}`:'')
  :'正在读取近 7 天记录…');
 trendCard.summary.title=trendCard.summary.textContent;
 if(!days.length){
  body.append(el('p','muted','等待近 7 天本机用量数据…'));
  return;
 }
 const view=prefs.tokenView==='agent'?'agent':'model';
 const kpis=el('div','trend-kpis');
 const kpi1=el('div','trend-kpi');kpi1.append(el('span','','7 日累计'),el('strong','',formatCnTokens(weekTotal)));
 const kpi2=el('div','trend-kpi');kpi2.append(el('span','','前 6 日日均'),el('strong','',avg6>0?formatCnTokens(Math.round(avg6)):'—'));
 const kpi3=el('div','trend-kpi');
 if(data.complete&&avg6>0&&Number.isFinite(days[0]?.total)){
  const ratio=Math.round(days[0].total/avg6*100);
  const st=el('strong','',ratio+'%');
  st.style.color=ratio>130?'var(--amber)':ratio>=70?'var(--green)':'var(--accent)';
  kpi3.append(el('span','','今日较日均'),st);
 }else{
  kpi3.append(el('span','',peakDay?`单日峰值 (${String(peakDay.day||'').slice(5)})`:'单日峰值'),el('strong','',peakDay?formatCnTokens(peakDay.total):'—'));
 }
 kpis.append(kpi1,kpi2,kpi3);
 body.append(kpis);

 const {series,maximum}=trendData(days,view);
 const box=el('div','token-trend bento-trend'),head=el('div','trend-head'),legend=el('div','trend-legend');
 series.forEach((entry,i)=>{
  if(entry.values.some(v=>v>0)||view==='agent'){
   const item=el('span','trend-key');item.append(el('i','chart-color-'+(i%7)),document.createTextNode(entry.name));
   legend.append(item);
  }
 });
 const detailBtn=el('button','text-button','明细表 →');detailBtn.type='button';detailBtn.onclick=showHistory;
 head.append(legend,detailBtn);
 box.append(head);

 const defaultInspectorText=paceSummary(days,data.complete)+' · 悬停或点击柱子查看单日明细';
 const inspector=el('div','trend-inspector',defaultInspectorText);
 const chart=el('div','trend-bars bento-bars');
 const dayDescMap=new Map();
 const colNodes=[];
 if(avg6>0&&maximum>0){
  const avgPct=avg6/maximum*100;
  const refLine=el('div','trend-avg-line');
  refLine.style.bottom=`calc(20px + (100% - 36px) * ${(avgPct/100).toFixed(4)})`;
  refLine.append(el('span','trend-avg-tag','均 '+formatCnTokens(Math.round(avg6))));
  chart.append(refLine);
 }
 const applyLockedInspector=()=>{
  if(lockedTrendDay&&dayDescMap.has(lockedTrendDay)){
   set(inspector,'已锁定 · '+dayDescMap.get(lockedTrendDay)+'（再点取消）');
   inspector.classList.add('is-locked');
  }else{
   lockedTrendDay=null;
   set(inspector,defaultInspectorText);
   inspector.classList.remove('is-locked');
  }
  for(const c of colNodes){
   const locked=lockedTrendDay===c.dataset.day;
   c.classList.toggle('is-locked',locked);c.setAttribute('aria-pressed',String(locked));
  }
 };
 for(let i=days.length-1;i>=0;i--){
  const day=days[i],isToday=i===0,dayKey=String(day.day||'');
  const col=el('div','trend-column'+(isToday?' is-today':'')),valLabel=el('span','trend-val',day.total>0?formatCnTokens(day.total):'0'),bar=el('div','trend-bar');
  col.dataset.day=dayKey;
  const topParts=series.map((e,idx)=>({name:e.name,val:e.values[i],idx})).filter(x=>x.val>0).sort((a,b)=>b.val-a.val);
  const desc=`${day.day}${isToday?' (今日)':''} · 共 ${formatCnTokens(day.total||0)}`+(topParts.length?' · '+topParts.slice(0,3).map(p=>`${p.name} ${formatCnTokens(p.val)}`).join(' · '):'');
  dayDescMap.set(dayKey,desc);
  bar.setAttribute('role','img');bar.setAttribute('aria-label',desc);bar.title=desc+'（点击锁定）';
  paintTrendBar(col,bar,series,i,day.total,maximum);
  col.tabIndex=0;col.setAttribute('role','button');col.setAttribute('aria-label',desc);
  col.addEventListener('keydown',event=>{
   if(event.key==='Enter'||event.key===' '){event.preventDefault();col.click();}
  });
  col.addEventListener('mouseenter',()=>{if(!lockedTrendDay)set(inspector,desc);});
  col.addEventListener('mouseleave',()=>{if(!lockedTrendDay)set(inspector,defaultInspectorText);});
  col.addEventListener('click',()=>{
   lockedTrendDay=lockedTrendDay===dayKey?null:dayKey;
   applyLockedInspector();
  });
  col.append(valLabel,bar,el('span','trend-date',isToday?'今日':dayKey.slice(5)));
  colNodes.push(col);
  chart.append(col);
 }
 applyLockedInspector();
 box.append(chart,inspector);
 body.append(box);
 if(focusedDay)colNodes.find(c=>c.dataset.day===focusedDay)?.focus({preventScroll:true});
}

const hmTip=(()=>{
 const tip=el('div','hm-tooltip'),d=el('span','hm-tip-date',''),v=el('span','hm-tip-val','');
 tip.setAttribute('role','tooltip');tip.hidden=true;
 tip.append(d,v);document.body.append(tip);
 let warmUntil=0,hideTimer=null;
 const hide=()=>{
  warmUntil=performance.now()+260;
  tip.classList.remove('show');
  clearTimeout(hideTimer);
  hideTimer=setTimeout(()=>{if(!tip.classList.contains('show')){tip.hidden=true;delete tip.dataset.instant;}},160);
 };
 $('#main')?.addEventListener('scroll',()=>{warmUntil=0;hide();},{passive:true});
 const show=(cell,dateText,valText)=>{
  clearTimeout(hideTimer);
  const alreadyWarm=tip.classList.contains('show')||performance.now()<warmUntil;
  if(alreadyWarm)tip.dataset.instant='1';
  else delete tip.dataset.instant;
  set(d,dateText);set(v,valText);
  tip.hidden=false;
  const rect=cell.getBoundingClientRect();
  const half=Math.max(46,(tip.offsetWidth||110)/2);
  const left=Math.max(half+10,Math.min(innerWidth-half-10,rect.left+rect.width/2));
  const flip=rect.top<74;
  tip.classList.toggle('flip',flip);
  tip.style.left=left.toFixed(1)+'px';
  tip.style.top=(flip?rect.bottom:rect.top).toFixed(1)+'px';
  if(alreadyWarm)tip.classList.add('show');
  else requestAnimationFrame(()=>tip.classList.add('show'));
 };
 return {show,hide};
})();

function makeHeatmapSkeleton(){
 const wrap=el('div','hm-skel');
 wrap.setAttribute('aria-label','正在加载用量热力图');
 const bar=el('div','skel-line');bar.style.width='42%';
 const grid=el('div','hm-skel-grid');
 for(let i=0;i<52;i++){const c=el('span','skel-cell');c.style.animationDelay=((i%13)*55)+'ms';grid.append(c);}
 wrap.append(bar,grid);
 return wrap;
}
function makeQuotaSkeleton(count=2){
 const grid=el('div','quota-rings');
 grid.dataset.count=String(count);
 for(let i=0;i<count;i++){
  const m=el('div','quota-meter skel-meter');
  const ring=el('div','skel-ring');ring.style.animationDelay=(i*90)+'ms';
  const lbl=el('div','skel-pill');lbl.style.animationDelay=(i*90+40)+'ms';
  m.append(ring,lbl);grid.append(m);
 }
 return grid;
}

function renderHeatmap(hm){
 hmTip.hide();
 const body=heatmapCard.body,restoreFocus=body.contains(document.activeElement);
 body.replaceChildren();
 const days=Array.isArray(hm?.days)?hm.days:[];
 const activeDays=Number(hm?.active_days||0),streak=Number(hm?.streak||0),totalSum=Number(hm?.total||0);
 set(heatmapCard.badge,hm?.ready?`${activeDays} 天`:'—');
 set(heatmapCard.summary,hm?.ready
  ?`近 6 个月累计 ${formatCnTokens(totalSum)} · ${activeDays} 活跃日`+(streak?` · 连续 ${streak} 天`:'')
  :'正在整理近 6 个月记录…');
 heatmapCard.summary.title=heatmapCard.summary.textContent;
 if(!hm?.ready||!days.length){
  body.append(makeHeatmapSkeleton());
  return;
 }
 if(hm.pending?.length){
  const names={codex:'Codex',workbuddy:'WorkBuddy',harness:'Harness',antigravity:'反重力',zcode:'ZCode',opencode:'OpenCode'};
  const suffix=hm.built_until?' · 上次完整至 '+hm.built_until:'';
  body.append(el('p','error','待补读 '+hm.pending.map(k=>names[k]||k).join('、')+suffix));
 }
 const top=el('div','hm-top');
 const metaText=`近 6 个月累计 ${formatCnTokens(totalSum)}`+(streak?` · 连续 ${streak} 天`:'');
 const legend=el('div','hm-legend');
 legend.append(el('span','','少'));
 for(let lv=0;lv<5;lv++){const dot=el('i','hm-cell lv-'+lv);dot.setAttribute('aria-hidden','true');legend.append(dot);}
 legend.append(el('span','','多'));
 top.append(el('span','hm-meta',metaText),legend);

 const nonZero=days.map(d=>Number(d.total||0)).filter(v=>v>0).sort((a,b)=>a-b);
 const qAt=p=>nonZero.length?nonZero[Math.min(nonZero.length-1,Math.floor((nonZero.length-1)*p))]:0;
 const t1=qAt(0.20),t2=qAt(0.45),t3=qAt(0.75);
 const levelFor=val=>{
  if(!val||val<=0)return 0;
  if(nonZero.length<4)return val===nonZero[nonZero.length-1]?4:2;
  if(val<=t1)return 1;
  if(val<=t2)return 2;
  if(val<=t3)return 3;
  return 4;
 };

 const weeks=Number(hm.weeks||26);
 const dayMap=new Map(days.map(d=>[d.day,d]));
 const [sy,sm,sd]=String(hm.start||days[0].day).split('-').map(Number);
 const startUtc=Date.UTC(sy,sm-1,sd);
 const endDay=String(hm.end||days[days.length-1].day);

 const monthsRow=el('div','hm-months');
 const monthCols=Array.from({length:weeks},()=>null);
 let lastLabelCol=-4;
 for(let w=0;w<weeks;w++){
  let labelMonth=null;
  let colMonthCounts=new Map();
  for(let r=0;r<7;r++){
   const dt=new Date(startUtc+(w*7+r)*86400000);
   const iso=dt.toISOString().slice(0,10);
   if(iso>endDay)continue;
   const mo=dt.getUTCMonth()+1,dy=dt.getUTCDate();
   colMonthCounts.set(mo,(colMonthCounts.get(mo)||0)+1);
   if(dy===1)labelMonth=mo;
  }
  if(w===0&&labelMonth===null&&colMonthCounts.size){
   const firstMo=[...colMonthCounts.entries()].sort((a,b)=>b[1]-a[1])[0][0];
   if((colMonthCounts.get(firstMo)||0)>=4)labelMonth=firstMo;
  }
  if(labelMonth!==null&&w-lastLabelCol>=3){
   monthCols[w]=labelMonth+'月';
   lastLabelCol=w;
  }
 }
 for(const lbl of monthCols){
  monthsRow.append(el('span','hm-month-tag',lbl||''));
 }

 const layout=el('div','hm-layout'),weekdays=el('div','hm-weekdays'),grid=el('div','hm-grid');
 grid.setAttribute('role','grid');grid.setAttribute('aria-label','近 6 个月每日 Token 用量热力图');
 const wdNames=['周一','','周三','','周五','','周日'];
 for(const name of wdNames)weekdays.append(el('span','',name));
 grid.addEventListener('mouseleave',hmTip.hide);

 const readout=el('div','hm-readout');
 readout.setAttribute('aria-live','polite');
 const cellList=[];
 const cellByPos=new Map();

 const selectCell=(item,{moveFocus=false,showTip=false}={})=>{
  if(!item)return;
  selectedHmDay=item.iso;
  for(const c of cellList){
   const active=c.iso===item.iso;
   c.btn.tabIndex=active?0:-1;
   c.btn.classList.toggle('is-selected',active);
   c.btn.setAttribute('aria-selected',String(active));
  }
  set(readout,`${item.dateText} · ${item.exactText}`);
  if(moveFocus)item.btn.focus();
  if(showTip)hmTip.show(item.btn,item.dateText,item.valText);
 };

 for(let w=0;w<weeks;w++){
  for(let r=0;r<7;r++){
   const dt=new Date(startUtc+(w*7+r)*86400000);
   const iso=dt.toISOString().slice(0,10);
   if(iso>endDay){
    const blank=el('span','hm-cell is-future');blank.setAttribute('aria-hidden','true');
    grid.append(blank);
    continue;
   }
   const entry=dayMap.get(iso)||{day:iso,total:0};
   const tot=Number(entry.total||0),lv=levelFor(tot);
   const btn=el('button',`hm-cell lv-${lv}`+(iso===endDay?' is-today':''));btn.type='button';
   const [,moStr,dyStr]=iso.split('-');
   const dateText=`${Number(moStr)} 月 ${Number(dyStr)} 日`;
   const valText=`${tot>0?formatCnTokens(tot):'0'} 个 Token`;
   const exactText=`${format(tot)} tokens`;
   btn.setAttribute('aria-label',`${dateText} · ${exactText}`);
   btn.tabIndex=-1;
   const item={iso,w,r,btn,dateText,valText,exactText};
   cellList.push(item);
   cellByPos.set(`${w},${r}`,item);
   btn.addEventListener('mouseenter',()=>{set(readout,`${dateText} · ${exactText}`);hmTip.show(btn,dateText,valText);});
   btn.addEventListener('click',()=>selectCell(item,{moveFocus:true,showTip:true}));
   btn.addEventListener('focus',()=>{selectCell(item,{moveFocus:false,showTip:true});});
   btn.addEventListener('mouseleave',()=>{
    hmTip.hide();
    const cur=cellList.find(c=>c.iso===selectedHmDay);
    if(cur)set(readout,`${cur.dateText} · ${cur.exactText}`);
   });
   btn.addEventListener('blur',hmTip.hide);
   btn.addEventListener('keydown',e=>{
    let target=null;
    if(e.key==='ArrowLeft')target=cellByPos.get(`${w-1},${r}`);
    else if(e.key==='ArrowRight')target=cellByPos.get(`${w+1},${r}`);
    else if(e.key==='ArrowUp')target=cellByPos.get(`${w},${r-1}`)||cellByPos.get(`${w-1},6`);
    else if(e.key==='ArrowDown')target=cellByPos.get(`${w},${r+1}`)||cellByPos.get(`${w+1},0`);
    else if(e.key==='Home')target=cellList[0];
    else if(e.key==='End')target=cellList[cellList.length-1];
    if(target){e.preventDefault();selectCell(target,{moveFocus:true,showTip:true});}
   });
   grid.append(btn);
  }
 }
 const initial=cellList.find(c=>c.iso===selectedHmDay)||cellList[cellList.length-1];
 selectCell(initial,{moveFocus:false,showTip:false});
 layout.append(weekdays,grid);
 body.append(top,readout,monthsRow,layout);
 if(restoreFocus)initial?.btn.focus({preventScroll:true});
}

function getShadePins(){
 const valid=['tokens','lowest','deepseek','ssh'];
 const raw=Array.isArray(prefs.shadePins)?prefs.shadePins:[];
 const clean=[...new Set(raw.filter(k=>valid.includes(k)))];
 if(clean.length===2)return clean;
 return ['lowest','ssh'];
}
function jumpToKpi(kind){
 if(windowMode==='float'&&floatShaded){
  applyShadeUI(false);
  call('set_shade',{shaded:false});
 }
 if(kind==='tokens'){showHistory();return;}
 if(kind==='deepseek'&&state?.errors?.deepseek&&/(密钥|key|无效|无权|设置)/i.test(state.errors.deepseek)){
  showCredentialsModal();return;
 }
 const secKey=kind==='ssh'?'ssh':'quotas';
 if(!prefs.expanded?.[secKey]){
  prefs.compact=false;prefs.expanded={...prefs.expanded,[secKey]:true};
  applyPrefs();savePrefs({compact:false,expanded:prefs.expanded});
 }
 let target=sections[secKey]?.section;
 if(kind==='deepseek'){
  target=sections.quotas?.body?.querySelector('[data-provider="deepseek"]')||target;
 }else if(kind==='quotas'||kind==='lowest'){
  if(lowestQuotaProvider){
   target=sections.quotas?.body?.querySelector(`[data-provider="${CSS.escape(lowestQuotaProvider)}"]`)||target;
  }
 }else if(kind==='ssh'){
  const pick=sshFocus(state?.ssh||[]);
  if(pick){
   revealServer(pick.id);
   prefs.serverExpanded={...prefs.serverExpanded,[pick.id]:true};
   renderSSH(state.ssh);
   target=serverContainer?.querySelector(`.server[data-id="${CSS.escape(pick.id)}"]`)||target;
  }
 }
 target?.scrollIntoView({behavior:'smooth',block:'nearest'});
 flashTarget(target);
}
function renderShadeStrip(data,{worst,failedProviders,dsBal,dsErr,dsStale}){
 const strip=$('#shade-strip');
 if(!strip)return;
 const specs={
  tokens:()=>({kind:'tokens',label:'今日',value:formatCnTokens(data.tokens?.total),
   tone:data.errors?.tokens||data.tokens?.source_issues?.length?'warn':'',title:'今日已记录 '+format(data.tokens?.total)+' tokens'}),
  lowest:()=>{
   if(!worst)return {kind:'quotas',label:'额度',value:failedProviders.length?'异常':'—',tone:failedProviders.length?'warn':'',title:'点击查看额度详情'};
   const pct=Math.round(worst.meter.remaining),old=worst.hasErr||worst.isStale;
   const tone=old?'warn':worst.meter.limited||pct<20?'danger':pct<50||failedProviders.length?'warn':'ok';
   return {kind:'quotas',label:worst.provLabel,value:`${old?'上次 ':worst.meter.limited?'限 ':''}${pct}%`,tone,
    title:$('#lowest').closest('button').title};
  },
  deepseek:()=>{
   const old=dsErr||dsStale;
   const sign=dsBal?.currency==='CNY'?'¥':'$';
   const value=dsBal?(old?'上次 ':'')+sign+fmtMoney(dsBal.total):dsErr?'异常':'—';
   return {kind:'deepseek',label:'DS',value,tone:old?'warn':data.balance?.available===false?'danger':'ok',title:'DeepSeek API 余额 · '+value};
  },
  ssh:()=>{
   const focus=sshFocus(data.ssh||[]);
   if(!focus)return {kind:'ssh',label:'SSH',value:'未配置',tone:'',title:'点击配置 SSH 服务器'};
   const occ=focus.occupancy||{},active=isServerOk(focus);
   const tone=!active?(isServerWarn(focus)||focus.health==='unknown'?'warn':'danger')
    :['other','mixed','busy','unknown'].includes(occ.status)?'warn':'ok';
   const short=sshShortState(focus);
   const value=short.length<=5?short:({mine:'我在用',mixed:'多人占用',other:'他人占用'}[occ.status]||'占用中');
   return {kind:'ssh',label:focus.name,value,tone,title:`${focus.name} · ${focus.state}${occ.label?' · '+occ.label:''}`};
  }
 };
 getShadePins().forEach((key,i)=>{
  const spec=specs[key]();
  let chip=strip.children[i];
  if(!chip){
   chip=el('button','shade-chip');chip.type='button';
   chip.append(el('span','shade-name'),el('span','shade-value'));
   chip.onclick=e=>{e.stopPropagation();jumpToKpi(chip.dataset.kind);};
   strip.append(chip);
  }
  chip.dataset.kind=spec.kind;chip.dataset.tone=spec.tone;
  set(chip.firstChild,spec.label);set(chip.lastChild,spec.value);
  chip.title=spec.title;chip.setAttribute('aria-label',spec.title);
 });
}

function summarizeQuotas(data,overview=quotaOverview(data)){
 const codex=data.quotas?.codex,opencode=data.quotas?.opencode,agQ=data.quotas?.antigravity,bal=data.balance,ag=data.antigravity;
 const meterPart=(label,q,err)=>{
  if(q?.login_required)return label+' 需登录';
  if(!q?.meters?.length)return `${label} ${err?'失败':'待更新'}`;
  const minVal=Math.min(...q.meters.map(m=>Number.isFinite(m.remaining)?m.remaining:100));
  const old=err||q.error||isStaleTs(q.updated_ts,q===agQ?'antigravity':q===opencode?'opencode':'codex');
  return `${label} ${old?'上次 ':''}${Math.round(minVal)}%`;
 };
 const parts=[meterPart('Codex',codex,data.errors?.codex),meterPart('Go',opencode,data.errors?.opencode)];
 if(agQ?.meters?.length||data.errors?.antigravity_quota)parts.push(meterPart('反重力',agQ,data.errors?.antigravity_quota));
 const firstBal=bal?.balances?.[0];
 if(firstBal){
  const sign=firstBal.currency==='CNY'?'¥':'$';
  parts.push(`DeepSeek ${sign}${fmtMoney(firstBal.total)}${data.errors?.deepseek?'*':''}`);
 }else{
  parts.push(`DeepSeek ${data.errors?.deepseek?'失败':'待更新'}`);
 }
 const agToday=ag?.today??data.tokens?.sources?.['反重力'];
 const line2=agQ?.meters?.length
  ?(agToday!=null?`反重力今日已用 ${formatCnTokens(agToday)}`:'反重力实时额度已同步')
  :(agToday!=null?`反重力 今日 ${formatCnTokens(agToday)} · /usage`:'反重力 · /usage');

 const limited=overview.current.some(e=>e.meter.limited);
 const lowest=overview.current.length?Math.min(...overview.current.map(e=>e.meter.remaining)):null;
 const anyErr=overview.failedProviders.some(p=>p.hasErr)||Boolean(bal?.error||data.errors?.deepseek);
 const anyStale=overview.failedProviders.some(p=>p.isStale)||isStaleTs(bal?.updated_ts,'deepseek');
 const balLow=bal?.available===false&&!balanceOutdated(data);
 let health='ok',badge='待更新';
 if(limited||(lowest!==null&&lowest<20)||balLow){
  health='danger';
  badge=limited?'已受限':(lowest!==null&&lowest<20)?`最低 ${Math.round(lowest)}% 偏低`:'余额不可用';
 }else if(anyErr||anyStale||(lowest!==null&&lowest<50)){
  health='warn';
  badge=lowest!==null?`${anyErr||anyStale?'已更新最低':'最低'} ${Math.round(lowest)}%`:(anyErr?'更新失败':'数据已过期');
  if(lowest===null&&overview.previous.length)badge=`上次 ${Math.round(overview.previous[0].meter.remaining)}% · ${anyErr?'失败':'过期'}`;
 }else if(lowest!==null){
  health='ok';
  badge=firstBal?`${Math.round(lowest)}% · ${(firstBal.currency==='CNY'?'¥':'$')}${fmtMoney(firstBal.total)}`:`${Math.round(lowest)}% 充足`;
 }else if(firstBal){
  health='ok';
  badge=(firstBal.currency==='CNY'?'¥':'$')+fmtMoney(firstBal.total);
 }else{
  health='unknown';
 }
 return {summary:parts.join(' · ')+'\n'+line2,badge,health,stale:anyErr||anyStale};
}

const providerLabels={codex:'GPT / Codex',opencode:'OpenCode Go',antigravity:'反重力额度',deepseek:'DeepSeek API',tokens:'本机 Tokens'};
function buildErrorActions(key,errorText){
 if(!errorText)return null;
 const bar=el('div','inline-actions');
 const retry=el('button','mini-btn','重试');retry.type='button';
 retry.onclick=()=>refreshSource(key,providerLabels[key]||'');
 bar.append(retry);
 if((key==='opencode'||key==='deepseek')&&/(密钥|key|无效|过期|无权|设置)/i.test(errorText)){
  const cfgBtn=el('button','mini-btn primary','配置密钥');cfgBtn.type='button';
  cfgBtn.onclick=showCredentialsModal;
  bar.append(cfgBtn);
 }
 if(key==='antigravity'&&/(登录|agy|未授权|token|auth)/i.test(errorText)){
  const agyBtn=el('button','mini-btn primary','复制 agy 命令');agyBtn.type='button';
  agyBtn.onclick=()=>copyText('agy','已复制 agy，请在终端运行完成登录');
  bar.append(agyBtn);
 }
 return bar;
}

function ensureQuotaGradients(){
 let defs=document.querySelector('#lg-defs defs');
 if(!defs){
  initLiquidGlass();
  defs=document.querySelector('#lg-defs defs');
 }
 if(!defs||document.getElementById('qg-ok'))return;
 const ns='http://www.w3.org/2000/svg';
 for(const lvl of ['ok','warning','danger','stale']){
  const g=document.createElementNS(ns,'linearGradient');
  g.id='qg-'+lvl;g.setAttribute('x1','0%');g.setAttribute('y1','100%');g.setAttribute('x2','100%');g.setAttribute('y2','0%');
  const s0=document.createElementNS(ns,'stop');s0.setAttribute('offset','0%');s0.style.stopColor=`var(--qg-${lvl}-0)`;
  const s1=document.createElementNS(ns,'stop');s1.setAttribute('offset','100%');s1.style.stopColor=`var(--qg-${lvl}-1)`;
  g.append(s0,s1);defs.append(g);
 }
}
function arcPath(cx,cy,r,startDeg,endDeg){
 const rad=d=>d*Math.PI/180;
 const x0=cx+r*Math.cos(rad(startDeg)),y0=cy+r*Math.sin(rad(startDeg));
 const x1=cx+r*Math.cos(rad(endDeg)),y1=cy+r*Math.sin(rad(endDeg));
 const large=Math.abs(endDeg-startDeg)>180?1:0;
 return `M ${x0.toFixed(2)} ${y0.toFixed(2)} A ${r} ${r} 0 ${large} 1 ${x1.toFixed(2)} ${y1.toFixed(2)}`;
}
function shortQuotaLabel(label){
 const map={'5 小时':'5h','1 周':'7d','每周':'7d','每月':'本月'};
 if(map[label])return map[label];
 return String(label||'').replace(/^Gemini\s+/i,'G ').replace(/^Claude\s*\/\s*GPT/i,'C/GPT').replace(/^Claude\s+/i,'C ');
}
function buildMetersContent(data,providerKey=''){
 ensureQuotaGradients();
 const frag=document.createDocumentFragment();
 const grid=el('div','quota-rings');
 grid.dataset.count=String((data.meters||[]).length);
 const ns='http://www.w3.org/2000/svg';
 const cx=40,cy=40,r=31,startDeg=135,sweepDeg=270;
 const silentStale=!data.error&&isStaleTs(data.updated_ts,providerKey);
 const isStale=Boolean(data.error)||silentStale;
 for(const meter of data.meters||[]){
  const remaining=Number.isFinite(meter.remaining)?Math.max(0,Math.min(100,meter.remaining)):null;
  const level=isStale?'stale':meter.limited||(remaining!==null&&remaining<20)?'danger':remaining!==null&&remaining<50?'warning':'ok';
  const row=el('div','quota-meter');row.dataset.level=level;
  const ring=el('div','quota-ring');
  const graphic=document.createElementNS(ns,'svg');
  graphic.setAttribute('viewBox','0 0 80 80');graphic.setAttribute('aria-hidden','true');

  // Precision dial micro-ticks (9 ticks across 270 deg)
  for(let i=0;i<=8;i++){
   const pctTick=i*12.5;
   const ang=(startDeg+sweepDeg*(pctTick/100))*Math.PI/180;
   const major=i%2===0;
   const rOuter=24.8,rInner=major?21.6:22.9;
   const tick=document.createElementNS(ns,'line');
   tick.setAttribute('x1',(cx+rInner*Math.cos(ang)).toFixed(2));
   tick.setAttribute('y1',(cy+rInner*Math.sin(ang)).toFixed(2));
   tick.setAttribute('x2',(cx+rOuter*Math.cos(ang)).toFixed(2));
   tick.setAttribute('y2',(cy+rOuter*Math.sin(ang)).toFixed(2));
   const lit=remaining!==null&&pctTick<=remaining+0.5&&remaining>0;
   tick.setAttribute('class','quota-tick'+(major?' major':'')+(lit?' lit':''));
   graphic.append(tick);
  }

  // 270-degree background arc track
  const track=document.createElementNS(ns,'path');
  track.setAttribute('d',arcPath(cx,cy,r,startDeg,startDeg+sweepDeg));
  track.setAttribute('class','quota-track');
  graphic.append(track);

  // Active gradient arc + luminous endpoint bead
  if(remaining!==null&&remaining>0){
   const endDeg=startDeg+sweepDeg*(Math.max(remaining,1.2)/100);
   const prog=document.createElementNS(ns,'path');
   prog.setAttribute('d',arcPath(cx,cy,r,startDeg,endDeg));
   prog.setAttribute('class','quota-progress');
   prog.setAttribute('stroke',`url(#qg-${level})`);
   graphic.append(prog);

   const tipRad=endDeg*Math.PI/180;
   const tx=(cx+r*Math.cos(tipRad)).toFixed(2),ty=(cy+r*Math.sin(tipRad)).toFixed(2);
   const halo=document.createElementNS(ns,'circle');
   halo.setAttribute('cx',tx);halo.setAttribute('cy',ty);halo.setAttribute('r','4.6');
   halo.setAttribute('class','quota-tip-halo');
   const bead=document.createElementNS(ns,'circle');
   bead.setAttribute('cx',tx);bead.setAttribute('cy',ty);bead.setAttribute('r','2.2');
   bead.setAttribute('class','quota-tip-dot');
   graphic.append(halo,bead);
  }

  const pctNum=remaining===null?'—':String(Math.round(remaining));
  const valueStr=remaining===null?'—':pctNum+'%';
  const shortLabel=shortQuotaLabel(meter.label);
  const paceDetail=meter.pace?.detail?(' · '+meter.pace.detail):'';
  const description=meter.label+' · '+(remaining===null?'暂无数据':'剩余 '+valueStr)+(meter.reset?' · '+meter.reset:'')+paceDetail+(data.error?' · 上次数据':silentStale?' · 数据可能已过期':'');
  ring.setAttribute('role','img');ring.setAttribute('aria-label',description);ring.title=description;

  const valWrap=el('span','quota-value');
  valWrap.append(el('span','qv-num',pctNum));
  if(remaining!==null)valWrap.append(el('span','qv-unit','%'));
  const notch=el('span','quota-notch',shortLabel);
  notch.title=meter.label;
  ring.append(graphic,valWrap,notch);
  row.append(ring);

  if(meter.reset){
   const resetText=meter.reset.replace(/后重置$/,'').trim()||meter.reset;
   const resetEl=el('span','quota-reset',resetText);
   resetEl.title=meter.reset;
   row.append(resetEl);
  }
  if(!isStale&&meter.pace&&(meter.pace.level==='warn'||meter.pace.level==='danger')&&meter.pace.label){
   const pacePill=el('span','quota-pace',meter.pace.label);
   pacePill.dataset.level=meter.pace.level;
   if(meter.pace.detail)pacePill.title=meter.pace.detail;
   row.append(pacePill);
  }
  grid.append(row);
 }
 if((data.meters||[]).length)frag.append(grid);
 else if(!data.error)frag.append(makeQuotaSkeleton(providerKey==='antigravity'?4:2));
 if(data.error){
  frag.append(el('p','error',data.error));
  const acts=buildErrorActions(providerKey,data.error);
  if(acts)frag.append(acts);
 }else if(silentStale){
  const bar=el('div','inline-actions stale-hint');
  bar.append(el('span','stale-note','数据已超过更新周期'));
  const btn=el('button','mini-btn','刷新');btn.type='button';
  btn.onclick=()=>refreshSource(providerKey,providerLabels[providerKey]||'');
  bar.append(btn);
  frag.append(bar);
 }
 return frag;
}

const providerMonogram={codex:'C',opencode:'O',antigravity:'A',deepseek:'D'};
function buildQuotaBlock(provider,title,metaNode){
 const block=el('div','quota-block');block.dataset.provider=provider;
 const head=el('div','quota-block-head'),t=el('div','quota-block-title');
 const badge=el('span','quota-monogram',providerMonogram[provider]||title.slice(0,1));
 badge.dataset.provider=provider;
 t.append(badge,el('span','',title));
 head.append(t);
 if(metaNode)head.append(metaNode);
 const content=el('div','quota-block-body');
 block.append(head,content);
 return {block,content};
}

function renderQuotasSection(data){
 const body=sections.quotas.body;body.replaceChildren();
 const stack=el('div','quota-stack');
 const ag=data.antigravity||{};
 const agToday=ag.today??data.tokens?.sources?.['反重力']??null;

 for(const [key,title]of [['codex','GPT / Codex'],['opencode','OpenCode Go'],['antigravity','反重力']]){
  const q=data.quotas?.[key]||{meters:[],error:'',updated:''};
  const prefixBase=key==='antigravity'&&agToday!=null?`今日 ${formatCnTokens(agToday)} · `:'';
  const qStale=!q.error&&isStaleTs(q.updated_ts,key);
  const metaText=q.login_required?'需重新登录':Number.isFinite(q.updated_ts)
   ?(prefixBase+(q.error?'上次 · ':qStale?'过期 · ':'更新 ')+formatRelAge(q.updated_ts))
   :(q.updated?(prefixBase+(q.error?'上次 · ':'更新 ')+q.updated):(prefixBase+(q.error?'读取失败':'等待中')));
  const metaEl=el('span','quota-block-meta'+(qStale||q.error?' is-stale':''),metaText);
  if(Number.isFinite(q.updated_ts)){
   metaEl.dataset.freshTs=String(q.updated_ts);
   metaEl.dataset.freshPrefix=prefixBase+(q.error?'上次 · ':qStale?'过期 · ':'更新 ');
   metaEl.dataset.staleKey=key;
   metaEl.title=(q.error?'上次成功于 ':'更新于 ')+(q.updated||new Date(q.updated_ts*1000).toLocaleTimeString('zh-CN',{hour12:false}));
  }
  const {block,content}=buildQuotaBlock(key,title,metaEl);
  content.append(buildMetersContent(q,key));
  stack.append(block);
 }

 // DeepSeek API full-width horizontal block
 const bal=data.balance||{available:null,balances:[],error:'',updated:''};
 const dsHeadMeta=el('div','ds-head-meta');
 const dsStale=!bal.error&&isStaleTs(bal.updated_ts,'deepseek');
 if(Number.isFinite(bal.updated_ts)){
  const dsFresh=el('span','fresh-tag'+(dsStale?' is-stale':''),(bal.error?'上次 · ':dsStale?'过期 · ':'更新 ')+formatRelAge(bal.updated_ts));
  dsFresh.dataset.freshTs=String(bal.updated_ts);
  dsFresh.dataset.freshPrefix=bal.error?'上次 · ':dsStale?'过期 · ':'更新 ';
  dsFresh.dataset.staleKey='deepseek';
  dsFresh.title=(bal.error?'上次成功于 ':'更新于 ')+(bal.updated||new Date(bal.updated_ts*1000).toLocaleTimeString('zh-CN',{hour12:false}));
  dsHeadMeta.append(dsFresh);
 }
 let dsPill;
 if(bal.balances?.length&&balanceOutdated(data)){
  dsPill=el('span','status-pill neutral-pill','上次余额');
 }else if(bal.balances?.length){
  dsPill=el('span','status-pill');dsPill.dataset.available=String(bal.available!==false);
  dsPill.append(el('i'),document.createTextNode(bal.available?'可调用':'不可调用'));
 }else{
  dsPill=el('span','status-pill neutral-pill',bal.error?'读取失败':'待更新');
 }
 dsHeadMeta.append(dsPill);
 const {block:dsBlock,content:dsBody}=buildQuotaBlock('deepseek','DeepSeek API',dsHeadMeta);
 dsBlock.classList.add('deepseek-wide');
 if(bal.balances?.length){
  for(const b of bal.balances){
   const sign=b.currency==='CNY'?'¥':'$';
   const totalNum=Math.max(0,Number(b.total)||0);
   const grantedNum=Math.max(0,Number(b.granted)||0);
   const toppedNum=Math.max(0,Number(b.topped_up)||0);
   const [intPart,decPart]=fmtMoney(b.total).split('.');

   const row=el('div','deepseek-row');
   const amount=el('div','amount');
   amount.dataset.available=String(bal.available!==false);
   amount.append(el('span','amt-cur',sign),el('span','amt-int',intPart),el('span','amt-dec','.'+(decPart||'00')));

   const chips=el('div','ds-chips');
   const topChip=el('span','ds-chip topup');
   topChip.append(el('i'),document.createTextNode(`充值 ${sign}${fmtMoney(b.topped_up)}`));
   const grantChip=el('span','ds-chip grant');
   grantChip.append(el('i'),document.createTextNode(`赠金 ${sign}${fmtMoney(b.granted)}`));
   chips.append(topChip,grantChip);
   row.append(amount,chips);
   dsBody.append(row);

   const denom=Math.max(totalNum,grantedNum+toppedNum);
   const bar=el('div','ds-fuel');
   bar.title=`总额 ${sign}${fmtMoney(b.total)}（充值 ${sign}${fmtMoney(b.topped_up)} · 赠金 ${sign}${fmtMoney(b.granted)}）`;
   if(denom>0){
    const topPct=(toppedNum/denom)*100;
    const grantPct=(grantedNum/denom)*100;
    if(topPct>0){const seg=el('span','ds-fuel-seg topup');seg.style.width=topPct.toFixed(1)+'%';bar.append(seg);}
    if(grantPct>0){const seg=el('span','ds-fuel-seg grant');seg.style.width=grantPct.toFixed(1)+'%';bar.append(seg);}
   }
   dsBody.append(bar);
  }
 }else if(!bal.error){
  dsBody.append(makeTideWait('等待余额数据…'));
 }
 if(bal.error){
  dsBody.append(el('p','error',(bal.updated?'上次 · '+bal.updated+'\n':'')+bal.error));
  const dsActs=buildErrorActions('deepseek',bal.error);
  if(dsActs)dsBody.append(dsActs);
 }else if(dsStale){
  const bar=el('div','inline-actions stale-hint');
  bar.append(el('span','stale-note','余额数据已超过更新周期'));
  const btn=el('button','mini-btn','刷新余额');btn.type='button';
  btn.onclick=()=>refreshSource('deepseek','DeepSeek API');
  bar.append(btn);
  dsBody.append(bar);
 }
 stack.append(dsBlock);
 body.append(stack);
}

let sshToolbar=null,sshReco=null,serverContainer=null,pickerButton=null,trendGradSeq=0;
function latencyTrend(server){
 const samples=Array.isArray(server.history)?server.history:[],valid=samples.filter(s=>Number.isFinite(s.time)&&Number.isFinite(s.ms)&&s.ms>=0);
 if(!valid.length)return null;
 const values=valid.map(s=>s.ms).sort((a,b)=>a-b),mid=Math.floor(values.length/2),median=values.length%2?values[mid]:(values[mid-1]+values[mid])/2;
 const first=Math.min(...valid.map(s=>s.time)),lastTime=Math.max(...valid.map(s=>s.time)),max=Math.max(...values,1);
 const ns='http://www.w3.org/2000/svg';
 const graph=document.createElementNS(ns,'svg');graph.setAttribute('viewBox','0 0 100 24');graph.setAttribute('class','latency-chart');
 const gradId='latency-grad-'+(++trendGradSeq);
 const defs=document.createElementNS(ns,'defs'),grad=document.createElementNS(ns,'linearGradient');
 grad.setAttribute('id',gradId);grad.setAttribute('x1','0');grad.setAttribute('y1','0');grad.setAttribute('x2','0');grad.setAttribute('y2','1');
 const s1=document.createElementNS(ns,'stop');s1.setAttribute('offset','0%');s1.setAttribute('stop-color','currentColor');s1.setAttribute('stop-opacity','0.28');
 const s2=document.createElementNS(ns,'stop');s2.setAttribute('offset','100%');s2.setAttribute('stop-color','currentColor');s2.setAttribute('stop-opacity','0');
 grad.append(s1,s2);defs.append(grad);graph.append(defs);

 let d='',areaD='',segPoints=[];
 const flushArea=()=>{
  if(segPoints.length>=2){
   const firstPt=segPoints[0],lastPt=segPoints[segPoints.length-1];
   areaD+=` M${firstPt.x} 22 `+segPoints.map(p=>`L${p.x} ${p.y}`).join(' ')+` L${lastPt.x} 22 Z`;
  }
  segPoints=[];
 };
 for(const sample of samples){
  if(!Number.isFinite(sample.time)||!Number.isFinite(sample.ms)||sample.ms<0){flushArea();continue;}
  const x=(lastTime===first?50:2+(sample.time-first)/(lastTime-first)*96).toFixed(1);
  const y=(21-sample.ms/max*18).toFixed(1);
  d+=(segPoints.length?' L':' M')+x+' '+y;
  segPoints.push({x,y});
 }
 flushArea();

 const path=document.createElementNS(ns,'path');path.setAttribute('d',d);graph.append(path);
 if(areaD){
  const area=document.createElementNS(ns,'path');area.setAttribute('class','latency-area');
  area.setAttribute('d',areaD.trim());area.setAttribute('fill',`url(#${gradId})`);
  graph.append(area);
 }
 valid.forEach((sample,idx)=>{
  const circle=document.createElementNS(ns,'circle');
  circle.setAttribute('cx',String(lastTime===first?50:2+(sample.time-first)/(lastTime-first)*96));
  circle.setAttribute('cy',String(21-sample.ms/max*18));
  const isLast=idx===valid.length-1;
  circle.setAttribute('r',isLast?'2':'1.1');
  if(isLast)circle.setAttribute('class','latest');
  graph.append(circle);
 });
 const failedCount=samples.length-valid.length;
 const title=(server.history_metric||'SSH')+' · 近 '+samples.length+' 次'+(failedCount?'（失败 '+failedCount+'）':'')+' · 中位 '+median.toFixed(1)+' ms · 峰值 '+values[values.length-1].toFixed(1)+' ms';
 graph.setAttribute('role','img');graph.setAttribute('aria-label',title);
 const row=el('div','latency-trend');row.append(graph,el('span','',title));return row;
}

function makeResMetric(text){
 const box=el('div','res-metric');
 box.append(el('span','',text));
 const match=String(text||'').match(/(\d+(?:\.\d+)?)\s*%/);
 if(match){
  const pct=Math.max(0,Math.min(100,Number(match[1])));
  const bar=el('div','res-bar'),fill=el('span');
  fill.style.width=pct+'%';
  fill.dataset.level=pct>=85?'danger':pct>=60?'warn':'ok';
  bar.append(fill);box.append(bar);
 }
 return box;
}

function makeDiskGrid(disks){
 if(!Array.isArray(disks)||!disks.length)return null;
 const grid=el('div','disk-grid');
 for(const d of disks){
  const item=el('div','disk-item');
  const lvl=d.level==='danger'||d.level==='warn'?d.level:'ok';
  item.dataset.level=lvl;
  item.title=`${d.drive} 盘 · 剩余 ${d.free_text} / 总计 ${d.total_text}（已用 ${d.used_percent}%）`;
  const head=el('div','disk-item-head');
  const freeEl=el('span','disk-free','剩 '+d.free_text);
  freeEl.dataset.level=lvl;
  head.append(el('span','disk-drive',d.drive),freeEl,el('span','disk-pct',d.used_percent+'%'));
  const bar=el('div','res-bar'),fill=el('span');
  fill.style.width=Math.max(0,Math.min(100,Number(d.used_percent)||0))+'%';
  fill.dataset.level=lvl;
  bar.append(fill);
  item.append(head,bar);
  grid.append(item);
 }
 return grid;
}
function syncDiskUiNow(){
 last.ssh=null;last.pop_view=null;last.modal_servers=null;
 if(state){
  renderSSH(state.ssh||[]);
  if(windowMode==='popover')renderPopView(state);
  if(platterCardOpen&&platterCardKind==='ssh')renderPlatterDetailCard('ssh',state,true);
  if($('#modal').open&&modalKind==='servers')renderServersModalBody();
 }
}
async function checkServerDisk(server,{silent=false}={}){
 if(!server?.id||diskCheckingIds.has(server.id))return null;
 diskCheckingIds.add(server.id);
 syncDiskUiNow();
 try{
  const res=await call('ssh_disk_check',{id:server.id});
  if(res?.ok){
   const target=state?.ssh?.find(x=>x.id===server.id);
   if(target){
    target.disks=res.disks||[];
    target.disk_summary=res.disk_summary||'';
    target.disk_level=res.disk_level||'';
    target.disk_worst=res.disk_worst||null;
    target.disk_checked_ts=res.timestamp||Date.now()/1000;
   }
   if(!silent){
    toast(res.disk_summary?`${server.name} 磁盘：${res.disk_summary}`:`${server.name} 未读取到固定磁盘`,res.disk_level==='danger'?'warn':'ok');
   }
   poll();
   return res;
  }
  return null;
 }finally{
  diskCheckingIds.delete(server.id);
  syncDiskUiNow();
 }
}
async function checkAllServersDisk(){
 const list=(state?.ssh||[]).filter(s=>s.state!=='待配置');
 if(!list.length||diskCheckAllPending)return;
 diskCheckAllPending=true;
 syncDiskUiNow();
 try{
  const results=await Promise.all(list.map(s=>checkServerDisk(s,{silent:true})));
  const okCnt=results.filter(Boolean).length;
  if(okCnt)toast(`已完成 ${okCnt}/${list.length} 台服务器剩余磁盘检查`,okCnt===list.length?'ok':'info');
 }finally{
  diskCheckAllPending=false;
  syncDiskUiNow();
 }
}

let revealedServer=null,restoreServerButton=null;
function revealServer(id){
 revealedServer=prefs.server&&prefs.server!=='all'&&prefs.server!==id?id:null;
}
function renderSSH(servers){
 const body=sections.ssh.body;
 if(!sshToolbar){
  sshToolbar=el('div','toolbar');pickerButton=el('button','pill');pickerButton.type='button';
  pickerButton.setAttribute('aria-haspopup','menu');pickerButton.setAttribute('aria-expanded','false');
  pickerButton.onclick=openPicker;
  const manage=el('button','text-button','管理');manage.type='button';manage.onclick=showServers;
  restoreServerButton=el('button','text-button','恢复筛选');
  restoreServerButton.type='button';restoreServerButton.hidden=true;
  restoreServerButton.onclick=()=>{revealedServer=null;renderSSH(state.ssh);pickerButton.focus();};
  sshToolbar.append(pickerButton,restoreServerButton,el('span','spacer'),manage);
  sshReco=el('div','ssh-reco');sshReco.hidden=true;
  serverContainer=el('div');body.append(sshToolbar,sshReco,serverContainer);
 }
 if(servers.length>=2){
  const idleServers=servers.filter(s=>isServerOk(s)&&s.occupancy?.status==='idle')
   .sort((a,b)=>((Number.isFinite(b.available_gb)?b.available_gb:-1)-(Number.isFinite(a.available_gb)?a.available_gb:-1)));
  const best=idleServers[0];
  if(best){
   const infoParts=[best.name];
   if(Number.isFinite(best.available_gb))infoParts.push(`可用 ${best.available_gb.toFixed(1)} GB`);
   if(best.cpu&&best.cpu!=='CPU —')infoParts.push(best.cpu);
   const jump=el('button','ssh-reco-main');jump.type='button';
   jump.append(el('span','ssh-reco-tag','空闲推荐'),el('span','ssh-reco-text',infoParts.join(' · ')));
   jump.title='点击定位并展开该服务器';
   jump.onclick=()=>{
    revealServer(best.id);
    prefs.serverExpanded={...prefs.serverExpanded,[best.id]:true};
    renderSSH(state.ssh);
    savePrefs({serverExpanded:prefs.serverExpanded});
    const node=serverContainer?.querySelector(`.server[data-id="${CSS.escape(best.id)}"]`);
    node?.scrollIntoView({behavior:'smooth',block:'nearest'});
    flashTarget(node);
   };
   sshReco.replaceChildren(jump);
   if(best.connect_cmd){
    const cp=el('button','mini-btn','复制 SSH');cp.type='button';
    cp.title=best.connect_cmd;
    cp.onclick=e=>{e.stopPropagation();copyText(best.connect_cmd,'已复制：'+best.connect_cmd);};
    sshReco.append(cp);
   }
   sshReco.hidden=false;
  }else{
   sshReco.hidden=true;sshReco.replaceChildren();
  }
 }else{
  sshReco.hidden=true;sshReco.replaceChildren();
 }
 if(!servers.some(s=>s.id===revealedServer)||!servers.some(s=>s.id===prefs.server))revealedServer=null;
 restoreServerButton.hidden=!revealedServer;
 const chosen=servers.find(s=>s.id===(revealedServer||prefs.server));set(pickerButton,chosen?.name||'全部服务器');
 const filtered=servers.filter(s=>!chosen||s.id===chosen.id)
  .sort((a,b)=>Number(isServerAckedOffline(a))-Number(isServerAckedOffline(b)));
 const wanted=new Set(filtered.map(s=>s.id));
 for(const node of [...serverContainer.children])if(!node.dataset?.id||!wanted.has(node.dataset.id))node.remove();
 if(!filtered.length){
  const empty=el('div','empty-state'),tip=el('p','muted','暂无 SSH 服务器配置'),add=el('button','pill primary-pill','添加服务器');
  add.type='button';add.onclick=()=>openSshEdit('new');empty.append(tip,add);serverContainer.append(empty);
 }else{
  for(const server of filtered){
   let row=[...serverContainer.children].find(n=>n.dataset.id===server.id);
   if(!row){
    row=el('div','server');row.dataset.id=server.id;
    const head=el('button','server-head'),mainCol=el('div','server-head-main'),row1=el('div','server-row1'),row2=el('div','server-row2');
    const name=el('span','server-name'),status=el('span','server-state'),occ=el('span','occ-pill'),taskLine=el('span','server-task-line'),chev=svg('chevron'),details=el('div','server-details');
    occ.append(el('span','occ-full',''),el('span','occ-short',''));occ.hidden=true;
    head.type='button';chev.classList.add('chevron');details.id='server-detail-'+encodeURIComponent(server.id);head.setAttribute('aria-controls',details.id);
    row1.append(name,status);
    row2.append(occ,taskLine);
    mainCol.append(row1,row2);
    head.append(mainCol,chev);
    head.onclick=()=>{
     const isAck=isServerAckedOffline(server);
     const curOpen=isAck?(prefs.serverExpanded?.[server.id]===true):(prefs.serverExpanded?.[server.id]!==false);
     prefs.serverExpanded??={};
     prefs.serverExpanded[server.id]=!curOpen;
     renderSSH(state.ssh);
     savePrefs({serverExpanded:prefs.serverExpanded});
    };
    row.append(head,details);serverContainer.append(row);
   }else if(serverContainer.lastChild!==row){
    serverContainer.append(row);
   }
   const acked=isServerAckedOffline(server),unackedOff=isServerOfflineUnacked(server);
   const open=acked?(prefs.serverExpanded?.[server.id]===true):(prefs.serverExpanded?.[server.id]!==false);
   const head=row.firstChild,details=row.lastChild,occData=server.occupancy||{};
   row.classList.toggle('is-acked',acked);
   row.dataset.open=String(open);head.setAttribute('aria-expanded',String(open));head.setAttribute('aria-label',server.name);
   set(head.querySelector('.server-name'),server.name);
   const status=head.querySelector('.server-state');
   const ok=isServerOk(server),warn=isServerWarn(server);
   const connLabel=acked?'离线 · 已省略':(server.state==='连接正常'?'在线':server.state);
   set(status,connLabel);
   status.dataset.health=acked?'muted':(server.health||(ok?'ok':warn?'warn':'danger'));
   const occPill=head.querySelector('.occ-pill');
   const taskLine=head.querySelector('.server-task-line');
   if(isServerOnline(server)&&occData.label){
    occPill.hidden=false;occPill.dataset.occ=occData.status||'';occPill.title=occData.detail||occData.label;
    set(occPill.querySelector('.occ-full'),occData.label);
    set(occPill.querySelector('.occ-short'),occData.short||occData.label);
    if(occData.status==='idle'){
     set(taskLine,[server.cpu,server.memory].filter(x=>x&&!x.endsWith('—')).join(' · ')||'当前无仿真任务');
    }else if(occData.status==='unknown'){
     set(taskLine,[server.cpu,server.memory].filter(x=>x&&!x.endsWith('—')).join(' · ')||'进程读取失败');
    }else{
     set(taskLine,occData.summary||[server.cpu,server.memory].filter(Boolean).join(' · '));
    }
   }else{
    occPill.hidden=true;occPill.removeAttribute('data-occ');occPill.title='';
    set(occPill.querySelector('.occ-full'),'');set(occPill.querySelector('.occ-short'),'');
    set(taskLine,acked?'已确认断线 · 上线后自动恢复提醒':ok?[server.cpu,server.memory].filter(Boolean).join(' · '):(server.available||'连接不可用，采集暂停'));
   }
   const checkingDisk=diskCheckingIds.has(server.id);
   const encoded=JSON.stringify({s:server,a:acked,u:unackedOff,d:checkingDisk});
   if(row.dataset.rendered!==encoded){
    row.dataset.rendered=encoded;
    const resources=el('div','resources');
    resources.append(makeResMetric(server.cpu),makeResMetric(server.memory),makeResMetric(server.available));
    const diskGrid=makeDiskGrid(server.disks);
    const children=[el('div','latency',server.latency)];
    const trend=latencyTrend(server);if(trend)children.push(trend);
    if(occData.summary){
     const occLine=el('div','server-occ-line',occData.summary);
     occLine.dataset.occ=occData.status||'';
     if(occData.detail)occLine.title=occData.detail;
     children.push(occLine);
    }
    const login=server.login;
    if(login?.ok===true&&Number.isFinite(login.ms))children.push(el('div','target','最近新建登录 '+login.ms+' ms'+(login.time?' · '+login.time:'')));
    else if(login?.ok===false)children.push(el('div','target','最近新建登录失败'+(login.time?' · '+login.time:'')));
    const updEl=el('div','target',Number.isFinite(server.updated_ts)?('更新 '+formatRelAge(server.updated_ts)+' · '+String(server.updated||'').replace(/^更新\s*/,'')):server.updated);
    if(Number.isFinite(server.updated_ts)){
     updEl.dataset.freshTs=String(server.updated_ts);
     updEl.dataset.freshPrefix='更新 ';
     updEl.dataset.freshSuffix=' · '+String(server.updated||'').replace(/^更新\s*/,'');
    }
    children.push(resources);
    if(diskGrid)children.push(diskGrid);
    children.push(el('div','target',server.target),updEl);
    const actRow=el('div','server-actions');
    if(unackedOff){
     const ackBtn=el('button','mini-btn primary','已知晓 · 省略');ackBtn.type='button';
     ackBtn.title='确认已知晓此次断线，不再提示告警，重新上线后自动恢复监控';
     ackBtn.onclick=()=>ackOfflineServers([server.id]);
     actRow.append(ackBtn);
    }else if(acked){
     const unackBtn=el('button','mini-btn','恢复提醒');unackBtn.type='button';
     unackBtn.onclick=()=>unackOfflineServer(server.id);
     actRow.append(unackBtn);
    }
    if(server.connect_cmd){
     const copyBtn=el('button','mini-btn','复制 SSH');copyBtn.type='button';
     copyBtn.title=server.connect_cmd;
     copyBtn.onclick=()=>copyText(server.connect_cmd,'已复制：'+server.connect_cmd);
     actRow.append(copyBtn);
    }
    const diskBtn=el('button','mini-btn',checkingDisk?'检查中…':'查磁盘');diskBtn.type='button';
    diskBtn.disabled=checkingDisk;
    diskBtn.title='立即通过 SSH 检查远端各磁盘剩余空间';
    diskBtn.onclick=()=>checkServerDisk(server);
    const recheckBtn=el('button','mini-btn','重测此机');recheckBtn.type='button';
    recheckBtn.onclick=async()=>{
     const res=await call('ssh_check',{id:server.id});
     if(res){toast(`已发起 ${server.name} 连接检测`,'info');poll();}
    };
    const editBtn=el('button','mini-btn','编辑');editBtn.type='button';
    editBtn.onclick=()=>openSshEdit(server.id);
    actRow.append(diskBtn,recheckBtn,editBtn);
    children.push(actRow);
    details.replaceChildren(...children);
   }
  }
 }
 if($('#modal').open&&modalKind==='servers'&&isChanged('modal_servers',servers.map(s=>[s.id,s.name,s.target,s.state,s.disk_summary,diskCheckingIds.has(s.id),diskCheckAllPending]))){
  renderServersModalBody();
 }
}

let pickerHideTimer=null;
function closePicker(restoreFocus=true){
 const popup=$('#picker');
 popup.classList.remove('is-open');
 pickerButton?.setAttribute('aria-expanded','false');
 clearTimeout(pickerHideTimer);
 pickerHideTimer=setTimeout(()=>{if(!popup.classList.contains('is-open'))popup.hidden=true;},130);
 if(restoreFocus)pickerButton?.focus();
}
function openPicker(){
 const popup=$('#picker');
 clearTimeout(pickerHideTimer);
 popup.replaceChildren();
 for(const item of [{id:'all',name:'全部服务器'},...state.ssh]){
  const button=el('button','menu-item');button.type='button';button.setAttribute('role','menuitemradio');
  const selected=(revealedServer||prefs.server||'all')===item.id;button.setAttribute('aria-checked',String(selected));
  button.append(el('span','tick',selected?'✓':''),el('span','',item.name));
  button.onclick=()=>{revealedServer=null;prefs.server=item.id;closePicker();renderSSH(state.ssh);savePrefs({server:item.id});};
  popup.append(button);
 }
 const rect=pickerButton.getBoundingClientRect(),below=innerHeight-rect.bottom-10,above=rect.top-10,up=below<Math.min(300,above);
 const space=Math.max(40,up?above:below);
 const left=Math.max(5,Math.min(rect.left,innerWidth-225));
 popup.style.maxHeight=Math.min(300,space)+'px';
 popup.style.left=left+'px';
 popup.classList.remove('is-open');
 popup.dataset.side=up?'top':'bottom';
 popup.hidden=false;pickerButton.setAttribute('aria-expanded','true');
 const popRect=popup.getBoundingClientRect();
 popup.style.top=Math.max(5,up?rect.top-popRect.height-6:rect.bottom+6)+'px';
 const ox=Math.max(12,Math.min(popRect.width-12,(rect.left+rect.width/2)-left));
 popup.style.transformOrigin=`${ox.toFixed(0)}px ${up?'100%':'0%'}`;
 requestAnimationFrame(()=>popup.classList.add('is-open'));
 popup.querySelector('button')?.focus();
}
window.addEventListener('resize',()=>{
 if(!$('#picker').hidden)closePicker(false);
 if(windowMode==='popover'){
  const tabs=$('#pop-tabs'),glide=tabs?.querySelector('.tab-glide'),act=tabs?.querySelector('.pop-tab[aria-selected="true"]');
  if(glide&&act)positionGlide(tabs,glide,act,true);
 }
});
$('#main').addEventListener('scroll',()=>{if(!$('#picker').hidden)closePicker(false);});
$('#picker').addEventListener('keydown',e=>{
 const buttons=[...$('#picker').querySelectorAll('button')];
 if(!buttons.length)return;
 if(e.key==='ArrowDown'||e.key==='ArrowUp'){
  const i=buttons.indexOf(document.activeElement);
  buttons[(i+(e.key==='ArrowDown'?1:-1)+buttons.length)%buttons.length]?.focus();
  e.preventDefault();
 }else if(e.key==='Home'){
  buttons[0]?.focus();e.preventDefault();
 }else if(e.key==='End'){
  buttons[buttons.length-1]?.focus();e.preventDefault();
 }else if(e.key==='Tab'){
  closePicker(false);
 }
});

function modal(title,content,kind=null){
 modalKind=kind;$('#modal-alert').hidden=true;$('#modal-title').textContent=title;$('#modal-body').replaceChildren(content);
 if(!$('#modal').open)$('#modal').showModal();
}
$('#modal').addEventListener('close',()=>{if(!$('#modal').open)modalKind=null;});

const tokenSeries=[['codex','Codex'],['workbuddy','WorkBuddy'],['zcode','ZCode'],['opencode','OpenCode'],['harness','DeepSeek Harness'],['antigravity','反重力']];
function paceSummary(days,complete){
 const prior=days.slice(1),valid=prior.length===6&&prior.every(d=>Number.isFinite(d.total)&&d.total>=0),average=valid?prior.reduce((sum,d)=>sum+d.total,0)/prior.length:0;
 return (complete&&average>0&&Number.isFinite(days[0]?.total))
  ?'今日已记录为前 6 日已记录均值的 '+Math.round(days[0].total/average*100)+'% · 均值 '+short(average)
  :'来源未全部就绪或均值为零，仅显示本机已记录用量';
}

function bindTrendHover(box,table){
 const highlight=day=>{
  table.querySelectorAll('.col-active').forEach(n=>n.classList.remove('col-active'));
  if(day)table.querySelectorAll(`[data-day="${CSS.escape(day)}"]`).forEach(n=>n.classList.add('col-active'));
 };
 for(const col of box.querySelectorAll('.trend-column[data-day]')){
  col.addEventListener('mouseenter',()=>highlight(col.dataset.day));
  col.addEventListener('mouseleave',()=>highlight(null));
 }
}

// Both views use the same daily totals and model grouping. Only the legend
// combines small models; the detail rows always retain individual amounts.
function trendData(days,view){
 const positive=v=>Number.isFinite(v)&&v>0?v:0;
 const maximum=Math.max(1,...days.map(d=>positive(d.total)));
 if(view==='agent'){
  const rows=tokenSeries.map(([key,name])=>({name,values:days.map(d=>positive(d[key]))}));
  return {series:rows,rows,maximum};
 }
 const grouped=new Map();
 days.forEach((day,i)=>{
  for(const item of day.models||[]){
   if(!item.name||!positive(item.tokens))continue;
   const key=item.key||item.name.toLocaleLowerCase();
   const entry=grouped.get(key)||{name:item.name,values:Array(days.length).fill(0),total:0};
   entry.values[i]+=item.tokens;entry.total+=item.tokens;grouped.set(key,entry);
  }
 });
 const rows=[...grouped.values()].sort((a,b)=>b.total-a.total);
 const series=rows.length>6?rows.slice(0,5):rows.slice();
 const rest=rows.slice(series.length);
 if(rest.length)series.push({name:`其他（${rest.length} 个模型）`,values:days.map((_,i)=>rest.reduce((s,e)=>s+e.values[i],0))});
 const missing=days.map((d,i)=>positive(d.total-series.reduce((s,e)=>s+e.values[i],0)));
 if(missing.some(v=>v>0)){
  const entry={name:'未归属模型',values:missing};
  series.push(entry);rows.push(entry);
 }
 return {series,rows,maximum,grouped:rest.length>0};
}

function paintTrendBar(column,bar,series,i,total,maximum){
 if(!Number.isFinite(total)||total<=0)return;
 const sum=series.reduce((n,row)=>n+row.values[i],0);
 if(!sum)return;
 // One proportional fill with hard color stops avoids adding a CSS minimum
 // for each tiny segment. A separate dot distinguishes trace usage from zero.
 const fill=el('span','trend-fill'),stops=[];
 let used=0;
 series.forEach((row,index)=>{
  const value=row.values[i];
  if(!value)return;
  const from=used;used+=value;
  stops.push(`var(--donut-${index%7}) ${100*from/sum}% ${100*used/sum}%`);
 });
 fill.style.height=100*total/maximum+'%';
 fill.style.background=`linear-gradient(to top, ${stops.join(', ')})`;
 bar.append(fill);
 if(total/maximum<0.01)column.classList.add('trace-usage');
}

function tokenTrend(data,view='agent',trend=null){
 const days=Array.isArray(data.days)?data.days.slice(0,7):[];
 if(!days.length)return null;
 const {series,maximum,grouped}=trend||trendData(days,view);
 const box=el('div','token-trend'+(view==='model'?' model-trend':'')),head=el('div','trend-head'),legend=el('div','trend-legend');
 for(const [i,entry]of series.entries()){
  const item=el('span','trend-key');item.append(el('i','chart-color-'+i),document.createTextNode(entry.name));legend.append(item);
 }
 head.append(legend,el('span','trend-peak','峰值 '+short(Math.max(...days.map(d=>d.total||0)))));box.append(head);
 const chart=el('div','trend-bars');
 for(let i=days.length-1;i>=0;i--){
  const day=days[i],column=el('div','trend-column'),bar=el('div','trend-bar');
  column.dataset.day=String(day.day||'');
  const description=day.day+' · 已记录 '+format(day.total)+' Tokens'+series.map(entry=>' · '+entry.name+' '+format(entry.values[i])).join('');
  bar.setAttribute('role','img');bar.setAttribute('aria-label',description);bar.title=description;
  paintTrendBar(column,bar,series,i,day.total,maximum);
  column.append(bar,el('span','trend-date',String(day.day||'').slice(5)));chart.append(column);
 }
 box.append(chart,el('p','note',paceSummary(days,data.complete)+' · 今日尚未结束'));
 if(grouped)box.append(el('p','note','其余模型合并为“其他”，完整明细见下表。'));
 return box;
}

function refreshHistory(){
 const body=$('#modal-body'),scroll=body.querySelector('.table-scroll');
 const active=document.activeElement,view=active?.dataset?.historyView;
 const left=scroll?.scrollLeft||0,top=body.scrollTop,tableTop=scroll?.scrollTop||0;
 const dialogTop=$('#modal').scrollTop;
 showHistory();
 const next=body.querySelector('.table-scroll');
 if(view)body.querySelector(`[data-history-view="${view}"]`)?.focus({preventScroll:true});
 else if(active===scroll)next?.focus({preventScroll:true});
 if(next){next.scrollLeft=left;next.scrollTop=tableTop;}
 body.scrollTop=top;$('#modal').scrollTop=dialogTop;
}

function showHistory(){
 if(!state?.tokens){toast('用量数据正在加载，请稍候…','info');return;}
 const view=prefs.tokenView==='agent'?'agent':'model',days=(state.tokens.days||[]).slice(0,7),box=el('div'),segment=el('div','segment token-view history-view');
 segment.setAttribute('role','group');segment.setAttribute('aria-label','七日明细统计方式');
 for(const [value,label]of [['agent','按 Agent'],['model','按模型']]){
  const button=el('button',view===value?'selected':'',label);button.type='button';button.dataset.historyView=value;button.setAttribute('aria-pressed',String(view===value));
  button.onclick=()=>{prefs.tokenView=value;renderTokens(state.tokens);showHistory();$('#modal-body').querySelector(`[data-history-view="${value}"]`)?.focus();savePrefs({tokenView:value});};
  segment.append(button);
 }
 attachSegmentGlide(segment);
 box.append(segment);
 const scroll=el('div','table-scroll'),table=el('table','history-table'),head=el('tr');
 const summary=trendData(days,view);
 const trend=tokenTrend(state.tokens,view,summary);
 if(trend)box.append(trend);
 const title=view==='agent'?'Agent':'模型';
 head.append(el('th','',title),el('th','','7 天合计'));
 for(const day of days){
  const th=el('th','',String(day.day||'').slice(5));th.dataset.day=day.day;head.append(th);
 }
 table.append(head);
 for(const entry of summary.rows){
  const row=el('tr'),name=el('td','',entry.name);name.title=entry.name;
  row.append(name,el('td','',format(entry.values.reduce((a,b)=>a+b,0))));
  entry.values.forEach((v,i)=>{const td=el('td','',format(v));td.dataset.day=days[i].day;row.append(td);});
  table.append(row);
 }
 scroll.tabIndex=0;scroll.setAttribute('aria-label','七天用量表，可横向滚动');
 box.append(el('p','note',summary.rows.length?`按${title}合计近 7 天，可横向滚动查看每天用量。`:'近 7 天暂无可归属模型的本机记录。'));
 if(trend)bindTrendHover(trend,table);
 scroll.append(table);box.append(scroll);
 if(state.tokens?.note)box.append(el('p','note',state.tokens.note));
 modal('近 7 天 · 本机 Tokens',box,'history');
}

async function openSshEdit(id){
 if(sshPending)return;
 sshPending=true;
 try{
  const info=await call('ssh_get',{id});
  if(!info)return;
  const cfg=info.config||{};
  const box=el('div','form-stack');
  const inputs={};
  const makeField=(key,label,placeholder)=>{
   const row=el('label','form-field');
   row.append(el('span','form-label',label));
   const input=document.createElement('input');
   input.type=(key==='port'||key.endsWith('_seconds'))?'number':'text';
   input.className='glass-input';
   input.value=cfg[key]??'';
   input.placeholder=placeholder;
   inputs[key]=input;
   if(key==='identity_file'){
    const line=el('div','input-row');
    const pick=el('button','pill','浏览…');pick.type='button';
    pick.onclick=async()=>{
     pick.disabled=true;
     try{const res=await call('pick_ssh_key');if(res?.path)input.value=res.path;}
     finally{pick.disabled=false;}
    };
    line.append(input,pick);
    row.append(line);
   }else{
    row.append(input);
   }
   return row;
  };
  const row1=el('div','form-grid');
  row1.append(makeField('display_name','显示名称','例如：计算服务器 A'),makeField('ssh_alias','SSH 别名','可选，~/.ssh/config Host'));
  const row2=el('div','form-grid');
  row2.append(makeField('host','服务器地址','IP 或域名'),makeField('port','端口','22'));
  const row3=el('div','form-grid');
  row3.append(makeField('user','用户名','例如：Administrator'),makeField('interval_seconds','连接检测间隔（秒）','15'));
  const row4=el('div','form-grid');
  row4.append(makeField('metrics_interval_seconds','资源采样间隔（秒）','10'),el('div',''));
  const kwField=el('div','form-field');
  kwField.append(el('span','form-label','我的路径关键词'));
  const chipCtrl=makeChipInput(cfg.my_keywords??'');
  inputs.my_keywords={get value(){return chipCtrl.getValue();}};
  kwField.append(chipCtrl.element,el('p','note','回车添加，Backspace 删除；虚线标签为内置默认识别词。'));
  box.append(row1,row2,makeField('identity_file','私钥路径','可选，如 C:\\Users\\...\\.ssh\\id_ed25519'),row3,row4,kwField);
  const actions=el('div','form-actions');
  if(info.removable){
   let delBtn=null;
   delBtn=makeHoldConfirmButton({
    label:'移除服务器',
    holdingLabel:'继续按住以移除…',
    holdHint:'按住 0.8s 移除',
    onConfirm:async()=>{
     const res=await call('ssh_remove',{id:info.id});
     if(res){last.ssh=null;await poll();showServers();}
     else if(delBtn)delBtn.disabled=false;
    }
   });
   actions.append(delBtn);
  }
  actions.append(el('span','spacer'));
  const cancel=el('button','pill','返回');cancel.type='button';cancel.onclick=showServers;
  const save=el('button','pill primary-pill','保存并刷新');save.type='button';
  save.onclick=async()=>{
   save.disabled=true;
   const payload={};
   for(const [k,inp] of Object.entries(inputs))payload[k]=inp.value;
   const res=await call('ssh_save',{id:info.id,config:payload});
   if(res){last.ssh=null;await poll();$('#modal').close();toast('SSH 服务器配置已保存');}
   else save.disabled=false;
  };
  actions.append(cancel,save);
  box.append(actions);
  modal(info.id==='new'?'添加 SSH 服务器':'编辑 SSH 服务器',box,'ssh_edit');
 }finally{
  setTimeout(()=>{sshPending=false;},250);
 }
}

async function showCredentialsModal(){
 const status=await call('credentials_status')||{go_configured:false,deepseek_configured:false};
 const box=el('div','form-stack');
 const goField=el('label','form-field');
 goField.append(el('span','form-label','OpenCode Go API Key · '+(status.go_configured?'已配置':'未配置')));
 const goInp=document.createElement('input');goInp.type='password';goInp.className='glass-input';goInp.autocomplete='off';goInp.placeholder='留空则保留当前配置，粘贴新密钥以覆盖';
 goField.append(goInp);
 const dsField=el('label','form-field');
 dsField.append(el('span','form-label','DeepSeek API Key · '+(status.deepseek_configured?'已配置':'未配置')));
 const dsInp=document.createElement('input');dsInp.type='password';dsInp.className='glass-input';dsInp.autocomplete='off';dsInp.placeholder='留空则保留当前配置，粘贴新密钥以覆盖';
 dsField.append(dsInp);
 box.append(goField,dsField,el('p','note','密钥仅单向写入本机 Windows DPAPI 加密存储，前端永不回读明文。'));
 const links=el('div','form-links');
 const goLink=el('button','text-button','OpenCode 获取密钥 ↗');goLink.type='button';goLink.onclick=()=>call('open_url',{url:'https://opencode.ai/auth'});
 const dsLink=el('button','text-button','DeepSeek 平台 ↗');dsLink.type='button';dsLink.onclick=()=>call('open_url',{url:'https://platform.deepseek.com/'});
 links.append(goLink,dsLink);
 box.append(links);
 const actions=el('div','form-actions');
 actions.append(el('span','spacer'));
 const back=el('button','pill','返回设置');back.type='button';back.onclick=showSettings;
 const save=el('button','pill primary-pill','保存并刷新');save.type='button';
 save.onclick=async()=>{
  save.disabled=true;
  const payload={};
  if(goInp.value.trim())payload.go_key=goInp.value.trim();
  if(dsInp.value.trim())payload.deepseek_key=dsInp.value.trim();
  if(!Object.keys(payload).length){save.disabled=false;toast('请先输入要更新的密钥','info');return;}
  const res=await call('save_credentials',payload);
  if(res){
   goInp.value=dsInp.value='';
   last.quotas_bundle=null;
   if(box.isConnected&&modalKind==='credentials')$('#modal').close();
   toast('密钥已加密保存并开始刷新');
   await poll();
  }
  else save.disabled=false;
 };
 actions.append(back,save);
 box.append(actions);
 modal('额度连接设置',box,'credentials');
}
function buildServersContent(){
 const box=el('div','server-mgr');
 const servers=state?.ssh||[];
 for(const server of servers){
  const row=el('div','setting-row server-mgr-row'),label=el('span','server-mgr-info');
  const titleLine=el('div','server-mgr-title');
  const dot=el('i','mgr-dot');
  const ok=isServerOk(server),warn=isServerWarn(server);
  dot.dataset.health=server.health||(ok?'ok':warn?'warn':'danger');
  const stateTag=el('span','server-mgr-state',server.state==='连接正常'?'在线':server.state);
  stateTag.dataset.health=dot.dataset.health;
  titleLine.append(dot,el('strong','',server.name),stateTag);
  label.append(titleLine);
  if(server.target)label.append(el('small','',server.target));
  const diskWrap=el('div','server-mgr-disks');
  const checking=diskCheckingIds.has(server.id);
  if(Array.isArray(server.disks)&&server.disks.length){
   for(const d of server.disks){
    const chip=el('span','disk-chip');
    const lvl=d.level==='danger'||d.level==='warn'?d.level:'ok';
    chip.dataset.level=lvl;
    chip.title=`${d.drive} 盘 · 剩余 ${d.free_text} / 总计 ${d.total_text}（已用 ${d.used_percent}%）`;
    chip.append(el('i'),document.createTextNode(`${d.drive} 剩 ${d.free_text} · ${d.used_percent}%`));
    diskWrap.append(chip);
   }
  }else if(checking){
   diskWrap.append(el('span','server-mgr-hint','正在检查磁盘空间…'));
  }else{
   diskWrap.append(el('span','server-mgr-hint',isServerOnline(server)?'点击右侧「查磁盘」立即检测':'离线或尚未读取磁盘'));
  }
  label.append(diskWrap);
  const actions=el('div','server-mgr-actions');
  const diskBtn=el('button','pill',checking?'检查中…':'查磁盘');diskBtn.type='button';
  diskBtn.disabled=checking||server.state==='待配置';
  diskBtn.title='通过 SSH 实时检查该服务器剩余磁盘空间';
  diskBtn.onclick=()=>checkServerDisk(server);
  const editBtn=el('button','pill','编辑');editBtn.type='button';editBtn.onclick=()=>openSshEdit(server.id);
  actions.append(diskBtn,editBtn);
  row.append(label,actions);box.append(row);
 }
 if(!servers.length)box.append(el('p','muted','尚未配置服务器，点击下方按钮添加。'));
 const foot=el('div','form-actions');
 if(servers.length){
  const allBtn=el('button','pill',diskCheckAllPending?'检查中…':'检查全部磁盘');allBtn.type='button';
  allBtn.disabled=diskCheckAllPending;
  allBtn.onclick=checkAllServersDisk;
  foot.append(allBtn);
 }
 foot.append(el('span','spacer'));
 const add=el('button','pill primary-pill','添加服务器');add.type='button';add.onclick=()=>openSshEdit('new');
 foot.append(add);
 box.append(foot);
 return box;
}
function renderServersModalBody(){$('#modal-body').replaceChildren(buildServersContent());}
function showServers(){last.modal_servers=JSON.stringify((state?.ssh||[]).map(s=>[s.id,s.name,s.target,s.state,s.disk_summary,diskCheckingIds.has(s.id),diskCheckAllPending]));modal('服务器管理',buildServersContent(),'servers');}

function makeToggleRow(title,subtitle,checked,onChange,disabled=false){
 const row=el('div','setting-row'),label=el('span','',title);
 if(subtitle)label.append(el('small','',subtitle));
 const btn=el('button','switch'+(checked?' on':''));btn.type='button';
 btn.setAttribute('role','switch');btn.setAttribute('aria-checked',String(Boolean(checked)));
 btn.setAttribute('aria-label',title);btn.disabled=disabled;
 btn.append(el('i'));
 btn.onclick=async()=>{
  const next=!btn.classList.contains('on');
  btn.disabled=true;
  btn.classList.add('is-traveling');
  clearTimeout(btn._lgTravelTimer);
  btn._lgTravelTimer=setTimeout(()=>btn.classList.remove('is-traveling'),300);
  try{
   const ok=await onChange(next);
   if(ok!==false){btn.classList.toggle('on',next);btn.setAttribute('aria-checked',String(next));}
  }finally{if(!disabled)btn.disabled=false;}
 };
 row.append(label,btn);
 return row;
}

async function showSettings(){
 const box=el('div');

 const styleRow=el('div','setting-row'),styleLabel=el('span','','界面风格'),styleSegment=el('div','segment');
 styleLabel.append(el('small','','经典毛玻璃 · 玻璃拟态（深夜彩斑磨砂）· 便当格（无描边高对比圆角格）'));
 const currentStyle=prefs.style||'default';
 let syncStyleGlide=null,syncThemeGlide=null,syncGlassGlide=null;
 const row=el('div','setting-row'),segment=el('div','segment');
 const glassRow=el('div','setting-row'),glassLabel=el('span','','玻璃质感'),glassSegment=el('div','segment');

 for(const [st,label]of [['default','经典'],['aurora','玻璃拟态'],['bento','便当格']]){
  const button=el('button',currentStyle===st?'selected':'',label);button.type='button';button.dataset.styleBtn=st;
  button.onclick=async()=>{
   const prevStyle=prefs.style||'default';
   prefs.style=st;
   applyPrefs();
   for(const b of styleSegment.querySelectorAll('button'))b.classList.toggle('selected',b.dataset.styleBtn===st);
   syncStyleGlide?.();
   const saved=await savePrefs({style:st});
   if(saved===null){
    prefs.style=prevStyle;
    applyPrefs();
    for(const b of styleSegment.querySelectorAll('button'))b.classList.toggle('selected',b.dataset.styleBtn===prevStyle);
    syncStyleGlide?.();
   }
  };
  styleSegment.append(button);
 }
 styleRow.append(styleLabel,styleSegment);box.append(styleRow);

 row.append(el('span','','外观'));
 for(const [theme,label]of [['light','浅色'],['dark','深色']]){
  const button=el('button',prefs.theme===theme?'selected':'',label);button.type='button';button.dataset.themeBtn=theme;
  button.onclick=async()=>{
   const prev=prefs.theme;
   prefs.theme=theme;applyPrefs();
   for(const b of segment.querySelectorAll('button'))b.classList.toggle('selected',b===button);
   syncThemeGlide?.();
   const saved=await savePrefs({theme});
   if(saved===null){
    prefs.theme=prev;applyPrefs();
    for(const b of segment.querySelectorAll('button'))b.classList.toggle('selected',b.dataset.themeBtn===prev);
    syncThemeGlide?.();
   }
  };
  segment.append(button);
 }
 row.append(segment);box.append(row);

 glassLabel.append(el('small','','液态玻璃带边缘折射与光泽 · 毛玻璃实时虚化 · 云母柔和采样壁纸'));
 const currentGlass=prefs.glass||'acrylic';
 for(const [mode,label]of [['liquid','液态玻璃'],['acrylic','毛玻璃'],['mica','云母'],['solid','实色']]){
  const button=el('button',currentGlass===mode?'selected':'',label);button.type='button';button.dataset.glassBtn=mode;
  button.onclick=async()=>{
   const prev=prefs.glass;
   prefs.glass=mode;applyPrefs();
   for(const b of glassSegment.querySelectorAll('button'))b.classList.toggle('selected',b===button);
   syncGlassGlide?.();
   const saved=await savePrefs({glass:mode});
   if(saved===null){
    prefs.glass=prev;applyPrefs();
    for(const b of glassSegment.querySelectorAll('button'))b.classList.toggle('selected',b.dataset.glassBtn===prev);
    syncGlassGlide?.();
   }
  };
  glassSegment.append(button);
 }
 glassRow.append(glassLabel,glassSegment);box.append(glassRow);

 const opacityRow=el('div','setting-row'),opacityLabel=el('span','','背景不透明度'),opacityControl=el('div','range-control');
 opacityLabel.append(el('small','','液态玻璃 / 毛玻璃下调节背景高斯模糊透度（文字始终清晰）；实色下调节整窗透明度'));
 const currentOpacity=Number.isInteger(prefs.opacity)?prefs.opacity:100;
 const slider=document.createElement('input');slider.type='range';slider.id='opacity-range';slider.min='0';slider.max='100';slider.step='1';slider.value=String(currentOpacity);slider.setAttribute('aria-label','背景不透明度');
 slider.style.setProperty('--pct',currentOpacity+'%');
 const opacityValue=el('span','range-value',currentOpacity+'%');opacityValue.id='opacity-value';
 let lastSliderVal=currentOpacity,committedOpacity=currentOpacity,velResetTimer=null;
 slider.addEventListener('pointerdown',()=>{
  draggingOpacity=true;lastSliderVal=Number(slider.value);
  opacityControl.classList.add('is-dragging');
  const clear=()=>{draggingOpacity=false;opacityControl.classList.remove('is-dragging');opacityControl.style.setProperty('--vel-abs','0');};
  window.addEventListener('pointerup',clear,{once:true});
  window.addEventListener('pointercancel',clear,{once:true});
 });
 slider.addEventListener('input',()=>{
  const value=Number(slider.value);prefs.opacity=value;set(opacityValue,value+'%');
  document.documentElement.style.setProperty('--glass-t',(value/100).toFixed(3));
  const delta=value-lastSliderVal;lastSliderVal=value;
  const vel=Math.min(1,Math.abs(delta)/8);
  opacityControl.style.setProperty('--vel-abs',vel.toFixed(2));
  clearTimeout(velResetTimer);
  velResetTimer=setTimeout(()=>opacityControl.style.setProperty('--vel-abs','0'),110);
  slider.style.setProperty('--pct',value+'%');
  call('opacity',{value,commit:false});
 });
 slider.addEventListener('change',async()=>{
  draggingOpacity=false;opacityControl.classList.remove('is-dragging');
  opacityControl.style.setProperty('--vel-abs','0');
  const value=Number(slider.value);prefs.opacity=value;set(opacityValue,value+'%');
  document.documentElement.style.setProperty('--glass-t',(value/100).toFixed(3));
  slider.style.setProperty('--pct',value+'%');
  const res=await call('opacity',{value,commit:true});
  if(res===null){
   prefs.opacity=committedOpacity;slider.value=String(committedOpacity);
   set(opacityValue,committedOpacity+'%');
   document.documentElement.style.setProperty('--glass-t',(committedOpacity/100).toFixed(3));
   slider.style.setProperty('--pct',committedOpacity+'%');
  }else{
   committedOpacity=value;
  }
 });
 opacityControl.append(slider,opacityValue);opacityRow.append(opacityLabel,opacityControl);box.append(opacityRow);

 const autoInfo=await call('autostart_get')||{enabled:false,preview:false};
 box.append(makeToggleRow('开机自启动',autoInfo.preview?'预览模式不修改系统启动项':'登录 Windows 时自动运行汪汪工作台',Boolean(autoInfo.enabled),async next=>{
  const res=await call('autostart_set',{enabled:next});
  return res!==null;
 },Boolean(autoInfo.preview)));

 box.append(makeToggleRow('启动时最小化到托盘','静默驻留系统托盘，避免开机弹窗打扰',Boolean(prefs.startMinimized),async next=>{
  const prev=Boolean(prefs.startMinimized);
  prefs.startMinimized=next;
  const ok=(await savePrefs({startMinimized:next}))!==null;
  if(!ok)prefs.startMinimized=prev;
  return ok;
 }));

 box.append(makeToggleRow('异常桌面通知','SSH 断线/恢复、额度低于 20% 时弹出托盘提示',prefs.notifications!==false,async next=>{
  const prev=prefs.notifications!==false;
  prefs.notifications=next;
  const ok=(await savePrefs({notifications:next}))!==null;
  if(!ok)prefs.notifications=prev;
  return ok;
 }));

 const pinRow=el('div','setting-row'),pinLabel=el('span','','悬浮球优先指标');
 pinLabel.append(el('small','','选择悬浮球底部徽标优先展示的关键指标（首项显示在球体上）'));
 const pinGroup=el('div','pin-chooser');
 const pinOpts=[['lowest','最低额度'],['ssh','SSH 状态'],['tokens','今日用量'],['deepseek','DeepSeek']];
 const syncPinButtons=()=>{
  const active=new Set(getShadePins());
  for(const b of pinGroup.querySelectorAll('button')){
   const on=active.has(b.dataset.pinKey);
   b.classList.toggle('selected',on);
   b.setAttribute('aria-pressed',String(on));
  }
 };
 for(const [pk,plabel]of pinOpts){
  const b=el('button','mini-btn',plabel);b.type='button';b.dataset.pinKey=pk;
  b.onclick=async()=>{
   const prev=getShadePins();
   if(prev.includes(pk))return;
   const next=[prev[1],pk];
   prefs.shadePins=next;
   syncPinButtons();
   if(state)render(state);
   const saved=await savePrefs({shadePins:next});
   if(saved===null){
    prefs.shadePins=prev;
    syncPinButtons();
    if(state)render(state);
   }
  };
  pinGroup.append(b);
 }
 syncPinButtons();
 pinRow.append(pinLabel,pinGroup);box.append(pinRow);

 const credRow=el('div','setting-row'),credLabel=el('span','','额度连接');
 credLabel.append(el('small','','管理 OpenCode Go / DeepSeek 加密 API 密钥'));
 const credBtn=el('button','pill','管理');credBtn.type='button';
 credBtn.onclick=showCredentialsModal;
 credRow.append(credLabel,credBtn);box.append(credRow);

 box.append(el('p','note','快捷键：1~5 折展卡片 · F 切换悬浮球 · R 刷新'));
 modal('设置',box,'settings');
 syncStyleGlide=attachSegmentGlide(styleSegment);
 syncThemeGlide=attachSegmentGlide(segment);
 syncGlassGlide=attachSegmentGlide(glassSegment);
}

$('#modal-close').onclick=()=>$('#modal').close();
$('#modal').addEventListener('click',e=>{if(e.target===$('#modal'))$('#modal').close();});

async function showCleanup(){
 const box=el('div','cleanup-dialog'),info=el('p','note','将永久清理所有用户 Temp、Windows Temp 及未运行浏览器（Chrome / Edge）的缓存；运行中的浏览器缓存、占用文件和链接会跳过。'),resultBox=el('div','cleanup-result');
 box.append(info,resultBox);modal('清理临时文件',box,'cleanup');
 const labels={user:'用户 Temp',system:'Windows Temp',chrome:'Chrome 缓存',edge:'Edge 缓存'};
 const formatMiB=b=>((b||0)/1048576).toFixed(2)+' MiB';

 function showProgress(result){
  resultBox.replaceChildren(el('p','cleanup-summary',(result.state==='done'?'已清理 ':'正在清理 ')+(result.count||0)+' 个文件 · '+formatMiB(result.bytes)));
  if(result.state==='running')resultBox.append(el('p','note','当前：'+(result.current||'准备中')+' · 关闭此窗口不会停止清理。'));
  if(result.skipped)resultBox.append(el('p','note','已跳过 '+result.skipped+' 项。'));
  if(result.errors)resultBox.append(el('p','error','清理期间有 '+result.errors+' 个目录或条目读取/权限受限，已安全跳过。'));
  if(result.incomplete)resultBox.append(el('p','error','本次扫描超出单次条目上限，未完全遍历所有目录，可再次扫描清理。'));
  if(result.limited)resultBox.append(el('p','error','已达到单次清理数量上限，剩余临时文件可再次运行清理。'));
  if(result.categories)for(const [key,value]of Object.entries(result.categories))resultBox.append(el('p','note',(labels[key]||key)+' · 清理 '+value.count+' 个 · 跳过 '+value.skipped+' 个'));
  if(result.browser_skipped?.length)resultBox.append(el('p','note','浏览器运行中，已跳过：'+result.browser_skipped.map(k=>labels[k]||k).join('、')));
  if(Number.isFinite(result.system_free_bytes))resultBox.append(el('p','note','系统盘可用 '+(result.system_free_bytes/1073741824).toFixed(1)+' GiB'));
  if(result.state==='error')resultBox.append(el('p','error','清理中断：'+(result.error||'未知错误')));
 }

 async function pollStatus(result){
  if(!box.isConnected||!$('#modal').open)return;
  if(!result){
   resultBox.replaceChildren(el('p','error','无法获取清理状态，请查看上方提示。'));
   const actions=el('div','cleanup-actions');
   const retryBtn=el('button','pill primary-pill','返回重试');retryBtn.type='button';retryBtn.onclick=showConfirm;
   const closeBtn=el('button','pill','关闭');closeBtn.type='button';closeBtn.onclick=()=>$('#modal').close();
   actions.append(retryBtn,closeBtn);resultBox.append(actions);
   return;
  }
  showProgress(result);
  if(result.state==='running')setTimeout(async()=>pollStatus(await call('cleanup_status')),800);
 }

 async function runScanPreview(){
  resultBox.replaceChildren(el('p','note','正在扫描临时文件…'));
  const plan=await call('cleanup_scan',{mode:'script'});
  showScanPreview(plan);
 }

 function showScanPreview(plan){
  resultBox.replaceChildren();
  if(!plan){
   resultBox.append(el('p','error','扫描失败，请查看上方提示。'));
   const actions=el('div','cleanup-actions');
   const retryBtn=el('button','pill primary-pill','重新扫描');retryBtn.type='button';retryBtn.onclick=runScanPreview;
   const closeBtn=el('button','pill','取消');closeBtn.type='button';closeBtn.onclick=()=>$('#modal').close();
   actions.append(retryBtn,closeBtn);
   resultBox.append(actions);
   return;
  }
  resultBox.append(el('p','cleanup-summary',`扫描完成：共 ${plan.count} 个文件 · ${formatMiB(plan.bytes)}`));
  if(plan.browser_skipped?.length)resultBox.append(el('p','note','浏览器运行中，已跳过：'+plan.browser_skipped.map(k=>labels[k]||k).join('、')));
  if(plan.errors)resultBox.append(el('p','error',`扫描期间有 ${plan.errors} 个目录/条目无法访问或为符号链接，已自动跳过。`));
  if(plan.incomplete)resultBox.append(el('p','error','目标文件数超出单次扫描上限，本次仅统计部分结果，清理后可再次扫描。'));
  if(plan.limited)resultBox.append(el('p','error','已达到单次展示/处理数量上限。'));

  // Group scanned files by category with expandable path previews
  const catOrder=['user','system','chrome','edge'];
  const itemsByCat=new Map();
  for(const item of plan.items||[]){
   const c=item.category||'user';
   if(!itemsByCat.has(c))itemsByCat.set(c,[]);
   itemsByCat.get(c).push(item);
  }
  const groupsBox=el('div','cleanup-groups');
  let hasAnyGroup=false;
  for(const cat of catOrder){
   const stat=plan.categories?.[cat];
   if(!stat&&!itemsByCat.has(cat))continue;
   const cnt=stat?.count||0,bytes=stat?.bytes||0;
   const det=el('details','cleanup-group');
   const sum=el('summary','cleanup-group-head');
   sum.append(el('span','cleanup-group-name',labels[cat]||cat),el('span','cleanup-group-meta',`${cnt} 个文件 · ${formatMiB(bytes)}`));
   det.append(sum);
   const list=el('div','cleanup-group-list');
   const catItems=itemsByCat.get(cat)||[];
   if(catItems.length){
    for(const item of catItems){
     const row=el('div','cleanup-item');
     const pEl=el('span','',item.name);pEl.title=item.name;
     row.append(pEl,el('span','',formatMiB(item.size)));
     list.append(row);
    }
    if(cnt>catItems.length){
     list.append(el('div','cleanup-item',`本组其余 ${cnt-catItems.length} 项未在此处展开…`));
    }
   }else{
    list.append(el('div','cleanup-item',cnt>0?`本组共 ${cnt} 项（可点下方查看更多路径）`:'无可清理文件'));
   }
   det.append(list);
   groupsBox.append(det);
   hasAnyGroup=true;
  }
  if(hasAnyGroup)resultBox.append(groupsBox);
  if(plan.omitted>0){
   let nextOffset=(plan.items||[]).length;
   const moreBtn=el('button','text-button',`查看更多文件路径（还有 ${plan.omitted} 项）`);
   moreBtn.type='button';
   moreBtn.onclick=async()=>{
    moreBtn.disabled=true;
    const page=await call('cleanup_page',{token:plan.token,offset:nextOffset});
    if(!page){
     moreBtn.remove();
     resultBox.append(el('p','error','扫描计划已过期，请点击“重新扫描”获取最新文件清单。'));
     return;
    }
    const extraList=el('div','cleanup-list');
    for(const item of page.items||[]){
     const row=el('div','cleanup-item');
     const pEl=el('span','',item.name);pEl.title=item.name;
     row.append(pEl,el('span','',formatMiB(item.size)));
     extraList.append(row);
    }
    moreBtn.before(extraList);
    nextOffset+=(page.items||[]).length;
    const left=Math.max(0,(page.total||0)-nextOffset);
    if(left>0){moreBtn.disabled=false;set(moreBtn,`继续加载路径（还有 ${left} 项）`);}
    else moreBtn.remove();
   };
   resultBox.append(moreBtn);
  }
  if(plan.count===0){
   resultBox.append(el('p','note','当前没有可清理的临时文件。'));
  }

  const actions=el('div','cleanup-actions');
  if(plan.count>0){
   const confirmBtn=makeHoldConfirmButton({
    label:`永久删除 ${plan.count} 个文件 · ${formatMiB(plan.bytes)}`,
    holdingLabel:'继续按住确认永久删除…',
    holdHint:'按住 0.8s 确认删除',
    onConfirm:async()=>{
     set(resultBox,'正在后台执行清理…');
     const started=await call('cleanup_execute_start',{token:plan.token});
     if(!started){
      resultBox.replaceChildren(el('p','error','扫描计划已失效或无法启动清理，请重新扫描后再确认。'));
      const retryBar=el('div','cleanup-actions');
      const retryBtn=el('button','pill primary-pill','重新扫描');retryBtn.type='button';retryBtn.onclick=runScanPreview;
      const cancelBtn=el('button','pill','取消');cancelBtn.type='button';cancelBtn.onclick=()=>$('#modal').close();
      retryBar.append(retryBtn,cancelBtn);resultBox.append(retryBar);
      return;
     }
     pollStatus(started);
    }
   });
   actions.append(confirmBtn);
  }
  const rescanBtn=el('button','pill','重新扫描');rescanBtn.type='button';rescanBtn.onclick=runScanPreview;
  const closeBtn=el('button','pill','取消');closeBtn.type='button';closeBtn.onclick=()=>$('#modal').close();
  actions.append(rescanBtn,closeBtn);
  resultBox.append(actions);
 }

 function showConfirm(){
  const actions=el('div','cleanup-actions');
  const scanBtn=el('button','pill primary-pill','扫描可清理文件');scanBtn.type='button';
  const cancelBtn=el('button','pill','取消');cancelBtn.type='button';
  scanBtn.onclick=()=>{
   scanBtn.disabled=true;
   runScanPreview();
  };
  cancelBtn.onclick=()=>$('#modal').close();
  actions.append(scanBtn,cancelBtn);
  resultBox.replaceChildren(actions);
 }

 const current=await call('cleanup_status');
 if(current&&current.state==='running')pollStatus(current);
 else showConfirm();
}

$('#cleanup').onclick=showCleanup;
$('#mini-cleanup').onclick=showCleanup;
$('#settings').onclick=showSettings;
$('#close').onclick=()=>call('hide');
$('#refresh').onclick=()=>{
 manualRefreshPending=true;
 const refBtn=$('#refresh');
 clearTimeout(refreshDoneTimer);
 refBtn.classList.remove('done');
 if(!refBtn.querySelector('svg path[d^="M13 6"]'))refBtn.replaceChildren(svg('refresh'));
 call('refresh').then(()=>poll());
};
$('#pin-float').onclick=()=>{
 const target=windowMode==='float'?'main':'float';
 applyModeUI(target,false);
 if(target==='float')applyShadeUI(true);
 call('set_mode',{mode:target});
};
$('#shade-toggle')?.addEventListener('click',()=>{
 if(windowMode!=='float')return;
 const next=!floatShaded;
 applyShadeUI(next);
 call('set_shade',{shaded:next});
});
$('#drag').addEventListener('dblclick',e=>{
 if(windowMode!=='float'||e.target.closest('button'))return;
 const next=!floatShaded;
 applyShadeUI(next);
 call('set_shade',{shaded:next});
});
for(const btn of document.querySelectorAll('.kpi-btn[data-kpi]')){
 btn.addEventListener('click',()=>jumpToKpi(btn.dataset.kpi));
}
$('#open-main').onclick=()=>{
 applyModeUI('main',false);
 call('set_mode',{mode:'main'});
};
$('#quit-app').onclick=()=>call('quit');
function buildStatusModalContent(){
 const box=el('div','health-modal');
 const health=Array.isArray(state?.sources_health)?state.sources_health:[];
 const stateMeta={
  ok:{label:'正常',tone:'ok'},
  warn:{label:'部分异常',tone:'warn'},
  stale:{label:'已过期',tone:'warn'},
  error:{label:'异常',tone:'danger'},
  loading:{label:'查询中',tone:'info'},
  pending:{label:'待更新',tone:'muted'}
 };
 if(health.length){
  const list=el('div','health-list');
  for(const item of health){
   const row=el('div','health-row');
   const top=el('div','health-row-top');
   const meta=stateMeta[item.state]||stateMeta.pending;
   const pill=el('span','health-pill',item.refreshing?'刷新中…':meta.label);
   pill.dataset.tone=item.refreshing?'info':meta.tone;
   const ageText=Number.isFinite(item.updated_ts)?formatRelAge(item.updated_ts):(item.updated||'尚未成功');
   const age=el('span','health-age',ageText);
   if(Number.isFinite(item.updated_ts)){
    age.dataset.freshTs=String(item.updated_ts);
    age.title='上次成功于 '+(item.updated||new Date(item.updated_ts*1000).toLocaleTimeString('zh-CN',{hour12:false}));
   }
   const btn=el('button','mini-btn','刷新');btn.type='button';
   btn.disabled=Boolean(item.refreshing);
   btn.onclick=()=>refreshSource(item.key,item.label);
   top.append(el('span','health-name',item.label),pill,el('span','spacer'),age,btn);
   row.append(top);
   if(item.detail){
    row.append(el('p','health-detail',item.detail));
   }else if(item.state==='stale'){
    row.append(el('p','health-detail','超过正常刷新间隔，可点击右侧按钮单独刷新。'));
   }
   list.append(row);
  }
  box.append(list);
 }else{
  for(const [key,value]of Object.entries(state?.errors||{}))box.append(el('p','error',key+' · '+value));
  if(!box.children.length)box.append(el('p','note','各来源独立刷新。Tokens 来自本机记录，SSH 由独立采集器更新。'));
 }
 const foot=el('div','form-actions');
 foot.append(el('span','note','各项独立刷新，单个失败不影响其余数据。'),el('span','spacer'));
 const allBtn=el('button','pill primary-pill','全部刷新');allBtn.type='button';
 allBtn.onclick=async()=>{const res=await call('refresh');if(res){toast('已发起全部数据源刷新','info');poll();}};
 foot.append(allBtn);
 box.append(foot);
 return box;
}
function renderStatusModalBody(){$('#modal-body').replaceChildren(buildStatusModalContent());}
$('#status').onclick=()=>{
 last.modal_status=JSON.stringify({h:state?.sources_health,e:state?.errors,r:state?.refreshing});
 modal('数据源刷新状态',buildStatusModalContent(),'status');
};

function nativeGesture(e,edge=null){
 if(windowMode==='popover')return;
 const message={event:{type:'agentglass-gesture'},nodeId:'__agentglass_native_gesture_v1__',edge,x:e.clientX,y:e.clientY,at:Date.now()};
 if(window.chrome?.webview)window.chrome.webview.postMessage(['pywebviewEventHandler',JSON.stringify(message),'']);
 else call(edge?'resize':'drag',edge?{edge,x:e.clientX,y:e.clientY}:{x:e.clientX,y:e.clientY});
}
$('#drag').addEventListener('mousedown',e=>{if(e.button===0&&!e.target.closest('button')){if(windowMode==='float'&&e.detail>=2)return;e.preventDefault();nativeGesture(e);}});
for(const edge of document.querySelectorAll('.edge'))edge.addEventListener('mousedown',e=>{if(e.button===0){e.preventDefault();nativeGesture(e,edge.dataset.edge);}});
document.addEventListener('mousedown',e=>{
 if(!$('#picker').hidden&&!e.target.closest('#picker')&&e.target!==pickerButton)closePicker(false);
 if(!$('#wang-bubble')?.hidden&&!e.target.closest('#wang-bubble')&&!e.target.closest('#wang-mascot'))closeWangBubble();
});
document.addEventListener('keydown',e=>{
 if(e.key==='Escape'){
  if(!$('#wang-bubble')?.hidden){closeWangBubble();e.preventDefault();}
  else if(!$('#picker').hidden){closePicker();e.preventDefault();}
  else if($('#modal').open){$('#modal').close();e.preventDefault();}
  else if(windowMode==='float'&&!floatShaded){collapseToFloatBall();e.preventDefault();}
  else if(windowMode==='popover'){call('hide');e.preventDefault();}
  return;
 }
 if(e.repeat||e.isComposing||e.ctrlKey||e.altKey||e.metaKey||e.shiftKey||$('#modal').open||!$('#picker').hidden||(e.target instanceof Element&&e.target.closest('input,textarea,select,[contenteditable]')))return;
 const idx=/^[1-9]$/.test(e.key)?Number(e.key)-1:-1;
 const flashKbd=()=>{document.documentElement.dataset.kbd='1';requestAnimationFrame(()=>requestAnimationFrame(()=>{delete document.documentElement.dataset.kbd;}));};
 if(idx>=0&&windowMode!=='popover'&&definitions[idx]){flashKbd();sections[definitions[idx][0]].head.click();e.preventDefault();}
 else if(idx===3&&windowMode==='main'){flashKbd();trendCard.head.click();e.preventDefault();}
 else if(idx===4&&windowMode==='main'){flashKbd();heatmapCard.head.click();e.preventDefault();}
 else if(idx>=0&&windowMode==='popover'&&idx<4){
  const tabs=$('#pop-tabs')?.querySelectorAll('.pop-tab');
  if(tabs?.[idx]){flashKbd();tabs[idx].click();e.preventDefault();}
 }
 else if(e.key.toLowerCase()==='r'){$('#refresh').click();e.preventDefault();}
 else if(e.key.toLowerCase()==='f'){$('#pin-float').click();e.preventDefault();}
});

async function poll(){
 if(polling||!window.pywebview?.api)return;
 polling=true;
 try{render(await window.pywebview.api.snapshot());}
 catch(error){disconnected=true;document.body.classList.add('disconnected');set($('#footer'),'后台连接中断 · 上次数据');$('.status-dot').style.background='var(--amber)';}
 finally{polling=false;}
}
function syncPolling(){
 const active=hostVisible&&!document.hidden;
 document.documentElement.dataset.visible=String(active);
 if(active){
  if(!pollTimer){poll();pollTimer=setInterval(poll,1000);}
 }else if(pollTimer){
  clearInterval(pollTimer);pollTimer=null;
 }
}
/* Liquid Glass: SDF edge-refraction SVG filters (baked once) + cursor specular light + gel pull */
function createSdfRefractionMap(width,height,radius,strength){
 const w=Math.max(8,Math.round(width)),h=Math.max(8,Math.round(height));
 const canvas=document.createElement('canvas');canvas.width=w;canvas.height=h;
 const ctx=canvas.getContext('2d');if(!ctx)return null;
 const hx=w/2,hy=h/2,minHalf=Math.min(hx,hy),r=Math.min(radius,minHalf);
 const offsets=new Float32Array(w*h*2);let max=0;
 const smoothstep=(a,b,x)=>{const t=Math.min(Math.max((x-a)/(b-a),0),1);return t*t*(3-2*t);};
 for(let y=0;y<h;y++){
  for(let x=0;x<w;x++){
   const px=x+0.5-hx,py=y+0.5-hy;
   const dx=Math.abs(px)-(hx-r),dy=Math.abs(py)-(hy-r);
   const d=Math.hypot(Math.max(dx,0),Math.max(dy,0))+Math.min(Math.max(dx,dy),0)-r;
   const ratio=Math.min(Math.max(1-Math.abs(d)/minHalf,0),1);
   const len=Math.max(Math.hypot(px,py),0.0001);
   const k=strength*Math.pow(ratio,8)*smoothstep(1.5,-0.5,d);
   const ox=(-px/len)*k*w,oy=(-py/len)*k*h;
   const idx=(y*w+x)*2;
   offsets[idx]=ox;offsets[idx+1]=oy;
   const m=Math.max(Math.abs(ox),Math.abs(oy));
   if(m>max)max=m;
  }
 }
 const scale=Math.max(max*2,1),img=ctx.createImageData(w,h),data=img.data;
 for(let i=0;i<w*h;i++){
  data[i*4]=Math.round((offsets[i*2]/scale+0.5)*255);
  data[i*4+1]=Math.round((offsets[i*2+1]/scale+0.5)*255);
  data[i*4+2]=128;data[i*4+3]=255;
 }
 ctx.putImageData(img,0,0);
 return {href:canvas.toDataURL(),scale};
}
function initLiquidGlass(){
 if(document.getElementById('lg-defs'))return;
 const ns='http://www.w3.org/2000/svg';
 const svgEl=document.createElementNS(ns,'svg');
 svgEl.id='lg-defs';svgEl.setAttribute('aria-hidden','true');
 svgEl.style.cssText='position:fixed;width:0;height:0;pointer-events:none;overflow:hidden';
 const defs=document.createElementNS(ns,'defs');
 const presets=[
  ['lg-refract-pill',120,38,19,0.14],
  ['lg-refract-pop',180,120,16,0.085],
  ['lg-refract-modal',220,160,18,0.055]
 ];
 for(const [id,w,h,r,strength]of presets){
  const map=createSdfRefractionMap(w,h,r,strength);if(!map)continue;
  const f=document.createElementNS(ns,'filter');
  f.id=id;f.setAttribute('x','0%');f.setAttribute('y','0%');f.setAttribute('width','100%');f.setAttribute('height','100%');
  f.setAttribute('color-interpolation-filters','sRGB');
  const feImg=document.createElementNS(ns,'feImage');
  feImg.setAttribute('href',map.href);feImg.setAttribute('x','0');feImg.setAttribute('y','0');
  feImg.setAttribute('width','100%');feImg.setAttribute('height','100%');
  feImg.setAttribute('preserveAspectRatio','none');feImg.setAttribute('result','map');
  const feDisp=document.createElementNS(ns,'feDisplacementMap');
  feDisp.setAttribute('in','SourceGraphic');feDisp.setAttribute('in2','map');
  feDisp.setAttribute('scale',String(Math.min(18,Math.round(map.scale*0.42))));
  feDisp.setAttribute('xChannelSelector','R');feDisp.setAttribute('yChannelSelector','G');
  f.append(feImg,feDisp);defs.append(f);
 }
 svgEl.append(defs);document.body.append(svgEl);

 const reduced=()=>window.matchMedia('(prefers-reduced-motion: reduce)').matches;
 let sheenRaf=0,lastEvent=null,activeSheen=null;
 const sheenSel='.kpi-btn,.float-pill,.pill.primary-pill,.section-head,.dialog-head,.pop-tab';
 document.addEventListener('pointermove',e=>{
  if(!hostVisible||document.hidden||reduced()||document.documentElement.dataset.glass==='solid')return;
  lastEvent=e;
  if(sheenRaf)return;
  sheenRaf=requestAnimationFrame(()=>{
   sheenRaf=0;
   const ev=lastEvent;if(!ev)return;
   const target=ev.target instanceof Element?ev.target.closest(sheenSel):null;
   if(activeSheen&&activeSheen!==target){activeSheen.classList.remove('lg-lit');activeSheen=null;}
   if(!target)return;
   const rect=target.getBoundingClientRect();
   if(rect.width<=0||rect.height<=0)return;
   const gx=Math.max(0,Math.min(100,((ev.clientX-rect.left)/rect.width)*100));
   const gy=Math.max(0,Math.min(100,((ev.clientY-rect.top)/rect.height)*100));
   target.style.setProperty('--gx',gx.toFixed(1)+'%');
   target.style.setProperty('--gy',gy.toFixed(1)+'%');
   if(activeSheen!==target){target.classList.add('lg-lit');activeSheen=target;}
  });
 },{passive:true});
 document.addEventListener('pointerleave',()=>{
  if(activeSheen){activeSheen.classList.remove('lg-lit');activeSheen=null;}
 });

 /* Elastic gel-pull on interactive glass pills */
 const pullSel='.float-pill,.pill.primary-pill,.kpi-btn';
 document.addEventListener('pointerdown',e=>{
  if(e.button!==0||reduced()||document.documentElement.dataset.glass==='solid')return;
  const target=e.target instanceof Element?e.target.closest(pullSel):null;
  if(!target||target.disabled)return;
  const sx=e.clientX,sy=e.clientY;
  target.classList.add('lg-pulling');
  const onMove=ev=>{
   const dx=Math.tanh((ev.clientX-sx)/28)*2.6;
   const dy=Math.tanh((ev.clientY-sy)/28)*2.0;
   target.style.setProperty('--pull-x',dx.toFixed(2)+'px');
   target.style.setProperty('--pull-y',dy.toFixed(2)+'px');
  };
  const onUp=()=>{
   target.classList.remove('lg-pulling');
   target.style.setProperty('--pull-x','0px');
   target.style.setProperty('--pull-y','0px');
   window.removeEventListener('pointermove',onMove);
  };
  window.addEventListener('pointermove',onMove,{passive:true});
  window.addEventListener('pointerup',onUp,{once:true});
  window.addEventListener('pointercancel',onUp,{once:true});
 });
}
initLiquidGlass();

document.addEventListener('visibilitychange',syncPolling);
window.addEventListener('pywebviewready',()=>{hostVisible=true;syncPolling();});

window.workbench={get ready(){return ready;},get tokensReady(){return ready&&state?.tokens?.total!=null;},setMode(mode){applyModeUI(mode,true);},setVisible(v){hostVisible=Boolean(v);syncPolling();},setShaded(v){applyShadeUI(v);},setPlatterSide(side){setPlatterSideUI(side);},setPlatterCard(open,side){applyPlatterCardState(Boolean(open),side);},verify(){
 const saved=structuredClone(prefs),savedMode=windowMode,folds=[];
 for(const [key,item]of Object.entries(sections)){
  prefs.compact=false;prefs.expanded[key]=true;applyPrefs();const opened=item.head.getAttribute('aria-expanded')==='true';
  prefs.expanded[key]=false;applyPrefs();folds.push(opened&&item.fold.inert);
 }
 prefs.compact=true;applyPrefs();const compact=Object.values(sections).every(s=>s.fold.inert&&s.summary.textContent);
 prefs.theme='light';applyPrefs();const light=getComputedStyle(document.body).backgroundColor;
 prefs.theme='dark';applyPrefs();const dark=getComputedStyle(document.body).backgroundColor;
 prefs.style='aurora';prefs.theme='dark';applyPrefs();const auroraBg=getComputedStyle(document.body).backgroundColor;const auroraOverflow=document.documentElement.scrollWidth>innerWidth;
 prefs.style='bento';prefs.theme='light';applyPrefs();const bentoBg=getComputedStyle(document.body).backgroundColor;const bentoOverflow=document.documentElement.scrollWidth>innerWidth;
 prefs.style=saved.style||'default';prefs.theme=saved.theme||'dark';applyPrefs();
 showHistory();const historyRows=$('#modal-body').querySelectorAll('tr').length;$('#modal').close();
 const marker='<img src=x onerror=alert(1)>';
 const sampleText=el('span','',marker);const escaped=sampleText.textContent===marker&&!sampleText.querySelector('img');
 const sampleDays=Array.from({length:7},(_,i)=>({day:'2026-10-'+String(27-i).padStart(2,'0'),total:10,codex:10,workbuddy:0,opencode:0,harness:0,deepseek:0}));
 const sampleTrend=tokenTrend({days:sampleDays,complete:true}),emptyTrend=tokenTrend({days:sampleDays.map(d=>({...d,total:0,codex:0})),complete:false});
 const modelSample=tokenTrend({days:sampleDays.map((d,i)=>({...d,total:i?1:1000000,models:[{name:'A',tokens:i?1:1000000}]}))},'model');
 const modelChartOk=modelSample.querySelectorAll('.trend-column').length===7&&modelSample.querySelectorAll('.trace-usage').length===6;
 const sampleLine=latencyTrend({history:[{time:1,ms:5},{time:2,ms:null},{time:4,ms:30}],history_metric:'会话响应'});
 const trendChecks=sampleTrend.querySelectorAll('.trend-column').length===7&&sampleTrend.textContent.includes('100%')&&!emptyTrend.innerHTML.includes('NaN')&&emptyTrend.textContent.includes('已记录')&&!emptyTrend.textContent.includes('%')&&sampleLine.querySelector('path').getAttribute('d').split(' M').length===3;
 applyModeUI('popover',false);
 const popTabs=$('#pop-tabs').querySelectorAll('.pop-tab').length;
 const popRows=$('#pop-view').querySelectorAll('.pop-row').length;
 applyModeUI('float',false);
 applyShadeUI(false);
 const platterEl=$('#orbital-platter');
 platterEl?.classList.add('is-open');
 const floatPlatterOk=getComputedStyle(platterEl).display!=='none'&&document.querySelectorAll('#orb-pods .orb-pod').length===6&&Boolean($('#platter-hub svg.wang-svg'));
 platterCardKind='quotas';
 applyPlatterCardState(true,'left');
 const platterCardOk=Boolean($('#platter-card')?.getAttribute('aria-hidden')==='false'&&$('#platter-card .pcard-head'));
 closePlatterCardUI(false);
 applyShadeUI(true);
 const floatBallOk=getComputedStyle($('#float-ball-wrap')).display!=='none'&&Boolean($('#float-ball svg.wang-svg'))&&Math.round($('#float-ball').getBoundingClientRect().width)>=60;
 applyShadeUI(false);
 applyModeUI(savedMode,false);
 if(state.ssh.length){prefs.server=state.ssh[0].id;last.ssh=null;renderSSH(state.ssh);}
 const filter=serverContainer.querySelectorAll('.server').length===(state.ssh.length?1:0);
 prefs=saved;applyPrefs();last.ssh=null;renderSSH(state.ssh);
 // Verify acknowledged offline server suppresses mascot alert cleanly
 const fakeOff={id:'__verify_off__',name:'测试断线机',online:false,health:'danger',state:'连接中断'};
 const fakeData={tokens:{total:0,active_ts:{}},quotas:{},balance:{},sources_health:[],ssh:[fakeOff]};
 prefs.ackOfflineSsh=[];
 const moodBeforeAck=computeWangMood(fakeData).mood;
 prefs.ackOfflineSsh=['__verify_off__'];
 const moodAfterAck=computeWangMood(fakeData).mood;
 prefs.ackOfflineSsh=saved.ackOfflineSsh||[];
 const ackOfflineOk=(moodBeforeAck==='alert'&&moodAfterAck==='chill');
 const sampleDiskGrid=makeDiskGrid([{drive:'C:',free_text:'124 GB',total_text:'476 GB',used_percent:74,level:'ok'},{drive:'E:',free_text:'15.2 GB',total_text:'2.00 TB',used_percent:96,level:'danger'}]);
 const diskUiOk=Boolean(sampleDiskGrid&&sampleDiskGrid.querySelectorAll('.disk-item').length===2&&sampleDiskGrid.querySelectorAll('.res-bar span').length===2);
 const wangRect=$('#wang-mascot')?.getBoundingClientRect();
 return {ready,mode:windowMode,section_count:Object.keys(sections).length,fold_roundtrip:folds.every(Boolean),compact_summaries:Boolean(compact),
  mode_roundtrip:popTabs===4&&popRows>0&&floatPlatterOk&&floatBallOk,
  theme_distinct:light!==dark,style_distinct:auroraBg!==bentoBg&&!auroraOverflow&&!bentoOverflow,text_escaped:escaped,trend_checks:trendChecks,model_trend_checks:modelChartOk,server_filter:filter,history_rows:historyRows,
  server_count:state?.ssh.length||0,tokens_loaded:state?.tokens.total!=null,
  font:Boolean(getComputedStyle(document.body).fontFamily),horizontal_overflow:document.documentElement.scrollWidth>innerWidth,
  hm_roving_tab_stops:document.querySelectorAll('.hm-grid button.hm-cell[tabindex="0"]').length,
  shade_chip_count:document.querySelectorAll('#shade-strip .shade-chip').length,
  wang_mascot:Boolean($('#wang-mascot svg.wang-svg')),
  wang_mascot_size:wangRect?Math.round(wangRect.width):0,
  float_ball:floatBallOk,
  orbital_platter:floatPlatterOk,
  orbital_pods:document.querySelectorAll('#orb-pods .orb-pod').length,
  platter_card:platterCardOk,
  ack_offline_ssh:ackOfflineOk,
  disk_ui:diskUiOk,
  liquid_filters:document.querySelectorAll('#lg-defs filter').length,theme:prefs.theme,viewport:{width:innerWidth,height:innerHeight,dpr:devicePixelRatio},errors:Object.keys(state?.errors||{})};
}};
