import { getLocale, t } from './i18n.js';
import { weeklyEntries, reviewRange, reviewLabels } from './weekly-tracking.js';
import { taskTrackingFields, bindTrackingControls } from './task-controls.js';
import { isValidDate } from './model.js';
import { bindQuickReport } from './quick-report.js';

const categories = Object.keys(reviewLabels);
const periods = {week: ['本週','This week'], lastWeek: ['上週','Last week'], month: ['本月','This month'], all: ['全部期間','All dates'], custom: ['自訂日期','Custom dates']};
const safe = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

export function trackingState(saved = {}) {
  return {
    period: Object.hasOwn(periods, saved?.period) ? saved.period : 'week',
    from: isValidDate(saved?.from) ? saved.from : '',
    to: isValidDate(saved?.to) ? saved.to : '',
    category:categories.includes(saved?.category) ? saved.category : 'all',
    projectId:typeof saved?.projectId === 'string' ? saved.projectId : '',
    taskId:typeof saved?.taskId === 'string' ? saved.taskId : '',
  };
}

function formatRange(range) {
  if (!range.from) return t('任務與歷次回報','Tasks and report history');
  const fmt = new Intl.DateTimeFormat(getLocale(), {year:'numeric',month:'short',day:'numeric'});
  return fmt.formatRange(new Date(range.from+'T12:00:00'), new Date(range.to+'T12:00:00'));
}

export function trackingRows(entries, taskId, labels = reviewLabels) {
  return entries.map(({project,phase,projectName,task,title:label,status,progress,end,reasons,lastReport,reports}) => {
    const title=safe(label || t('未命名任務','Untitled task'));
    const flags=reasons.map(key=>`<span class="review-reason" data-kind="${key}">${t(...labels[key])}</span>`).join('');
    const baseline=reports[0]?.before;
    const delta=typeof baseline==='number' && progress!==null ? Number((progress-baseline).toFixed(2)) : 0;
    const movement=delta ? `<small>${delta>0?'+':''}${delta} ${t('百分點','pp')}</small>` : '';
    const percent=progress===null?'—':progress+'%';
    return `<button type="button" class="weekly-row" data-weekly-project="${project}" data-weekly-phase="${phase}" ${taskId===task.id?'aria-current="true"':''}>
      <span class="review-task"><strong class="weekly-name">${title}</strong><span class="review-task-detail"><small class="weekly-project">${safe(projectName || t('未命名專案','Untitled project'))}</small><span class="weekly-flags">${flags}</span></span>${lastReport?`<small class="review-last">${t('最近回報','Last report')} · ${safe(lastReport.date)}</small>`:''}</span>
      <span class="weekly-end">${end?`<time datetime="${safe(end)}">${safe(end)}</time>`:t('結束未定','Open end')}</span>
      <span class="review-status">${safe(status || t('未設定','Not set'))}</span>
      <span class="weekly-progress">${percent}${movement}<progress max="100" value="${progress??0}" aria-label="${t('完成度','Completion')}" aria-valuetext="${progress===null?t('進度未回報','Progress not reported'):percent}"></progress></span>
    </button>`;
  }).join('');
}

function reportHistory(reports) {
  if (!reports.length) return '';
  const pct = value => value == null ? '—' : value + '%';
  return `<section class="report-history"><h3>${t('期間回報紀錄','Reports in period')}</h3><ol>${reports.slice().reverse().map(r =>
    `<li><time>${safe(r.date)}</time> · ${r.kind==='confirm'?t('確認無變化','Confirmed unchanged'):`${safe(pct(r.before))} → ${safe(pct(r.progress))}`} · ${safe(r.status || '—')}${r.note?`<p>${safe(r.note)}</p>`:''}</li>`
  ).join('')}</ol></section>`;
}

function reportMarkup(entry) {
  if (!entry) return `<div class="review-prompt"><h2>${t('快速回報','Quick update')}</h2><p>${t('選擇清單中的任務即可更新狀態與完成度。','Select a task to update its status and progress.')}</p></div>`;
  return `<div class="review-form-heading"><span>${safe(entry.projectName)}</span>
    <button type="button" data-weekly-close aria-label="${t('關閉回報','Close update')}" title="${t('關閉回報','Close update')}">×</button></div>
    <h2 class="editor-selection">${safe(entry.title || t('未命名任務','Untitled task'))}</h2>
    ${entry.historical ? '' : `<form class="form" id="weekly-report-form" aria-label="${t('快速回報','Quick update')}">
      ${taskTrackingFields(entry.task,true,safe)}
      <div class="weekly-report-actions"><button type="submit" data-weekly-save>${t('儲存並前往下一項','Save and next')}</button>
      <button type="button" data-confirm-report>${t('確認無變化','Confirm unchanged')}</button>
      <button type="button" data-weekly-discard hidden>${t('捨棄修改','Discard edits')}</button></div>
    </form>`}${reportHistory(entry.reports)}`;
}

