import { t } from './i18n.js';

const projectLabel = '[data-role="project-label"]';
const phase = '[data-phase-index]';
const itemSelector = projectLabel + ', ' + phase;
const rectOf = node => node.getBoundingClientRect();
const barOf = stage => stage.querySelector('[data-role="phase-bar"]') || stage;
const middle = rect => (rect.top + rect.bottom) / 2;
const edgeAt = (rect, y, dy) => Math.abs(y-middle(rect)) < rect.height * .15
  ? (dy < 0 ? 'before' : 'after') : (y < middle(rect) ? 'before' : 'after');
const indexOf = item => ({
  project: Number(item.closest('[data-project-index]').dataset.projectIndex),
  phase: item.matches(phase) ? Number(item.dataset.phaseIndex) : null,
});
const nameOf = item => item.querySelector('[data-role="project-name"], [data-role="phase-label"]')?.textContent
  || item.querySelector('title')?.textContent.split('\n')[0] || t('任務', 'Task');

function currentItem(item) {
  const selector = item.matches(phase)
    ? `[data-phase-id="${CSS.escape(item.dataset.phaseId)}"]`
    : `[data-project-id="${CSS.escape(item.closest('[data-project-id]').dataset.projectId)}"] ${projectLabel}`;
  return document.querySelector('.picture-canvas ' + selector);
}

