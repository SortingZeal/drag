import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { globalClick } from './global-actions.js';

const seed = JSON.parse(readFileSync(new URL('../public/roadmap.json',import.meta.url)));
seed.projects = seed.projects.slice(0, 2);
seed.presentation = { ...seed.presentation, start:'2027-01-01', end:'2027-04-01' };
Object.assign(seed.projects[0].phases[0], {
  milestone:{label:'Gate',date:'2027-02-10',extra:'kept'},
  milestoneShape:'star',locks:{milestone:true,milestoneShape:true}
});
const draft = page => page.evaluate(() => JSON.parse(localStorage.getItem('drag.draft')));
async function copy(page) {
  return page.evaluate(() => {
    const clipboardData = new DataTransfer();
    const event = new Event('copy', {bubbles:true, cancelable:true});
    Object.defineProperty(event, 'clipboardData', {value:clipboardData});
    document.activeElement.dispatchEvent(event);
    return clipboardData.getData('text/plain');
  });
}
async function paste(page, text) {
  return page.evaluate(text => {
    const clipboardData = new DataTransfer();
    clipboardData.setData('text/plain', text);
    const event = new Event('paste', {bubbles:true, cancelable:true});
    Object.defineProperty(event, 'clipboardData', {value:clipboardData});
    return !document.activeElement.dispatchEvent(event);
  }, text);
}
test.beforeEach(async ({ page }) => {
  await page.addInitScript(seed => {
    if (!localStorage.getItem('drag.draft')) localStorage.setItem('drag.draft',JSON.stringify(seed));
  },seed);
  await page.goto('/');
  await expect(page.locator('[data-select-p="0"]')).toBeVisible();
});

test('project and cross-project task copies preserve fields, renew identities, and undo cleanly',async ({page}) => {
  await page.locator('[data-select-p="0"]').click();
  const before=await draft(page);
  const text=await copy(page);
  expect(await paste(page,text)).toBe(true);
  const clone=(await draft(page)).projects[1];
  const original=before.projects[0];
  expect(clone.id).not.toBe(original.id);
  expect(clone.phases.map(f=>f.id).some(id=>original.phases.some(f=>f.id===id))).toBe(false);
  expect({...clone,id:original.id,phases:clone.phases.map((f,i)=>({...f,id:original.phases[i].id}))}).toEqual(original);
  await globalClick(page,'undo');
  expect(await draft(page)).toEqual(before);
  await page.locator('[data-select-f="0:0"]').click();
  const task=await copy(page);
  await page.locator('[data-select-p="1"]').click();
  await paste(page,task);
  const pasted=(await draft(page)).projects[1].phases.at(-1);
  expect(pasted.id).not.toBe(original.phases[0].id);
  expect({...pasted,id:original.phases[0].id}).toEqual(original.phases[0]);
});

test('selected text and unrelated clipboard data keep native behavior',async ({page}) => {
  await page.locator('[data-select-f="0:0"]').click();
  const text=await copy(page);
  const before=await draft(page);
  expect(await paste(page,'ordinary text')).toBe(false);
  await page.locator('#editor [data-field="label"]').focus();
  expect(await copy(page)).toBe('');
  expect(await paste(page,text)).toBe(false);
  expect(await draft(page)).toEqual(before);
});

test('library copies open an independent document and task copies paste across documents',async ({page}) => {
  await page.locator('[data-select-f="0:0"]').click();
  const task=await copy(page);
  await page.locator('[data-action="document-menu"]').click();
  const doc=await copy(page);
  expect(JSON.parse(doc.split('\n')[1]).kind).toBe('document');
  await paste(page,doc);
  await expect(page.locator('#document-menu [data-document-id]')).toHaveCount(2);
  await page.locator('[data-select-p="0"]').click();
  await paste(page,task);
  expect((await draft(page)).projects[0].phases).toHaveLength(seed.projects[0].phases.length+1);
  await page.locator('[data-action="document-menu"]').click();
  await page.locator('#document-menu [aria-checked=false][data-document-id]').click();
  await expect.poll(async()=> (await draft(page)).projects[0].phases.length).toBe(seed.projects[0].phases.length);
});

test('a real copy / paste key pair duplicates the focused outline object',async ({page}) => {
  await page.locator('[data-select-p="0"]').click();
  await page.keyboard.press('Control+c');
  await page.keyboard.press('Control+v');
  await expect.poll(async()=> (await draft(page)).projects.length).toBe(seed.projects.length+1);
});

