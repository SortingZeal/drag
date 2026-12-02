import { assertImportFileSize, assertImportModelBudget, normalizeModel, taskProgress } from './model.js';
import { applyTrackingUpdate } from './task-properties.js';
import { t } from './i18n.js';

const prefix = 'drag-roadmap/clipboard-v1\n';
const milestoneKeys = ['milestone', 'milestoneDate', 'milestoneDateMode', 'milestoneShape'];
const invalid = () => new Error(t('剪貼簿物件格式無效', 'Invalid clipboard object'));

export function clipboardObject(kind, item, name) {
  if (kind === 'milestone') {
    const data = { locks: {} };
    for (const key of milestoneKeys) {
      if (Object.hasOwn(item, key)) data[key] = item[key];
      if (Object.hasOwn(item.locks || {}, key)) data.locks[key] = item.locks[key];
    }
    return { kind, data };
  }
  if (kind === 'status') return { kind, data: { status: item.status ?? '', progress: taskProgress(item.progress) } };
  return { kind, data: item, name };
}

export function encodeObject(object) {
  const text = prefix + JSON.stringify(object);
  assertImportFileSize(new Blob([text]).size);
  return text;
}

export function decodeObject(text) {
  if (!text.startsWith(prefix)) return null;
  assertImportFileSize(text.length);
  assertImportFileSize(new Blob([text]).size);
  const {kind, data, name} = JSON.parse(text.slice(prefix.length));
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw invalid();
  if (kind === 'document') {
    assertImportModelBudget(data);
    if (typeof name !== 'string') throw invalid();
    return {kind, name, data: normalizeModel(data)};
  }
  if (kind === 'project') return {kind, data: normalizeModel({projects:[data]}).projects[0]};
  if (kind === 'task') return {kind, data: normalizeModel({projects:[{phases:[data]}]}).projects[0].phases[0]};
  if (kind === 'status') {
    if (typeof data.status !== 'string' || (data.progress !== null && (typeof data.progress !== 'number' || taskProgress(data.progress) === null))) throw invalid();
    return {kind, data};
  }
  if (kind === 'milestone') {
    const allowed = [...milestoneKeys, 'locks'];
    if (Object.keys(data).some(key => !allowed.includes(key))) throw invalid();
    normalizeModel({projects:[{phases:[{start:'2000-01-01',end:'2000-01-01',...data}]}]});
    return {kind, data};
  }
  throw invalid();
}

export function pasteIntoRoadmap(model, object, target, newId) {
  const {kind, data} = object;
  let projectIndex = target?.project ?? model.projects.length - 1;
  let project = model.projects[projectIndex];
  if (kind === 'project' || kind === 'task') {
    const copy = structuredClone(data);
    const ids = new Set();
    for (const p of model.projects) {
      ids.add(p.id);
      for (const f of p.phases) ids.add(f.id);
    }
    function freshId() {
      let id;
      do { id = newId(); } while (ids.has(id));
      ids.add(id);
      return id;
    }
    copy.id = freshId();
    if (kind === 'project') {
      const replacements = new Map();
      for (const phase of copy.phases) {
        const id = freshId();
        replacements.set(phase.id, id);
        phase.id = id;
      }
      if (Array.isArray(copy.pictureRows)) {
        copy.pictureRows = copy.pictureRows.filter(Array.isArray).map(row => row.map(id => replacements.get(id)).filter(Boolean));
      }
      projectIndex++;
      assertImportModelBudget({projects: [...model.projects, copy]});
      model.projects.splice(projectIndex, 0, copy);
      return {project:projectIndex, phase:null};
    }
    if (!project) {
      project = { id:freshId(), name:t('新專案','New project'), color:'#64748b', phases:[], locks:{} };
      projectIndex = model.projects.push(project) - 1;
    }
    const phase = target?.phase == null ? project.phases.length : target.phase + 1;
    project.phases.splice(phase, 0, copy);
    return {project:projectIndex, phase};
  }
  const task = project?.phases[target?.phase];
  if (!task) throw new Error(t('請先選取要貼上的任務', 'Select the destination task first'));
  if (kind === 'status') {
    applyTrackingUpdate(task, {status:data.status, progress:data.progress ?? undefined});
  } else if (kind === 'milestone') {
    task.locks ??= {};
    for (const key of milestoneKeys) {
      if (Object.hasOwn(data, key)) task[key] = structuredClone(data[key]);
      else delete task[key];
      if (Object.hasOwn(data.locks || {}, key)) task.locks[key] = data.locks[key];
      else delete task.locks[key];
    }
  } else throw invalid();
  return target;
}

export function bindObjectClipboard({selection, paste, available, context, notify}) {
  let controlCopy = null;
  let copyingWithControl = false;
  window.addEventListener('blur', () => { controlCopy = null; });
  document.addEventListener('cut', () => { controlCopy = null; });
  function enabled(event) {
    return !event.defaultPrevented && available() && !event.target.closest?.('input, textarea, select, [contenteditable]:not([contenteditable="false"])');
  }
  function receive(text) {
    const object = decodeObject(text);
    if (object) paste(object);
    return Boolean(object);
  }
  document.addEventListener('copy', event => {
    controlCopy = null;
    if (!enabled(event) || !window.getSelection()?.isCollapsed || !event.clipboardData) return;
    try {
      const object = selection();
      if (!object) return;
      const text = encodeObject(object);
      event.clipboardData.setData('text/plain', text);
      if (copyingWithControl) controlCopy = text;
      event.preventDefault();
      notify(t('已複製物件','Object copied'));
    } catch (error) { notify(error.message); }
  });
  document.addEventListener('paste', event => {
    if (!enabled(event) || !event.clipboardData) return;
    try { if (receive(event.clipboardData.getData('text/plain'))) event.preventDefault(); }
    catch (error) { event.preventDefault(); notify(error.message); }
  });
  // macOS uses Command for the native clipboard events. Support Control as well.
  document.addEventListener('keydown', async event => {
    if (!/Mac/.test(navigator.platform) || !event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || !enabled(event)) return;
    const key = event.key.toLowerCase();
    if (key === 'c' && window.getSelection()?.isCollapsed) {
      event.preventDefault();
      copyingWithControl = true;
      try { document.execCommand('copy'); } finally { copyingWithControl = false; }
    } else if (key === 'v') {
      event.preventDefault();
      if (controlCopy) { receive(controlCopy); return; }
      if (document.execCommand('paste')) return;
      const before = context();
      try {
        const text = await navigator.clipboard.readText();
        if (enabledAfterRead() && context().every((value, i) => value === before[i])) receive(text);
      } catch { notify(t('請使用 ⌘V 由系統貼上','Use ⌘V to paste from the system clipboard')); }
    }
    function enabledAfterRead() {
      return available() && !document.activeElement?.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"])');
    }
  });
}
