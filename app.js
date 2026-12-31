/* 无第三方依赖。页面数据使用 localStorage，离线资源由 sw.js 缓存。 */
'use strict';
const KEY = 'quit_smoking_state_v2';
const $ = id => document.getElementById(id);
const pad = n => String(n).padStart(2, '0');
function dateKey(ts = Date.now()) { const d = new Date(ts); return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`; }
function timeStr(ts) { const d = new Date(ts); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; }
function uid() { return typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `r_${Date.now()}_${Math.random().toString(36).slice(2)}`; }
function blank() { return {version:2, goal:5, records:[], zeroDays:[]}; }
function clone(v) { return JSON.parse(JSON.stringify(v)); }
function validDay(k) { if(typeof k !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(k)) return false; const d = new Date(`${k}T12:00:00`); return Number.isFinite(d.getTime()) && dateKey(d.getTime()) === k && k <= dateKey(); }
function normalize(raw) {
  if(!raw || raw.version !== 2 || !Number.isInteger(raw.goal) || raw.goal < 0 || raw.goal > 100 || !Array.isArray(raw.records) || !Array.isArray(raw.zeroDays)) throw Error('备份格式或目标无效');
  if(raw.records.length > 100000 || raw.zeroDays.length > 40000) throw Error('记录数量超过导入限制');
  const used = new Set();
  const records = raw.records.map(r => {
    if(!r || !Number.isSafeInteger(r.ts) || r.ts < 0 || r.ts > Date.now() || !Number.isFinite(new Date(r.ts).getTime())) throw Error('记录包含无效或未来时间');
    let id = typeof r.id === 'string' && /^[a-zA-Z0-9_-]{1,100}$/.test(r.id) ? r.id : uid();
    if(used.has(id)) id = uid(); used.add(id); return {id, ts:r.ts};
  }).sort((a,b) => b.ts-a.ts);
  if(!raw.zeroDays.every(validDay)) throw Error('未吸烟确认日期无效');
  const smokingDays = new Set(records.map(r => dateKey(r.ts)));
  return {version:2, goal:raw.goal, records, zeroDays:[...new Set(raw.zeroDays)].filter(k => !smokingDays.has(k)).sort()};
}
let state = blank(), demo = null, currentTab = 'record', exportRange = '7', toastTimer, lastTap = 0, lastDay = dateKey(), loadBlocked = false;
function active() { return demo || state; }
function showToast(text) { $('toast').textContent = text; $('toast').hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => { $('toast').hidden = true; }, 3000); }
function notice(text) { $('system-message').textContent=text; $('system-message').hidden=!text; }
function loadState() {
  try {
    const raw = localStorage.getItem(KEY);
    if(raw) state = normalize(JSON.parse(raw));
    else {
      const legacy = JSON.parse(localStorage.getItem('quit_smoking_records_v1') || '[]');
      const goal = Number(localStorage.getItem('quit_smoking_goal_v1') ?? 5);
      const cleaned = Array.isArray(legacy) ? legacy.filter(r => r && Number.isSafeInteger(r.ts) && r.ts >= 0 && r.ts <= Date.now()) : [];
      state = normalize({version:2, goal:Number.isInteger(goal) ? Math.max(0,Math.min(100,goal)) : 5, records:cleaned,zeroDays:[]});
    }
  } catch(e) { loadBlocked=true; notice('无法安全读取原数据，已暂停写入以避免覆盖。请先保留原环境数据；可导入有效 JSON 备份以恢复。'); }
}
// 先写入磁盘，再替换内存；保存失败绝不显示“已保存”。演示数据只在内存中变更。
function commit(next, allowRecovery = false) {
  if(demo) { demo = next; renderAll(); return true; }
  if(loadBlocked && !allowRecovery) { showToast('原数据读取异常，暂不能保存'); return false; }
  try { localStorage.setItem(KEY, JSON.stringify(next)); state=next; loadBlocked=false; notice(''); renderAll(); return true; }
  catch(e) { notice('本地保存失败。请检查浏览器隐私设置或存储空间；本次更改未保存。'); showToast('保存失败，本次更改未生效'); return false; }
}
function dayMap(s = active()) { const map = new Map(s.zeroDays.map(k=>[k,[]])); for(const r of s.records) { const k=dateKey(r.ts); if(!map.has(k)) map.set(k,[]); map.get(k).push(r); } return map; }
function todayRecords() { return active().records.filter(r=>dateKey(r.ts)===dateKey()); }
function duration(ms) { const m=Math.floor(Math.max(0,ms)/60000), d=Math.floor(m/1440), h=Math.floor(m%1440/60); return d ? `${d}天${h}小时` : h ? `${h}小时${m%60}分` : m ? `${m}分钟` : '不足一分钟'; }
function longestGap(s, now = Date.now()) { const a=[...s.records].sort((x,y)=>x.ts-y.ts); if(!a.length) return null; let longest=Math.max(0,now-a[a.length-1].ts); for(let i=1;i<a.length;i++) longest=Math.max(longest,a[i].ts-a[i-1].ts); return longest; }
function recordSmoke() {
  const now=Date.now(); if(now-lastTap<800) return; lastTap=now;
  const next=clone(active()); next.records.unshift({id:uid(),ts:now}); next.records.sort((a,b)=>b.ts-a.ts); next.zeroDays=next.zeroDays.filter(k=>k!==dateKey(now));
  if(commit(next)) { const n=todayRecords().length; showToast(demo ? '演示记录已添加（未保存）' : n>next.goal ? '已保存；今日超过目标，请尝试延缓下一支' : `已保存一支 · ${timeStr(now)}`); $('today-count').classList.remove('pop'); void $('today-count').offsetWidth; $('today-count').classList.add('pop'); }
}
function deleteRecord(id) { const next=clone(active()); next.records=next.records.filter(r=>r.id!==id); if(commit(next)) showToast('记录已删除；不会自动确认该日未吸烟'); }
function undoLastSmoke() { const r=todayRecords()[0]; if(r) deleteRecord(r.id); }
function confirmZero() { if(todayRecords().length) return showToast('今日已有吸烟记录，不能确认零吸烟'); const next=clone(active()); if(!next.zeroDays.includes(dateKey())) next.zeroDays.push(dateKey()); if(commit(next)) showToast('已确认今天截至目前未吸烟'); }
function updateTimer() { const r=active().records[0]; $('since-last-timer').textContent = r ? duration(Date.now()-r.ts) : '暂无记录'; }
function renderRecordView() {
  const s=active(), list=todayRecords(), n=list.length, confirmed=s.zeroDays.includes(dateKey());
  $('today-count').textContent=n; $('timeline-count').textContent=`共 ${n} 条`;
  document.querySelector('.hero').dataset.status=n>s.goal ? 'over' : n===s.goal && s.goal>0 ? 'limit' : 'normal';
  $('status-badge').textContent=n>s.goal ? `超过目标 ${n-s.goal} 支` : n===s.goal && s.goal>0 ? '已到今日上限' : n ? '未超过当前目标' : confirmed ? '已确认截至目前未吸烟' : '今天尚未确认';
  $('goal-progress').value=s.goal===0 ? (n ? 100 : 0) : Math.min(100,n/s.goal*100);
  $('goal-remaining').textContent=n>s.goal ? '尝试延缓下一支' : s.goal===0 ? '今日目标：不吸烟' : `距控制上限 ${s.goal-n} 支`;
  $('btn-undo').disabled=!n; $('btn-zero').disabled=!!n || confirmed;
  const el=$('today-timeline'); el.replaceChildren();
  if(!n) { const p=document.createElement('p'); p.className='empty'; p.textContent=confirmed ? '已主动确认；之后如有吸烟，请继续如实记录。' : '今天没有记录；这还不能证明今天未吸烟。'; el.append(p); }
  for(let i=0;i<list.length;i++) {
    const r=list[i], row=document.createElement('div'); row.className='timeline-item';
    // 仅插入自产的数字和时间，不把来自存储或备份的 id 拼到 HTML/onclick 中。
    row.innerHTML=`<div class="timeline-info"><span class="seq">${n-i}</span><div><strong>${timeStr(r.ts)}</strong><p class="small muted">今日第 ${n-i} 支</p></div></div>`;
    const b=document.createElement('button'); b.className='delete'; b.type='button'; b.textContent='×'; b.setAttribute('aria-label',`删除 ${timeStr(r.ts)} 的记录`); b.addEventListener('click',()=>deleteRecord(r.id)); row.append(b); el.append(row);
  } updateTimer();
}
function recentDays(count) { const out=[]; for(let i=count-1;i>=0;i--) { const d=new Date(); d.setHours(12,0,0,0); d.setDate(d.getDate()-i); out.push(dateKey(d.getTime())); } return out; }
function renderTrendsView() {
  const s=active(), map=dayMap(s); $('stat-days').textContent=map.size; $('stat-avg').textContent=map.size ? (s.records.length/map.size).toFixed(1) : '—'; const gap=longestGap(s); $('stat-longest').textContent=gap===null ? '—' : duration(gap);
  const keys=recentDays(7), max=Math.max(5,s.goal+2,...keys.map(k=>map.get(k)?.length||0)), base=151, height=124, col=46, goalY=base-s.goal/max*height;
  const bars=keys.map((k,i)=>{ const known=map.has(k), n=map.get(k)?.length||0, h=known && n ? Math.max(6,n/max*height) : 3, x=10+i*col, label=i===6?'今天':`${Number(k.slice(5,7))}/${Number(k.slice(8))}`; return `<g><rect x="${x}" y="${base-h}" width="24" height="${h}" rx="4" fill="${!known?'#e2e8f0':n>s.goal?'#fb7185':'#10b981'}"/><text x="${x+12}" y="${base-h-7}" text-anchor="middle" font-size="11" fill="#334155">${known?n:'?'}</text><text x="${x+12}" y="175" text-anchor="middle" font-size="10" fill="#64748b">${label}</text></g>`; }).join('');
  $('chart-container').innerHTML=`<svg viewBox="0 0 322 185" role="img" aria-label="近七天吸烟记录柱状图"><title>近七天记录：${keys.map(k=>`${k}，${map.has(k)?map.get(k).length+'支':'缺少数据'}`).join('；')}</title><line x1="0" x2="322" y1="${goalY}" y2="${goalY}" stroke="#059669" stroke-dasharray="4 4"/><text x="320" y="${goalY-5}" text-anchor="end" font-size="10" fill="#047857">当前目标 ${s.goal}</text>${bars}</svg>`;
  $('backfill-date').max=dateKey(); if(!$('backfill-date').value) $('backfill-date').value=dateKey(); if(!$('backfill-time').value) $('backfill-time').value=timeStr(Date.now());
}
function addBackfillRecord(e) {
  e.preventDefault(); const day=$('backfill-date').value, time=$('backfill-time').value;
  const d=new Date(`${day}T${time}:00`), ts=d.getTime();
  if(!validDay(day) || !/^\d{2}:\d{2}$/.test(time) || !Number.isFinite(ts) || dateKey(ts)!==day || timeStr(ts)!==time) return showToast('日期时间无效或处于不存在的本地时间');
  if(ts>Date.now()) return showToast('不能补录未来时间');
  const next=clone(active()); next.records.push({id:uid(),ts}); next.records.sort((a,b)=>b.ts-a.ts); next.zeroDays=next.zeroDays.filter(k=>k!==day); if(commit(next)) showToast('历史记录已补录');
}
function generateMarkdownReport() {
  const s=active(), map=dayMap(s), cutoff=exportRange==='all' ? null : recentDays(Number(exportRange))[0];
  const keys=[...map.keys()].filter(k=>!cutoff || k>=cutoff).sort().reverse(), total=keys.reduce((n,k)=>n+map.get(k).length,0), over=keys.filter(k=>map.get(k).length>s.goal).length;
  const rows=keys.map(k=>{const a=[...map.get(k)].sort((x,y)=>x.ts-y.ts), n=a.length;return `| ${k} | ${n} | ${n>s.goal?'超过当前目标':'未超过当前目标'} | ${a.length?a.map(r=>timeStr(r.ts)).join('、'):'主动确认截至当时未吸烟'} |`;}).join('\n');
  const period=exportRange==='all'?'全部历史数据':`近 ${exportRange} 个本地自然日（含今天）`;
  const selectedCalendarDays=exportRange==='all'?null:Number(exportRange);
  return `# 戒烟记录报告${demo?'（演示数据，不是真实健康记录）':''}\n\n## 数据概览\n- 导出时间：${new Date().toISOString()}（国际标准时间）\n- 记录日期/时间显示：设备当前本地时区 ${Intl.DateTimeFormat().resolvedOptions().timeZone}\n- 统计范围：${period}\n- 有数据天数：${keys.length}\n- 缺少数据天数：${selectedCalendarDays===null?'全部范围未定义，不计算':selectedCalendarDays-keys.length}\n- 总吸烟记录：${total} 支\n- 已知日期日均：${keys.length?(total/keys.length).toFixed(2):'不计算'} 支/天\n- 当前每日控制目标：≤ ${s.goal} 支\n- 超过当前目标的有数据天数：${over}\n\n## 每日记录\n| 日期 | 吸烟记录支数 | 当前目标参考 | 本地时间/确认说明 |\n| :--- | ---: | :--- | :--- |\n${rows||'| — | — | — | 暂无数据 |'}\n\n## 统计限制\n- 无记录且未主动确认的日期属于缺少数据，不能当作零吸烟或达标。\n- 零吸烟确认只表示用户在确认时的自述；当天数据仍可能变化。\n- 日均分母仅为有记录或有确认的日期，不是全部自然日；今天尚未结束。\n- 全部日期都与当前目标比较，本工具不保存历史目标。\n- 记录间隔不能证明实际连续无烟；更改设备时区可能改变历史记录日期归属。\n- 报告不是可恢复备份，请使用完整 JSON 备份恢复。\n\n## 分析请求\n请仅依据有数据的日期分析变化，明确样本不足和缺少数据，不推断未记录日期。识别可能的高频时段，并给出三条可执行的延缓与替代行为建议。勿把未超过目标解释成安全吸烟，也勿作医疗诊断。`;
}
function renderExportView() { document.querySelectorAll('[data-range]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.range===exportRange))); const md=generateMarkdownReport(); $('markdown-preview').value=md; $('md-char-count').textContent=`${md.length} 字符`; }
function renderAll() {
  $('header-date').textContent=new Date().toLocaleDateString('zh-CN',{year:'numeric',month:'long',day:'numeric',weekday:'short'}); $('header-goal').textContent=active().goal; $('demo-banner').hidden=!demo;
  renderRecordView(); if(currentTab==='trends') renderTrendsView(); if(currentTab==='export') renderExportView();
  for(const id of ['backup-json','import-json','clear-open']) $(id).disabled=!!demo;
}
function switchTab(tab) {
  if(!['record','trends','export'].includes(tab)) return; currentTab=tab;
  for(const name of ['record','trends','export']) $('view-'+name).hidden=name!==tab;
  document.querySelectorAll('[data-tab]').forEach(b=>{if(b.dataset.tab===tab)b.setAttribute('aria-current','page');else b.removeAttribute('aria-current');});
  $('header-title').textContent={record:'今日记录',trends:'趋势与统计',export:'导出与备份'}[tab]; renderAll(); window.scrollTo({top:0,behavior:'auto'});
}
async function copyMarkdown() {
  const text=generateMarkdownReport();
  try { if(!navigator.clipboard?.writeText) throw Error(); await navigator.clipboard.writeText(text); showToast('报告已复制'); }
  catch(e) { const t=$('markdown-preview');t.focus();t.select();t.setSelectionRange(0,t.value.length);try { if(document.execCommand('copy')) return showToast('报告已复制'); } catch(_) {} showToast('自动复制不可用，请在预览框长按全选复制'); }
}
function downloadText(text,name,type) {
  const blob=new Blob([text],{type}), url=URL.createObjectURL(blob), a=document.createElement('a');a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);showToast('已请求下载；若出现预览，请用分享保存到“文件”');
}
async function shareMarkdown() {
  const text=generateMarkdownReport(), file=new File([text],`戒烟记录_${dateKey()}.md`,{type:'text/markdown'});
  try { if(navigator.canShare?.({files:[file]})) await navigator.share({files:[file],title:'戒烟记录'}); else if(navigator.share) await navigator.share({title:'戒烟记录',text}); else downloadText(text,file.name,'text/markdown;charset=utf-8'); }
  catch(e) { if(e.name!=='AbortError') { showToast('分享不可用，尝试下载'); downloadText(text,file.name,'text/markdown;charset=utf-8'); } }
}
function backupJSON() { if(demo) return showToast('请先退出演示'); if(loadBlocked) return showToast('原数据读取异常，不能导出完整原始备份'); downloadText(JSON.stringify({...state,exportedAt:new Date().toISOString()},null,2),`戒烟记录备份_${dateKey()}.json`,'application/json'); }
async function importJSON(e) {
  const file=e.target.files[0]; e.target.value=''; if(!file || demo)return;
  try { if(file.size>12*1024*1024)throw Error('备份不能超过十二兆字节'); const next=normalize(JSON.parse(await file.text())); if(!window.confirm(`将用备份中的 ${next.records.length} 条记录替换当前全部记录和目标。请先备份当前数据。是否继续？`)) return; if(commit(next,true))showToast('备份已恢复'); }
  catch(err) { showToast('导入失败：'+(err instanceof SyntaxError?'文件不是有效 JSON':err.message)); }
}
function startDemo() { if(demo)return; demo=blank(); const counts=[6,5,7,4,3,4,2];recentDays(7).forEach((k,i)=>{for(let j=0;j<counts[i];j++){const ts=new Date(`${k}T${pad(8+j*2)}:00:00`).getTime();if(ts<=Date.now())demo.records.push({id:uid(),ts});}});demo.records.sort((a,b)=>b.ts-a.ts);renderAll();showToast('示例仅在内存中，刷新或退出即消失'); }
function openGoalModal() { $('goal-input').value=active().goal;$('goal-modal').showModal(); }
function saveGoal(e) { e.preventDefault();const n=Number($('goal-input').value);if(!Number.isInteger(n)||n<0||n>100)return showToast('请输入零到100的整数');const next=clone(active());next.goal=n;if(commit(next)){$('goal-modal').close();showToast('当前目标已更新');} }
function adjustGoalInput(delta) { const v=Number($('goal-input').value);$('goal-input').value=Math.max(0,Math.min(100,(Number.isFinite(v)?Math.trunc(v):0)+delta)); }
function refreshClock() { if(document.hidden)return; const today=dateKey();if(lastDay!==today){lastDay=today;$('backfill-date').value='';$('backfill-time').value='';}renderAll(); }
function setup() {
  loadState();renderAll();
  $('btn-add-smoke').addEventListener('click',recordSmoke);$('btn-undo').addEventListener('click',undoLastSmoke);$('btn-zero').addEventListener('click',confirmZero);
  $('goal-open').addEventListener('click',openGoalModal);$('goal-edit').addEventListener('click',openGoalModal);$('goal-form').addEventListener('submit',saveGoal);
  $('goal-minus').addEventListener('click',()=>adjustGoalInput(-1));$('goal-plus').addEventListener('click',()=>adjustGoalInput(1));$('backfill-form').addEventListener('submit',addBackfillRecord);
  document.querySelectorAll('[data-close]').forEach(b=>b.addEventListener('click',()=>$(b.dataset.close).close()));
  document.querySelectorAll('[data-tab]').forEach(b=>b.addEventListener('click',()=>switchTab(b.dataset.tab)));
  document.querySelectorAll('[data-range]').forEach(b=>b.addEventListener('click',()=>{exportRange=b.dataset.range;renderExportView();}));
  $('copy-md').addEventListener('click',copyMarkdown);$('share-md').addEventListener('click',shareMarkdown);$('download-md').addEventListener('click',()=>downloadText(generateMarkdownReport(),`戒烟记录_${dateKey()}.md`,'text/markdown;charset=utf-8'));
  $('backup-json').addEventListener('click',backupJSON);$('import-json').addEventListener('change',importJSON);$('demo-start').addEventListener('click',startDemo);$('demo-exit').addEventListener('click',()=>{demo=null;renderAll();showToast('已回到真实数据');});
  $('clear-open').addEventListener('click',()=>{if(!demo)$('clear-modal').showModal();});$('clear-confirm').addEventListener('click',()=>{const next=clone(state);next.records=[];next.zeroDays=[];if(commit(next)){$('clear-modal').close();showToast('记录已清空，当前目标保留');}});
  setInterval(refreshClock,15000);document.addEventListener('visibilitychange',()=>{if(!document.hidden)refreshClock();});window.addEventListener('pageshow',refreshClock);
  window.addEventListener('storage',e=>{if(e.key!==KEY)return;try{state=e.newValue?normalize(JSON.parse(e.newValue)):blank();loadBlocked=false;renderAll();showToast('已同步同一浏览器环境中的更改');}catch(_){notice('另一窗口的数据无法读取，请勿继续写入');loadBlocked=true;}});
  if('serviceWorker' in navigator && window.isSecureContext) navigator.serviceWorker.register('./sw.js').then(()=>navigator.serviceWorker.ready).then(()=>{if(!sessionStorage.getItem('offline-ready')){sessionStorage.setItem('offline-ready','yes');showToast('离线资源已准备；可用飞行模式验证');}}).catch(()=>notice('离线资源未准备成功；联网功能仍可使用，请联网重新打开。'));
  else notice('当前打开方式不支持离线安装，请通过 HTTPS 网站地址访问。');
}
window.addEventListener('DOMContentLoaded',setup);