test('image milestone and status labels paste independently onto a different task',async ({page}) => {
  const project=seed.projects[0];
  const source=project.phases[0];
  await page.locator('[data-action="simple"]').click();
  const stage=page.locator('.picture-canvas [data-phase-id="'+source.id+'"]');
  await stage.locator('[data-edit-field="status"]').click();
  const badge=await copy(page);
  expect(JSON.parse(badge.split('\n')[1]).kind).toBe('status');
  await page.keyboard.press('Escape');
  const label = await stage.locator('[data-role="milestone-label"]').evaluate(node => node.getBoundingClientRect().toJSON());
  await page.mouse.click(label.x + label.width / 2, label.y + label.height / 2);
  const milestone=await copy(page);
  expect(JSON.parse(milestone.split('\n')[1]).kind).toBe('milestone');
  await page.locator('[data-action="timeline"]').click();
  await page.locator('[data-select-f="0:1"]').click();
  const before=(await draft(page)).projects[0].phases[1];
  await paste(page,milestone);
  const marked=(await draft(page)).projects[0].phases[1];
  expect(marked).toMatchObject({id:before.id,label:before.label,start:before.start,end:before.end,
    milestone:source.milestone,milestoneShape:'star'});
  await paste(page,badge);
  const updated=(await draft(page)).projects[0].phases[1];
  expect(updated).toMatchObject({status:source.status,progress:source.progress,milestone:marked.milestone});
  expect(updated.trackingReports.at(-1).progress).toBe(source.progress);
});

test('pasting an end-linked milestone follows the receiving task',async({page})=>{
  await page.locator('[data-select-f="0:0"]').click();
  await page.locator('[data-milestone-mode]').selectOption('end');
  const source=(await draft(page)).projects[0].phases[0];
  await page.locator('[data-action="simple"]').click();
  const stage=page.locator(`.picture-canvas [data-phase-id="${source.id}"]`);
  await stage.locator('[data-role="milestone-label"] tspan').first().click();
  const milestone=await copy(page);
  expect(JSON.parse(milestone.split('\n')[1])).toMatchObject({kind:'milestone',data:{milestoneDateMode:'end'}});
  await page.locator('[data-action="timeline"]').click();
  await page.locator('[data-select-f="0:1"]').click();
  const target=(await draft(page)).projects[0].phases[1];
  expect(await paste(page,milestone)).toBe(true);
  await expect(page.locator('[data-milestone-mode]')).toHaveValue('end');
  await expect(page.locator('.milestone-controls output')).toHaveText(target.open_end?'等候任務結束日':target.end);
});

test('tracking copies the reviewed task and invalid clipboard input leaves it intact',async ({page})=>{
  await page.locator('[data-action="tracking"]').click();
  await page.locator('#tracking-period').selectOption('all');
  const row=page.locator('[data-weekly-phase]').first();
  const project=Number(await row.getAttribute('data-weekly-project'));
  const phase=Number(await row.getAttribute('data-weekly-phase'));
  await row.click();
  const task=await copy(page);
  const before=await draft(page);
  expect(JSON.parse(task.split('\n')[1]).data.id).toBe(before.projects[project].phases[phase].id);
  await paste(page,'drag-roadmap/clipboard-v1\n{"kind":"task","data":{"start":"bad"}}');
  expect(await draft(page)).toEqual(before);
  await paste(page,task);
  const phases=(await draft(page)).projects[project].phases;
  expect(phases).toHaveLength(before.projects[project].phases.length+1);
  expect(phases[phase+1].id).not.toBe(phases[phase].id);
  expect(phases[phase+1].label).toBe(phases[phase].label);
});

test('native clipboard shortcuts paste a copy in another document', async ({page}) => {
  await page.locator('[data-select-f="0:0"]').click();
  const modifier = await page.evaluate(() => /Mac/.test(navigator.platform) ? 'Meta' : 'Control');
  await page.keyboard.press(modifier+'+c');
  await globalClick(page,'newdocument');
  await page.locator('#document-name').fill('Clipboard destination');
  await page.locator('#document-dialog button[type=submit]').click();
  await expect(page.locator('#document-menu [data-document-id]')).toHaveCount(2);
  const before = await draft(page);
  if (before.projects.length) await page.locator('[data-select-p="0"]').click();
  await page.keyboard.press(modifier+'+v');
  const count = before.projects[0]?.phases.length || 0;
  await expect.poll(async () => (await draft(page)).projects[0]?.phases.length).toBe(count+1);
  expect((await draft(page)).projects[0].phases.at(-1).label).toBe(seed.projects[0].phases[0].label);
});
