import { t } from './i18n.js';

const selector = '[data-phase-index], [data-role="project-label"]';
const itemId = item => item.dataset.phaseId ?? item.closest('[data-project-id]').dataset.projectId;

export function bindPictureObjects(workspace, svg, api, order, signal) {
  const items = new Map(Array.from(svg.querySelectorAll(selector), item => [itemId(item),item]));
  const menu = document.createElement('div');
  menu.className = 'picture-object-menu';
  menu.popover = 'manual';
  menu.setAttribute('role','menu');
  menu.setAttribute('aria-label',t('物件操作','Object actions'));
  workspace.append(menu);
  let selected;
  function mark(id) {
    selected?.removeAttribute('aria-pressed');
    selected = items.get(id);
    if (selected) {
      selected.setAttribute('aria-pressed','true');
      order.choose(selected);
    }
  }
  mark(api.pictureSelection?.id);
  function position(item) {
    return {project:Number(item.closest('[data-project-index]').dataset.projectIndex),
      phase:item.hasAttribute('data-phase-index') ? Number(item.dataset.phaseIndex) : null};
  }
  function select(item,field) {
    api.onPictureSelect(item ? position(item) : null,field);
    mark(item && itemId(item));
    item?.focus({preventScroll:true});
  }
  function show(id,field,point) {
    const item = items.get(id);
    if (!item) return;
    mark(id);
    menu.replaceChildren();
    const target = position(item);
    function action(label,run) {
      const button = document.createElement('button');
      button.type = 'button';
      button.setAttribute('role','menuitem');
      button.textContent = label;
      button.onclick = () => { menu.hidePopover(); run(); };
      menu.append(button);
    }
    action(t('屬性','Properties'), () => {
      if (target.phase === null) api.onEditProject(target.project,point);
      else api.onEdit(id,field,point);
    });
    if (target.phase !== null) {
      const stages = [...item.closest('[data-project-index]').querySelectorAll('[data-phase-index]')];
      const lane = Number(item.dataset.lane);
      for (const delta of [-1,1]) {
        const next = lane + delta;
        const members = stages.filter(stage=>Number(stage.dataset.lane)===next);
        if (members.length && svg.canShareRow(target.project,target.phase,next)) {
          action(delta<0 ? t('併入上一列','Join row above') : t('併入下一列','Join row below'),
            ()=>api.onPlaceRow(target,members.map(stage=>stage.dataset.phaseId)));
        }
      }
      if (stages.some(stage=>stage!==item && Number(stage.dataset.lane)===lane)) {
        action(t('移到獨立一列','Move to a separate row'),()=>api.onPlaceRow(target,[]));
      }
    }
    menu.showPopover();
    const box = item.getBoundingClientRect();
    const x = point?.clientX ?? box.left + box.width/2;
    const y = point?.clientY ?? box.top + box.height/2;
    menu.style.left = Math.max(4,Math.min(x,innerWidth-menu.offsetWidth-4))+'px';
    menu.style.top = Math.max(4,Math.min(y,innerHeight-menu.offsetHeight-4))+'px';
    menu.firstElementChild.focus({preventScroll:true});
  }
  function activate(item,field,point) {
    select(item,field);
    // Committing an open properties field may have rebuilt the canvas.
    api.showPictureMenu(itemId(item),field,point);
  }
  svg.addEventListener('contextmenu',event=>{
    const item = event.target.closest(selector);
    if (!item) return;
    event.preventDefault();
    activate(item,event.target.closest('[data-edit-field]')?.dataset.editField || 'task',event);
  },{signal});
  svg.addEventListener('keydown',event=>{
    if (event.key!=='ContextMenu' && !(event.shiftKey && event.key==='F10')) return;
    const item = event.target.closest(selector);
    if (!item) return;
    event.preventDefault();
    activate(item,'task',null);
  },{signal});
  menu.addEventListener('keydown',event=>{
    const buttons = [...menu.children];
    if (event.key==='Tab') { dismiss(); selected?.focus({preventScroll:true}); return; }
    if (event.key==='Escape') {
      event.preventDefault();
      menu.hidePopover();
      selected?.focus({preventScroll:true});
    } else if (event.key==='ArrowDown' || event.key==='ArrowUp') {
      event.preventDefault();
      buttons[(buttons.indexOf(document.activeElement)+(event.key==='ArrowDown'?1:-1)+buttons.length)%buttons.length].focus();
    }
  },{signal});
  function dismiss() {
    if (menu.matches(':popover-open')) menu.hidePopover();
  }
  document.addEventListener('pointerdown',event=>{
    if (!menu.contains(event.target)) dismiss();
  },{capture:true,signal});
  svg.addEventListener('pointerdown',event=>{
    if ((event.button===2 || event.ctrlKey && event.button===0) && event.target.closest(selector)) event.preventDefault();
  },{capture:true,signal});
  window.addEventListener('blur',dismiss,{signal});
  window.addEventListener('resize',dismiss,{signal});
  const viewport=workspace.querySelector('.picture-viewport');
  viewport.addEventListener('wheel',dismiss,{signal,passive:true});
  let blank;
  viewport.addEventListener('pointerdown',event=>{
    blank=event.button===0 && !event.target.closest(selector) ? {x:event.clientX,y:event.clientY,id:event.pointerId} : null;
  },{signal});
  viewport.addEventListener('pointerup',event=>{
    if (blank?.id===event.pointerId && Math.hypot(event.clientX-blank.x,event.clientY-blank.y)<5) select(null);
    blank=null;
  },{signal});
  signal.addEventListener('abort',()=>menu.remove(),{once:true});
  return {select,mark,show,activate};
}