export function bindPictureOrder(workspace, svg, api, signal) {
  const viewport = workspace.querySelector('.picture-viewport');
  const items = [...svg.querySelectorAll(itemSelector)];
  const projects = [...svg.querySelectorAll('[data-project-index]')];
  const hint = document.createElement('span');
  hint.className = 'visually-hidden';
  hint.id = 'picture-order-instructions';
  hint.textContent = t('拖曳點狀把手可排序或跨專案移動。使用方向鍵選取，Alt 加上下鍵排序。', 'Drag the dotted grip to reorder or move between projects. Use the arrow keys to select and Alt with Up or Down to reorder.');
  const status = document.createElement('span');
  status.className = 'visually-hidden picture-order-status';
  status.setAttribute('role', 'status');
  const guide = document.createElement('div');
  guide.className = 'picture-order-guide';
  guide.setAttribute('aria-hidden', 'true');
  guide.hidden = true;
  const caption = document.createElement('span');
  const shifts = document.createElement('div');
  shifts.className = 'picture-shift-preview';
  const warning = document.createElement('small');
  warning.className = 'picture-deadline-warning';
  warning.hidden = true;
  guide.append(shifts,caption,warning);
  const grip = document.createElement('button');
  grip.type = 'button';
  grip.tabIndex = -1;
  grip.className = 'picture-order-grip';
  grip.hidden = true;
  const sourceOutline = document.createElement('div');
  sourceOutline.className = 'picture-order-source';
  sourceOutline.setAttribute('aria-hidden', 'true');
  sourceOutline.hidden = true;
  workspace.append(hint, status, guide, grip, sourceOutline);

  let gripItem = null;
  function hideGrip() {
    gripItem = null;
    grip.hidden = true;
  }
  function showGrip(item, pointer) {
    if (!item) {
      if (gripItem && pointer) {
        const gripBox = rectOf(grip);
        if (pointer.clientX >= gripBox.left - 8 && pointer.clientX <= gripBox.right + 8 &&
            pointer.clientY >= gripBox.top - 8 && pointer.clientY <= gripBox.bottom + 8) return;
      }
      return hideGrip();
    }
    if (item === gripItem) return;
    const box = rectOf(barOf(item)), view = rectOf(viewport), area = rectOf(workspace);
    if (box.right <= view.left || box.left >= view.right || box.bottom <= view.top || box.top >= view.bottom) return hideGrip();
    gripItem = item;
    grip.hidden = false;
    const label = t('拖曳排序', 'Drag to reorder') + ' · ' + nameOf(item);
    grip.title = label;
    grip.setAttribute('aria-label', label);
    const width = grip.offsetWidth, height = grip.offsetHeight;
    let x = box.left - width - 6, y = middle(box) - height / 2;
    if (x < view.left) {
      x = box.right + 6;
      if (x + width > view.right) {
        x = Math.max(box.left, view.left) + 6;
        y = box.top - height - 4 >= view.top ? box.top - height - 4 : box.bottom + 4;
      }
    }
    x = Math.max(view.left, Math.min(x, view.right - width));
    y = Math.max(view.top, Math.min(y, view.bottom - height));
    grip.style.left = (x - area.left) + 'px';
    grip.style.top = (y - area.top) + 'px';
  }
  viewport.addEventListener('scroll', hideGrip, {signal, passive:true});
  workspace.addEventListener('pointerleave', hideGrip, {signal});
  window.addEventListener('resize', hideGrip, {signal});

  let stop = items[0];
  for (const item of items) {
    item.setAttribute('role', 'button');
    item.setAttribute('tabindex', item === stop ? '0' : '-1');
    item.setAttribute('aria-label', item.querySelector(':scope > title')?.textContent || nameOf(item));
    item.setAttribute('aria-describedby', hint.id);
    item.setAttribute('aria-keyshortcuts', 'Alt+ArrowUp Alt+ArrowDown Shift+F10');
    item.setAttribute('aria-haspopup','menu');
    const title = item.querySelector(':scope > title') || document.createElementNS(svg.namespaceURI,'title');
    title.dataset.pictureHint = title.textContent;
    const instruction = item.matches(phase)
      ? t('拖到另一個任務中央即可接續排程；拖到列邊緣可排序。', 'Drop on the middle of a task to schedule after it, or on a row edge to reorder.')
      : t('上下拖曳專案以排序。', 'Drag this project up or down to reorder.');
    title.textContent = (title.textContent || nameOf(item)) + '\n' + instruction + ' ' + t('右鍵查看屬性。','Right-click for properties.');
    if (!title.parentNode) item.prepend(title);
  }
  function choose(item) {
    if (stop === item) return;
    stop?.setAttribute('tabindex', '-1');
    item.setAttribute('tabindex', '0');
    stop = item;
  }
  function finish(item, keyboard) {
    const next = currentItem(item);
    if (!next) return;
    if (keyboard) next.focus({preventScroll: true});
    const live = next.closest('.picture-workspace').querySelector('.picture-order-status');
    const {project, phase: position} = indexOf(next);
    const projectName = next.closest('[data-project-index]').querySelector('[data-role="project-name"]').textContent;
    live.textContent = position === null
      ? t('專案順序', 'Project position') + ' ' + (project + 1) + ' · ' + projectName
      : projectName + ' · ' + t('任務順序', 'Task position') + ' ' + (position + 1);
  }
  svg.addEventListener('focusin', event => {
    const item = event.target.closest(itemSelector);
    if (item) { choose(item); showGrip(item); }
  }, {signal});
  svg.addEventListener('keydown', event => {
    const item = event.target.closest(itemSelector);
    if (!item || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const delta = event.key === 'ArrowUp' ? -1 : event.key === 'ArrowDown' ? 1 : 0;
    if (delta) {
      event.preventDefault();
      if (event.altKey) {
        api.onStep(indexOf(item), delta);
        finish(item, true);
      } else {
        const next = items[Math.max(0, Math.min(items.length - 1, items.indexOf(item) + delta))];
        choose(next);
        next.focus();
      }
    } else if (!event.altKey && (event.key === 'Enter' || event.key === ' ')) {
      event.preventDefault();
      if (item.matches(phase)) api.onEdit(item.dataset.phaseId, 'task');
      else api.onEditProject(indexOf(item).project);
    }
  }, {signal});

  // A task's screen bounds stay fixed until the canvas moves or changes scale.
  const barBounds = new Map();
  let canvasBounds;
  function refreshBounds() {
    const box = rectOf(svg);
    if (!canvasBounds || box.x !== canvasBounds.x || box.y !== canvasBounds.y ||
        box.width !== canvasBounds.width || box.height !== canvasBounds.height) barBounds.clear();
    canvasBounds = box;
  }
  function boundsOfBar(item) {
    if (!barBounds.has(item)) barBounds.set(item,rectOf(barOf(item)));
    return barBounds.get(item);
  }
  function destination(item, x, y, dy, view) {
    if (x < view.left || x > view.right || y < view.top || y > view.bottom) return null;
    const hit = document.elementFromPoint(x, y);
    const row = hit?.closest('[data-project-index]');
    if (!row || !svg.contains(row)) return null;
    const source = indexOf(item);
    const label = row.querySelector(projectLabel);
    const target = indexOf(label);
    const same = source.project === target.project;
    const bounds = rectOf(row.querySelector('[data-role="project-row"]'));
    if (source.phase === null) {
      if (same) return null;
      return {target, edge: edgeAt(bounds, y, dy), bounds, name: nameOf(label)};
    }
    const stages = [...row.querySelectorAll(phase)];
    const labelRight = rectOf(label).right;
    if (!stages.length || x <= labelRight) {
      return same ? null : {target, edge:'inside', bounds, name:nameOf(label)};
    }
    // Prefer the bar under the pointer. Empty space can point to a lane as
    // well as to a neighbouring task that shares the source's compact lane.
    let candidate = hit.closest(phase);
    if (candidate === item) {
      // A shared lane can be pulled apart. Returning to a task on its own
      // lane simply puts it back where it started.
      if (stages.every(stage => stage === item || stage.dataset.lane !== item.dataset.lane)) return null;
      candidate = null;
    }
    let edge;
    if (!candidate) {
      if (same) {
        const direction = Math.sign(dy);
        let distance = Math.abs(middle(boundsOfBar(item)) - y), nearestX = Infinity;
        for (const stage of stages) {
          if (stage === item) continue;
          const box = boundsOfBar(stage);
          const nextDistance = Math.abs(middle(box) - y);
          const gap = Math.max(0,box.left-x,x-box.right);
          if (nextDistance < distance || (nextDistance === distance && gap < nearestX)) {
            candidate = stage;
            distance = nextDistance;
            nearestX = gap;
          }
        }
        candidate ??= stages.find(stage => stage !== item && stage.dataset.lane === item.dataset.lane);
        candidate ??= stages[stages.indexOf(item) + direction];
        if (!candidate) return null;
        edge = direction < 0 ? 'before' : 'after';
      } else {
        // On a blank part of the chart, use the nearest lane. For a shared
        // lane, prefer the bar nearest the pointer along the date axis.
        let bestY = Infinity, bestX = Infinity;
        for (const stage of stages) {
          const r = boundsOfBar(stage);
          const distanceY = Math.abs(middle(r) - y);
          const distanceX = Math.max(0, r.left - x, x - r.right);
          if (distanceY < bestY || (distanceY === bestY && distanceX < bestX)) {
            candidate = stage;
            bestY = distanceY;
            bestX = distanceX;
          }
        }
      }
    }
    const box = boundsOfBar(candidate);
    const differentLane = !same || item.dataset.lane !== candidate.dataset.lane;
    const lane = Number(candidate.dataset.lane);
    // Keep a captured lane through small reversals, while leaving both edges
    // available for an intentional before/after drop at every zoom level.
    const holding = dest?.edge === 'join' && dest.lane === lane && dest.target.project === target.project;
    const emptySlot = !hit.closest(phase) && same;
    const distance = Math.abs(y-middle(box)) / box.height;
    const captureRadius = emptySlot ? .40 : .33;
    const direct = hit.closest(phase) === candidate;
    const nearEnd = x >= box.right && x <= box.right + 12;
    const radius = !differentLane ? (holding ? .24 : .20)
      : !same && !direct && !nearEnd ? (holding ? .22 : .20)
      : holding ? .42 : captureRadius;
    if ((differentLane || direct || nearEnd) && distance <= radius) {
      const position = indexOf(candidate);
      const sequence = direct || nearEnd || !svg.canShareRow(source.project, source.phase, lane, target.project);
      const key = candidate.dataset.phaseId;
      if (sequence && !plans.has(key)) {
        plans.set(key, api.planSequence(source, position, svg.rowMembers(target.project)[lane]));
      }
      const dates = sequence ? plans.get(key) : null;
      return {target:position, lane, dates, edge:sequence && !dates ? 'blocked' : 'join',
        bounds:{left:labelRight, right:bounds.right, top:box.top, bottom:box.bottom, height:box.height}, name:nameOf(candidate), projectName:nameOf(label)};
    }
    return {target:indexOf(candidate), edge:!differentLane && edge ? edge : edgeAt(box, y, dy),
      bounds:{left:labelRight, right:bounds.right, top:box.top, bottom:box.bottom, height:box.height},
      name:nameOf(candidate), projectName:nameOf(label)};
  }

  const plans = new Map();
  let dest = null, frame = 0, lastPoint, grabOffsetX, grabOffsetY, snapMotion;
  let lastPreview;
  function showShifts(dates, left, right, matrix) {
    if (lastPreview?.dates === dates && (!dates || (lastPreview.left === left &&
        lastPreview.right === right && lastPreview.scale === matrix.a && lastPreview.origin === matrix.e))) return;
    lastPreview = {dates,left,right,scale:matrix?.a,origin:matrix?.e};
    shifts.replaceChildren();
    warning.hidden = true;
    warning.textContent = '';
    if (!dates) return;
    // These overlays belong to the viewport, outside the exportable SVG.
    const border = guide.clientLeft;
    const at = (date,inclusive) => matrix.e + matrix.a * svg.xAtDate(date,inclusive);
    const conflicts = [];
    for (const [index,entry] of dates.entries()) {
      const {task,start,end,conflict} = entry;
      const x1 = Math.max(left,at(start)), x2 = Math.min(right,at(end,true));
      if (index && x2 > x1) {
        const ghost = document.createElement('div');
        ghost.className = 'picture-shift-bar';
        ghost.dataset.taskId = task.id;
        ghost.textContent = task.label;
        ghost.style.left = (x1-left-border)+'px';
        ghost.style.width = (x2-x1)+'px';
        shifts.append(ghost);
      }
      if (!conflict) continue;
      conflicts.push(entry);
      const x = at(conflict,true);
      if (conflict < svg.dataset.start || conflict > svg.dataset.end || x < left || x > right) continue;
      const line = document.createElement('div');
      line.className = 'picture-deadline-line';
      line.style.left = (x-left-border)+'px';
      shifts.append(line);
    }
    if (conflicts.length) {
      const {task,conflict} = conflicts[0];
      const count = conflicts.length > 1 ? ' (+'+(conflicts.length-1)+')' : '';
      warning.textContent = t('將跨過固定里程碑','Would cross fixed milestone')+' · '+task.label+' · '+conflict+count;
      warning.hidden = false;
    }
  }
  function clear() {
    guide.hidden = true;
    showShifts(null);
    snapMotion?.cancel();
    snapMotion = null;
    sourceOutline.classList.remove('snapped');
    sourceOutline.hidden = true;
    sourceOutline.replaceChildren();
    plans.clear();
    status.textContent = '';
    dest = null;
    lastPoint = null;
    barBounds.clear();
    cancelAnimationFrame(frame);
    frame = 0;
  }
  function scrollAtEdge(x,y,view) {
    if (x < view.left || x > view.right || y < view.top || y > view.bottom) return false;
    const margin = Math.min(40, view.height / 4);
    if (y > view.top + margin && y < view.bottom - margin) return false;
    const up = rectOf(projects[0]).top < view.top ? Math.max(0, margin - (y - view.top)) : 0;
    const down = rectOf(projects.at(-1)).bottom > view.bottom ? Math.max(0, margin - (view.bottom - y)) : 0;
    const speed = Math.round(14 * (down - up) / margin);
    if (!speed) return false;
    const before = viewport.scrollTop;
    viewport.scrollTop += speed;
    return viewport.scrollTop !== before;
  }
  function resolveDrop({item,x,y,dy}, sourceBox, view) {
    const atPickup = Math.hypot(x-sourceBox.left-grabOffsetX, y-sourceBox.top-grabOffsetY) < 5;
    return atPickup ? null : destination(item,x,y,dy,view);
  }
  function mark(item,x,y,dy) {
    lastPoint = {item,x,y,dy};
    if (!frame) frame = requestAnimationFrame(draw);
  }
  function draw() {
    frame = 0;
    const {item,x,y} = lastPoint;
    const view = rectOf(viewport);
    if (scrollAtEdge(x,y,view)) frame = requestAnimationFrame(draw);
    refreshBounds();
    const area = rectOf(workspace), sourceBox = boundsOfBar(item);
    const previous = dest;
    dest = resolveDrop(lastPoint,sourceBox,view);
    guide.hidden = !dest;
    const snapped = dest?.edge === 'join';
    const wasSnapped = previous?.edge === 'join';
    const entering = snapped && (!wasSnapped || previous.lane !== dest.lane || previous.target.project !== dest.target.project);
    const leaving = wasSnapped && !snapped;
    const freeTop = y - grabOffsetY;
    const top = snapped ? middle(dest.bounds) - sourceBox.height / 2 : freeTop;
    if (entering || leaving) {
      // Start at the visible position, even if the user reverses mid-snap.
      const visibleTop = sourceOutline.hidden ? freeTop : rectOf(sourceOutline).top;
      snapMotion?.cancel();
      if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        const delta = Math.max(-20,Math.min(20,visibleTop-top));
        const start = {translate:`0 ${delta}px`};
        const end = {translate:'0 0'};
        if (entering) {
          const contact = {offset:.36, translate:`0 ${-Math.sign(delta)*1.5}px`,
            boxShadow:'0 0 0 2px var(--studio-accent,#246358)'};
          snapMotion = sourceOutline.animate([start,contact,end],{duration:100,easing:'ease-out'});
        } else {
          snapMotion = sourceOutline.animate([start,end],{duration:65,easing:'ease-out'});
        }
      }
    }
    const matrix = svg.getScreenCTM();
    const scheduled = dest?.dates?.[0];
    const startX = scheduled ? matrix.e + svg.xAtDate(scheduled.start) * matrix.a : null;
    const endX = scheduled ? matrix.e + svg.xAtDate(scheduled.end,true) * matrix.a : null;
    sourceOutline.style.width = (scheduled ? Math.max(3,endX-startX) : sourceBox.width) + 'px';
    sourceOutline.hidden = false;
    sourceOutline.style.transform = `translate3d(${(startX ?? (x-grabOffsetX))-area.left}px,${top-area.top}px,0)`;
    sourceOutline.classList.toggle('snapped',snapped);
    if (!dest) {showShifts(null);return;}
    const {bounds,edge,name} = dest;
    const left = Math.max(bounds.left,view.left + 2), right = Math.min(bounds.right,view.right - 2);
    guide.dataset.edge = edge;
    guide.style.left = (left-area.left)+'px';
    guide.style.width = Math.max(2,right-left)+'px';
    guide.style.top = ((edge === 'after' ? bounds.bottom : bounds.top)-area.top)+'px';
    guide.style.height = (['inside','join','blocked'].includes(edge) ? bounds.height : 0)+'px';
    showShifts(dest.dates || null,left,right,matrix);
    let message = edge === 'inside' ? t('移入','Move into') + ' ' + name
      : (edge === 'before' ? t('移至之前','Move before') : t('移至之後','Move after')) + ' · ' + name;
    if (edge === 'join') {
      const start = Math.max(left,Math.min(right,startX ?? sourceBox.left));
      const end = Math.max(start,Math.min(right,endX ?? sourceBox.right));
      guide.style.setProperty('--slot-x',(start-left)+'px');
      guide.style.setProperty('--slot-width',(end-start)+'px');
      message = scheduled ? t('接在','Follow') + ' ' + name + ' · ' + scheduled.start + ' → ' + scheduled.end
        : t('吸附到同一列','Snap to this row') + ' · ' + name;
      if (dest.dates?.length > 1) message += ' · ' + t('順延','Shift') + ' ' + (dest.dates.length-1) + ' ' + t('項','tasks');
    }
    if (edge === 'blocked') message = t('接續後超出可用日期範圍','Sequence exceeds the supported date range');
    if (dest.projectName && indexOf(item).project !== dest.target.project) message = dest.projectName + ' › ' + message;
    if (caption.textContent !== message) caption.textContent = message;
    const announcement = [message,warning.textContent].filter(Boolean).join(' · ');
    if (status.textContent !== announcement) status.textContent = announcement;
    guide.classList.toggle('label-below', bounds.top < view.top + 30);
    guide.classList.toggle('warning-above', bounds.bottom > view.bottom - 32 && bounds.top > view.top + 60);
  }
  signal.addEventListener('abort', () => { clear(); guide.remove(); hint.remove(); status.remove(); grip.remove(); sourceOutline.remove(); }, {once:true});
  return {
    choose, mark, clear, hideGrip, showGrip,
    overTask(item,x,y) {
      const row = document.elementFromPoint(x,y)?.closest('[data-project-index]');
      if (!row || !svg.contains(row)) return false;
      refreshBounds();
      for (const stage of row.querySelectorAll(phase)) {
        if (stage === item) continue;
        const box = boundsOfBar(stage);
        if (x >= box.left && x <= box.right+12 && Math.abs(y-middle(box)) <= box.height*.20) return true;
      }
      return false;
    },
    start(item, pointerX, pointerY) {
      const face = barOf(item);
      const bounds = rectOf(face);
      grabOffsetX = pointerX - bounds.left;
      grabOffsetY = pointerY - bounds.top;
      sourceOutline.style.width = bounds.width+'px';
      sourceOutline.style.height = bounds.height+'px';
      const box = face.getBBox();
      const preview = document.createElementNS(svg.namespaceURI,'svg');
      preview.setAttribute('viewBox',[box.x,box.y,box.width,box.height].join(' '));
      preview.setAttribute('preserveAspectRatio','none');
      const copy = item.cloneNode(true);
      copy.removeAttribute('transform');
      copy.removeAttribute('tabindex');
      copy.removeAttribute('role');
      copy.removeAttribute('aria-pressed');
      for (const node of copy.querySelectorAll('[id]')) node.removeAttribute('id');
      preview.append(copy);
      sourceOutline.replaceChildren(preview);
    },
    grippedItem: target => target === grip ? gripItem : null,
    project: target => target.closest(projectLabel),
    commit(item) {
      refreshBounds();
      const to = lastPoint && resolveDrop(lastPoint,boundsOfBar(item),rectOf(viewport));
      clear();
      if (to) {
        if (to.edge === 'blocked') return;
        const from = indexOf(item);
        if (to.edge === 'join') api.onPlaceRow(from, svg.rowMembers(to.target.project)[to.lane], to.target, to.dates);
        else {
          const lanes = from.phase !== null && from.project === to.target.project ? svg.rowMembers(from.project) : [];
          api.onReorder(from, to.target, to.edge, lanes);
        }
        finish(item, false);
      }
    },
  };
}