export function mountTrackingPage(page, projects, documentId, state, save, remember) {
  let queue=[], current, timer, commitProgress;
  const reviewed=new Set();
  function focus(selector){page.querySelector(selector)?.focus({preventScroll:true});}
  function render(keepForm = false) {
    const now=new Date();
    const range=reviewRange(state.period, now, state.from, state.to);
    const labels={...reviewLabels, due:state.period==='week'?reviewLabels.due:
      state.period==='month'?['本月到期','Due this month']:['到期任務','Due tasks']};
    const all=weeklyEntries(projects,'all',now,range);
    if(state.projectId&&!projects.some(p=>p.id===state.projectId))state.projectId='';
    const scoped=all.filter(e=>!state.projectId||projects[e.project].id===state.projectId);
    queue=state.category==='all'?scoped:scoped.filter(e=>e.reasons.includes(state.category));
    current=queue.find(e=>e.task.id===state.taskId) || (keepForm ? current : null);
    if(!current)state.taskId='';
    const counts=Object.fromEntries(categories.map(key=>[key,0]));
    counts.all=scoped.length;
    for(const entry of scoped)for(const reason of entry.reasons)counts[reason]++;
    const dirty=state.projectId||state.category!=='all';
    const filterBtns=categories.map(key=>`<button type="button" data-weekly-filter="${key}" aria-pressed="${state.category===key}"><span>${t(...labels[key])}</span><b>${counts[key]}</b></button>`).join('');
    const options=projects.map(p=>`<option value="${safe(p.id)}" ${state.projectId===p.id?'selected':''}>${safe(p.name||t('未命名專案','Untitled project'))}</option>`).join('');
    const listMarkup = queue.length ? trackingRows(queue,state.taskId,labels) :
      `<div class="review-empty"><p class="weekly-empty">${t('沒有符合條件的任務','No matching tasks')}</p>${dirty?`<button type="button" data-weekly-reset>${t('清除篩選','Clear filters')}</button>`:''}</div>`;
    if (keepForm) {
      page.querySelector('.review-task-list').innerHTML = listMarkup;
      for (const button of page.querySelectorAll('[data-weekly-filter]')) button.querySelector('b').textContent=counts[button.dataset.weeklyFilter];
      const panel=page.querySelector('.review-report');
      panel.querySelector('.report-history')?.remove();
      const active=all.find(entry=>entry.task.id===state.taskId);
      if(active) panel.insertAdjacentHTML('beforeend',reportHistory(active.reports));
      return;
    }
    const scroll=page.querySelector('.review-task-list')?.scrollTop||0;
    page.innerHTML=`<div class="tracking-inner"><div class="review-header"><div><h1 id="tracking-heading">${state.period==='week'?t('本週追蹤','Weekly review'):t('任務追蹤','Task tracking')}</h1><p>${formatRange(range)}</p></div>
      <div class="review-filters"><label>${t('追蹤期間','Review period')} <select id="tracking-period">${Object.entries(periods).map(([key,label])=>`<option value="${key}" ${state.period===key?'selected':''}>${t(...label)}</option>`).join('')}</select></label>
      ${state.period==='custom'?`<label>${t('回報期間從','Review from')} <input type="date" id="tracking-from" value="${range.from}"></label><label>${t('至','To')} <input type="date" id="tracking-to" value="${range.to}"></label>`:''}
      <label for="tracking-project-filter">${t('專案','Project')} <select id="tracking-project-filter"><option value="">${t('所有專案','All projects')}</option>${options}</select></label></div></div>
      <div class="review-categories" role="group" aria-label="${t('篩選追蹤任務','Filter review tasks')}">${filterBtns}</div>
      <div class="review-columns"><section id="weekly-review" aria-label="${t('追蹤清單','Review list')}">
        <div class="review-columns-head" aria-hidden="true"><span>${t('任務／專案','Task / project')}</span><span>${t('截止日','Due date')}</span><span>${t('階段狀態','Phase status')}</span><span>${t('完成度','Completion')}</span></div>
        <div class="review-task-list">${listMarkup}</div></section><section class="review-report editor-section" aria-label="${t('快速回報','Quick update')}"></section></div>
      <p id="weekly-feedback" role="status" aria-live="polite"></p></div>`;
    page.querySelector('.review-task-list').scrollTop=scroll;
    renderReport();
    clearTimeout(timer);
    const midnight=new Date(now);midnight.setHours(24,0,0,0);
    timer=setTimeout(render,Math.max(1,midnight-now));
  }
  function renderReport() {
    const panel=page.querySelector('.review-report');
    panel.innerHTML=reportMarkup(current);
    const form=page.querySelector('#weekly-report-form');
    commitProgress = null;
    if(form){
      commitProgress = bindQuickReport(form,documentId,current.task.id,(changes,advance,confirm)=>{
        const done=current;
        const next=queue.slice(queue.findIndex(entry=>entry.task.id===done.task.id)+1).find(e=>!reviewed.has(e.task.id));
        const changed=Object.keys(changes).length>0;
        if((changed || confirm) && !save(done.task,changes,confirm))return false;
        if (!advance) {
          if(changed) render(true);
          return true;
        }
        reviewed.add(done.task.id);
        state.taskId=next?.task.id||'';
        render();
        if(next&&!matchMedia('(max-width:700px)').matches)page.querySelector('.weekly-row[aria-current=true]')?.scrollIntoView({block:'nearest'});
        focus(next?'#weekly-report-status':'[data-weekly-filter][aria-pressed=true]');
        page.querySelector('#weekly-feedback').textContent=[changed || confirm?t('已儲存回報','Report saved.'):null,next?t('已前往下一項','Moved to the next task.'):t('已到清單末端','Reached the end of the list.')].filter(Boolean).join(' ');
        remember();
        return true;
      });
      bindTrackingControls(form.querySelector('[data-task-tracking]'), () => commitProgress());
    }
  }
  function selectEntry(entry) {
    if (commitProgress && !commitProgress(true)) return false;
    state.taskId=entry?.task.id||'';
    render();remember();
    return true;
  }
  function closeReport(){
    const entry=current;if(!entry)return;
    if (selectEntry(null)) focus(`[data-weekly-project="${entry.project}"][data-weekly-phase="${entry.phase}"]`);
  }
  page.onpointerdown=event=>{
    // Commit a typed percentage in the row-click handler, before changing
    // tasks. A blur-triggered save would replace the clicked row mid-gesture.
    if (event.target.closest('.weekly-row') && document.activeElement?.closest('#weekly-report-form')) event.preventDefault();
  };
  page.onclick=event=>{
    const button=event.target.closest('button');
    if(!button)return;
    if(button.hasAttribute('data-weekly-close')){closeReport();return;}
    if(button.hasAttribute('data-weekly-filter')||button.hasAttribute('data-weekly-reset')){
      if (commitProgress && !commitProgress(true)) return;
      state.category=button.dataset.weeklyFilter||'all';
      if(button.hasAttribute('data-weekly-reset'))state.projectId='';
      state.taskId='';reviewed.clear();render();focus('[data-weekly-filter][aria-pressed=true]');remember();return;
    }
    if(button.hasAttribute('data-weekly-phase')){
      const p=Number(button.dataset.weeklyProject),f=Number(button.dataset.weeklyPhase);
      reviewed.clear();if(!selectEntry(queue.find(e=>e.project===p&&e.phase===f)))return;
      focus(event.detail===0?'#weekly-report-status':'[aria-current=true]');
    }
  };
  page.onchange=event=>{
    const input = event.target;
    if (input.id === 'tracking-period' || input.id === 'tracking-from' || input.id === 'tracking-to') {
      if (commitProgress && !commitProgress()) { render(); return; }
      if (input.id === 'tracking-period') state.period = input.value;
      else {
        const range = reviewRange('custom', new Date(), state.from, state.to);
        if (!isValidDate(input.value)) { render(); return; }
        state.from = input.id === 'tracking-from' ? input.value : range.from;
        state.to = input.id === 'tracking-to' ? input.value : range.to;
        if (state.from > state.to) {
          if (input.id === 'tracking-from') state.to = state.from;
          else state.from = state.to;
        }
      }
      reviewed.clear();render();focus('#'+input.id);remember();return;
    }
    if(input.id!=='tracking-project-filter')return;
    if (commitProgress && !commitProgress(true)) { render(); return; }
    state.projectId=event.target.value;state.taskId='';reviewed.clear();render();focus('#tracking-project-filter');remember();
  };
  page.onkeydown=event=>{
    if(event.key==='Escape'&&!event.isComposing&&current&&event.target.closest('#weekly-report-form,.review-report')){
      event.preventDefault();event.stopPropagation();closeReport();
    }
  };
  render();
  return { destroy: () => clearTimeout(timer), commitProgress: () => commitProgress?.() ?? true };
}
