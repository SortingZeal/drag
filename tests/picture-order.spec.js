import { readFile } from 'node:fs/promises';
import example from '../public/roadmap.json' with {type:'json'};
import { test, expect } from './audit-fixture.js';
import { clickAction } from './global-actions.js';

const task = (id, start, end) => ({id, label:id, start, end, metadata:{owner:id}, locks:{label:true}});
const model = {
  title:'Canvas order', presentation:{start:'2028-01-01',end:'2028-03-31'},
  projects:[
    {id:'plan',name:'Planning',phases:[task('brief','2028-01-04','2028-01-19'),task('review','2028-02-02','2028-02-22')]},
    {id:'build',name:'Building',phases:[task('build-one','2028-01-10','2028-01-25'),task('build-two','2028-03-01','2028-03-22')]},
    {id:'empty',name:'Archive',phases:[]}
  ]
};
const saved = page => page.evaluate(() => JSON.parse(localStorage.getItem('drag.draft')));
const stage = (page,id) => page.locator(`.picture-canvas [data-phase-id="${id}"]`);
const label = (page,id) => page.locator(`.picture-canvas [data-project-id="${id}"] [data-role="project-label"]`);
const order = data => data.projects.map(project => [project.id, project.phases.map(task=>task.id)]);
async function mount(page, initial=model) {
  await page.addInitScript(model => {
    if (!localStorage.getItem('drag.draft')) localStorage.setItem('drag.draft',JSON.stringify(model));
  }, initial);
  await page.goto('/');
  await clickAction(page,'simple');
  await expect(stage(page,initial.projects[0].phases[0].id)).toBeVisible();
}
async function point(locator, fraction=.5) {
  const r = await locator.boundingBox();
  return {x:r.x+r.width*.5,y:r.y+r.height*fraction};
}
async function drag(page,from,to,{cancel=false}={}) {
  await page.mouse.move(from.x,from.y);
  await page.mouse.down();
  // Establish the vertical axis before targeting a task with different dates.
  await page.mouse.move(from.x,from.y+Math.sign(to.y-from.y)*6);
  await page.mouse.move(to.x,to.y,{steps:4});
  await expect(page.locator('.picture-order-guide')).toBeVisible();
  if(cancel) await page.keyboard.press('Escape');
  await page.mouse.up();
  await expect(page.locator('.picture-order-guide')).toBeHidden();
}
async function download(page,action) {
  const pending=page.waitForEvent('download');
  await clickAction(page,action);
  return readFile(await (await pending).path(),'utf8');
}

test('vertically reordering compact tasks creates visible lanes only in their project, with undo and matching SVG and JSON',async({page})=>{
  await mount(page);
  const initial=await saved(page);
  const brief=stage(page,'brief'),review=stage(page,'review');
  await expect(brief).toHaveAttribute('data-lane','0');
  await expect(review).toHaveAttribute('data-lane','0');
  const from=await point(brief.locator('[data-role="phase-bar"]'));
  const target=await point(review.locator('[data-role="phase-bar"]'),.85);
  await drag(page,from,target);
  await expect(brief).toHaveAttribute('data-lane','1');
  await expect(review).toHaveAttribute('data-lane','0');
  expect((await point(brief)).y).toBeGreaterThan((await point(review)).y);
  await expect(stage(page,'build-two')).toHaveAttribute('data-lane','0');
  const after=await saved(page);
  expect(after.projects[0].pictureTaskLayout).toBe('ordered');
  expect(after.projects[1]).toEqual(initial.projects[1]);
  expect(after.projects[0].phases.map(task=>task.id)).toEqual(['review','brief']);
  expect(after.projects[0].phases[1]).toMatchObject(initial.projects[0].phases[0]);
  expect(JSON.parse(await download(page,'save'))).toEqual(after);
  const svg=await download(page,'svg');
  const lanes=await page.evaluate(markup=>[...new DOMParser().parseFromString(markup,'image/svg+xml').querySelectorAll('[data-project-id="plan"] [data-phase-id]')].map(stage=>[stage.dataset.phaseId,stage.dataset.lane]),svg);
  expect(lanes).toEqual([['review','0'],['brief','1']]);
  expect(svg).not.toMatch(/aria-keyshortcuts|picture-order-|role="button"|tabindex=/);
  await clickAction(page,'undo');
  expect(await saved(page)).toEqual(initial);
  await expect(brief).toHaveAttribute('data-lane','0');
  await clickAction(page,'redo');
  expect(await saved(page)).toEqual(after);
  await page.reload();
  await clickAction(page,'simple');
  await expect(brief).toHaveAttribute('data-lane','1');
});

test('a project label moves its entire group and a task can be dropped in an empty project without editing dates',async({page})=>{
  await mount(page);
  const initial=await saved(page);
  await drag(page,await point(label(page,'plan')),await point(label(page,'build'),.8),{cancel:true});
  expect(await saved(page)).toEqual(initial);
  await drag(page,await point(label(page,'plan')),await point(label(page,'build'),.8));
  expect(order(await saved(page))).toEqual([['build',['build-one','build-two']],['plan',['brief','review']],['empty',[]]]);
  await clickAction(page,'timeline');
  expect(await page.locator('#tree [data-select-p] .tree-label').allTextContents()).toEqual(['Building','Planning','Archive']);
  await clickAction(page,'simple');
  const sourceBody=stage(page,'brief').locator('[data-role="phase-bar"]');
  await drag(page,await point(sourceBody),await point(label(page,'empty')));
  let data=await saved(page);
  expect(data.projects[2].phases[0]).toMatchObject(initial.projects[0].phases[0]);
  expect(data.projects[2].phases[0].locks.parent).toBe(true);
  expect(data.projects[2].pictureTaskLayout).toBeUndefined();
  await clickAction(page,'undo');
  await clickAction(page,'undo');
  expect(await saved(page)).toEqual(initial);
});


test('a straight vertical pull separates an initially shared lane, and a drop on another task inserts it at the guide',async({page})=>{
  await mount(page);
  const initial = await saved(page);
  const brief = stage(page,'brief');
  const bar = brief.locator('[data-role="phase-bar"]');
  const start = await point(bar);
  await drag(page,start,{x:start.x,y:start.y+8});
  await expect(brief).toHaveAttribute('data-lane','1');
  const destination = stage(page,'build-two').locator('[data-role="phase-bar"]');
  await drag(page,await point(bar),await point(destination,.15));
  const moved = await saved(page);
  expect(moved.projects[0].phases.map(task=>task.id)).toEqual(['review']);
  expect(moved.projects[1].phases.map(task=>task.id)).toEqual(['build-one','brief','build-two']);
  expect(moved.projects[1].pictureTaskLayout).toBe('ordered');
  await expect(brief).toHaveAttribute('data-lane','1');
  await expect(stage(page,'build-two')).toHaveAttribute('data-lane','2');
  await clickAction(page,'undo');
  await clickAction(page,'undo');
  expect(await saved(page)).toEqual(initial);
});

test('keyboard users can reorder projects and tasks, switch project, keep focus and open the selected item',async({page})=>{
  await mount(page);
  const project=label(page,'plan'),brief=stage(page,'brief');
  await project.focus();
  await expect(project).toHaveAccessibleName('Planning');
  await expect(project).toHaveAccessibleDescription(/Alt/);
  await project.press('Alt+ArrowDown');
  await expect(project).toBeFocused();
  expect((await saved(page)).projects.map(p=>p.id)).toEqual(['build','plan','empty']);
  await project.press('ArrowDown');
  await expect(brief).toBeFocused();
  await brief.press('Alt+ArrowDown');
  await expect(brief).toBeFocused();
  await expect(brief).toHaveAttribute('data-lane','1');
  await brief.press('Alt+ArrowDown');
  await expect(brief).toBeFocused();
  expect((await saved(page)).projects[2].phases[0].id).toBe('brief');
  await brief.press('Enter');
  await expect(page.locator('#editor [data-field="label"]')).toHaveValue('brief');
});

test('dragging the grip across a shared lane reorders without changing dates and leaves the grip out of exports',async({page})=>{
  await mount(page);
  const initial=await saved(page);
  const bar=stage(page,'brief').locator('[data-role="phase-bar"]');
  const target=stage(page,'review').locator('[data-role="phase-bar"]');
  await bar.hover();
  const grip=page.getByRole('button',{name:/拖曳排序.*brief/});
  const from=await point(grip),to=await point(target,.8);
  await page.mouse.move(from.x,from.y);
  await page.mouse.down();
  await page.mouse.move(to.x,to.y,{steps:9});
  await expect(page.locator('.picture-order-guide')).toContainText('review');
  await expect(page.locator('.picture-date-preview')).toBeHidden();
  await page.mouse.up();
  const after=await saved(page);
  expect(after.projects[0].phases.map(f=>f.id)).toEqual(['review','brief']);
  expect(after.projects[0].phases[1]).toMatchObject(initial.projects[0].phases[0]);
  expect(await download(page,'svg')).not.toContain('picture-order-grip');
  await clickAction(page,'undo');
  expect(await saved(page)).toEqual(initial);
});

test('picture progress at 100 sets the status and undo restores both fields',async({page})=>{
  await mount(page);
  const bar=stage(page,'brief').locator('[data-role="phase-bar"]');
  await bar.click({button:'right'});
  await page.getByRole('menuitem',{name:'屬性',exact:true}).click();
  const initial=await saved(page);
  await page.locator('#editor [data-progress-slider]').press('End');
  await expect(page.locator('#editor [data-task-status]')).toHaveValue('已完成');
  const after=await saved(page);
  expect(after.projects[0].phases[0]).toMatchObject({progress:100,status:'已完成',locks:{progress:true,status:true}});
  await expect(stage(page,'brief')).toContainText('已完成');
  await clickAction(page,'undo');
  expect(await saved(page)).toEqual(initial);
});

test('a task can be dropped in the blank part of a destination lane or released outside the chart to cancel',async({page})=>{
  const initial=structuredClone(model);
  initial.projects[1].pictureTaskLayout='ordered';
  await mount(page,initial);
  const original=await saved(page);
  const from=stage(page,'brief').locator('[data-role="phase-bar"]');
  const destination=stage(page,'build-one').locator('[data-role="phase-bar"]');
  const row=page.locator('.picture-canvas [data-project-id="build"] [data-role="project-row"]');
  const rowBox=await row.boundingBox();
  const lane=await point(destination,.25);
  const x=rowBox.x+rowBox.width-10;
  for (const cancel of [true,false]) {
    await from.hover();
    const grip=page.getByRole('button',{name:/拖曳排序.*brief/});
    const handle=await point(grip);
    await page.mouse.move(handle.x,handle.y);
    await page.mouse.down();
    await page.mouse.move(x,lane.y,{steps:8});
    const guide=page.locator('.picture-order-guide');
    await expect(guide).toContainText('Building');
    await expect(guide).toContainText('build-one');
    await expect(guide).toHaveAttribute('data-edge','before');
    if (cancel) await page.mouse.move(x,5);
    await page.mouse.up();
    if (cancel) expect(await saved(page)).toEqual(original);
  }
  const moved=await saved(page);
  expect(moved.projects[1].phases.map(task=>task.id)).toEqual(['brief','build-one','build-two']);
  expect(moved.projects[1].phases[0]).toMatchObject(original.projects[0].phases[0]);
});

test('blocks snap into a shared row without editing tasks, survive reload and separate again',async({page})=>{
  const initial=structuredClone(model);
  initial.projects[0].pictureTaskLayout='ordered';
  Object.assign(initial.projects[0].phases[0],{status:'進行中',progress:41,trackingReports:[{date:'2028-01-12',kind:'update',before:0,progress:41,status:'進行中',label:'brief',note:'review'}]});
  await mount(page,initial);
  const before=await saved(page);
  const brief=stage(page,'brief'), review=stage(page,'review');
  const from=await point(brief.locator('[data-role="phase-bar"]'));
  const target=await point(review.locator('[data-role="phase-bar"]'));
  await page.mouse.move(from.x,from.y);
  await page.mouse.down();
  await page.mouse.move(from.x,target.y,{steps:6});
  await expect(page.locator('.picture-order-guide')).toHaveAttribute('data-edge','join');
  await page.mouse.up();
  await expect(brief).toHaveAttribute('data-lane','0');
  await expect(review).toHaveAttribute('data-lane','0');
  const joined=await saved(page);
  expect(joined.projects[0].phases).toEqual(before.projects[0].phases);
  expect(joined.projects[1]).toEqual(before.projects[1]);
  const exported=await download(page,'svg');
  expect(exported).not.toMatch(/aria-pressed|aria-haspopup/);
  const lanes=await page.evaluate(markup=>[...new DOMParser().parseFromString(markup,'image/svg+xml').querySelectorAll('[data-project-id="plan"] [data-phase-id]')].map(item=>item.dataset.lane),exported);
  expect(lanes).toEqual(['0','0']);
  expect(JSON.parse(await download(page,'save')).projects[0]).toEqual(joined.projects[0]);
  await clickAction(page,'undo');
  expect(await saved(page)).toEqual(before);
  await clickAction(page,'redo');
  await page.reload();
  await clickAction(page,'simple');
  await expect(review).toHaveAttribute('data-lane','0');
  await brief.press('Shift+F10');
  await page.getByRole('menuitem',{name:'移到獨立一列'}).click();
  await expect(review).toHaveAttribute('data-lane','1');
  expect((await saved(page)).projects[0].phases).toEqual(before.projects[0].phases);
});

test('a conflicting row schedules after the destination without a preliminary date edit',async({page})=>{
  const initial=structuredClone(model);
  initial.projects[0].phases[0].end='2028-02-12';
  await mount(page,initial);
  const before=await saved(page);
  const from=await point(stage(page,'brief').locator('[data-role="phase-bar"]'));
  const to=await point(stage(page,'review').locator('[data-role="phase-bar"]'));
  await page.mouse.move(from.x,from.y);
  await page.mouse.down();
  await page.mouse.move(from.x,to.y,{steps:6});
  await expect(page.locator('.picture-order-guide')).toContainText('review · 2028-02-23 → 2028-04-02');
  await expect(page.locator('.picture-order-source')).toHaveClass(/snapped/);
  await page.mouse.up();
  await expect(stage(page,'brief')).toHaveAttribute('data-lane','0');
  expect((await saved(page)).projects[0].phases.map(f=>[f.id,f.start,f.end])).toEqual([
    ['review','2028-02-02','2028-02-22'],['brief','2028-02-23','2028-04-02']]);
  await clickAction(page,'undo');
  expect(await saved(page)).toEqual(before);
});

test('insert after a task across projects, shift just the overlapping successor and undo together',async({page})=>{
  const initial=structuredClone(model);
  const project=initial.projects[1];
  project.phases[1].start='2028-01-30';
  project.phases[1].end='2028-02-04';
  Object.assign(project.phases[1],{milestone:'QA',milestoneDateMode:'end'});
  project.phases.push(task('later','2028-03-01','2028-03-15'));
  project.pictureRows=[project.phases.map(f=>f.id)];
  Object.assign(initial.projects[0].phases[0],{progress:55,status:'進行中',milestoneDate:'2028-01-15'});
  await mount(page,initial);
  const before=await saved(page);
  const bar=id=>stage(page,id).locator('[data-role="phase-bar"]');
  const from=await point(bar('brief')),to=await point(bar('build-one'));
  await page.mouse.move(from.x,from.y);
  await page.mouse.down();
  await page.mouse.move(from.x,from.y+6);
  await page.mouse.move(to.x,to.y,{steps:5});
  const ghost=page.locator('.picture-shift-bar');
  await expect(ghost).toHaveCount(1);
  await expect(ghost).toHaveAttribute('data-task-id','build-two');
  const expectedX=await stage(page,'build-two').evaluate(el=>{
    const svg=el.ownerSVGElement,matrix=svg.getScreenCTM();
    return svg.xAtDate('2028-02-11')*matrix.a+matrix.e;
  });
  expect(Math.abs((await ghost.boundingBox()).x-expectedX)).toBeLessThan(2);
  await expect(page.locator('.picture-deadline-warning')).toContainText('brief · 2028-01-15');
  await expect(page.locator('.picture-deadline-line')).toHaveCount(1);
  expect(await saved(page)).toEqual(before);
  await page.keyboard.press('Escape');
  await page.mouse.up();
  await expect(ghost).toHaveCount(0);
  expect(await saved(page)).toEqual(before);
  await drag(page,from,to);
  const after=await saved(page);
  expect(after.projects[1].phases.map(f=>[f.id,f.start,f.end])).toEqual([
    ['build-one','2028-01-10','2028-01-25'],['brief','2028-01-26','2028-02-10'],
    ['build-two','2028-02-11','2028-02-16'],['later','2028-03-01','2028-03-15']]);
  expect(after.projects[1].phases[1]).toMatchObject({id:'brief',progress:55,status:'進行中',milestoneDate:'2028-01-15'});
  await expect(stage(page,'build-two').locator('[data-role="milestone"]')).toHaveAttribute('data-date','2028-02-16');
  const picture=await download(page,'svg');
  expect(picture).toContain('data-date="2028-02-16"');
  expect(picture).not.toMatch(/picture-shift|picture-deadline/);
  await expect(stage(page,'brief')).toHaveAttribute('data-lane','0');
  await clickAction(page,'undo');
  expect(await saved(page)).toEqual(before);
});

for (const offset of [0,7]) test(`a horizontal drop ${offset ? 'just past' : 'on'} a short task in the same row sequences it`,async({page})=>{
  const initial=structuredClone(model);
  initial.projects[0].pictureRows=[['brief','review']];
  for(const f of initial.projects[0].phases) Object.assign(f,{status:'進行中',progress:50});
  const second=initial.projects[0].phases[1];
  second.end=second.start;
  await mount(page,initial);
  const bar=id=>stage(page,id).locator('[data-role="phase-bar"]');
  const from=await point(bar('brief')),to=await point(bar('review'));
  if(offset){const box=await bar('review').boundingBox();to.x=box.x+box.width+offset;}
  await page.mouse.move(from.x,from.y);
  await page.mouse.down();
  await page.mouse.move(to.x,to.y,{steps:8});
  await expect(page.locator('.picture-order-guide')).toContainText(/review.*2028-02-03/);
  await page.mouse.up();
  await expect(stage(page,'brief')).toHaveAttribute('data-start','2028-02-03');
  await expect(stage(page,'review')).toHaveAttribute('data-lane',await stage(page,'brief').getAttribute('data-lane'));
  await page.reload();
  await clickAction(page,'simple');
  await expect(stage(page,'brief')).toHaveAttribute('data-start','2028-02-03');
});

test('copying a project preserves its row layout with independent task identities',async({page})=>{
  const initial=structuredClone(model);
  initial.projects[0].pictureTaskLayout='ordered';
  initial.projects[0].pictureRows=[['review','brief']];
  await mount(page,initial);
  await label(page,'plan').click();
  await expect(page.locator('#editor')).toBeHidden();
  const modifier=await page.evaluate(()=>/Mac/.test(navigator.platform)?'Meta':'Control');
  await page.keyboard.press(modifier+'+c');
  await page.keyboard.press(modifier+'+v');
  const projects=(await saved(page)).projects;
  expect(projects).toHaveLength(4);
  const copy=projects[1];
  expect(copy.pictureRows).toEqual([[copy.phases[1].id,copy.phases[0].id]]);
  expect(copy.phases[0].id).not.toBe('brief');
  expect(projects[0].pictureRows).toEqual([['review','brief']]);
  await expect(stage(page,copy.phases[1].id)).toHaveAttribute('data-lane','0');
});

test('joining a third task preserves the destination row anchor and the intervening row',async({page})=>{
  const initial=structuredClone(model);
  const project=initial.projects[0];
  project.pictureTaskLayout='ordered';
  project.phases.splice(1,0,task('middle','2028-02-10','2028-02-20'));
  project.phases.push(task('last','2028-03-01','2028-03-16'));
  project.pictureRows=[['review','brief']];
  await mount(page,initial);
  const middle=stage(page,'middle'), brief=stage(page,'brief'), last=stage(page,'last');
  await expect(middle).toHaveAttribute('data-lane','0');
  await expect(brief).toHaveAttribute('data-lane','1');
  await last.press('Shift+F10');
  await page.getByRole('menuitem',{name:'併入上一列'}).click();
  await expect(last).toHaveAttribute('data-lane','1');
  await expect(middle).toHaveAttribute('data-lane','0');
  expect((await saved(page)).projects[0].pictureRows).toEqual([['review','brief','last']]);
});

test('an off-center grab keeps its offset and a snapped row tolerates small pointer reversals',async({page})=>{
  const initial=structuredClone(model);
  initial.projects[0].pictureTaskLayout='ordered';
  await mount(page,initial);
  const before=await saved(page);
  const sourceBar=stage(page,'brief').locator('[data-role="phase-bar"]');
  await sourceBar.hover();
  const bounds=node=>node.getBoundingClientRect().toJSON();
  const source=await sourceBar.evaluate(bounds);
  const target=await stage(page,'review').locator('[data-role="phase-bar"]').evaluate(bounds);
  const x=source.x+source.width/2;
  const grab=source.height*.22;
  const y=source.y+grab;
  const guide=page.locator('.picture-order-guide');
  const ghost=page.locator('.picture-order-source');
  await page.mouse.move(x,y);
  await page.mouse.down();
  await page.mouse.move(x,y+7);
  await expect(ghost).toBeVisible();
  expect(Math.abs((await ghost.boundingBox()).y-source.y-7)).toBeLessThan(1.5);
  const center=target.y+target.height/2;
  await page.mouse.move(x,Math.ceil(center-target.height*.38),{steps:6});
  await expect(guide).toHaveAttribute('data-edge','join');
  const alignmentError=async()=>{
    const box=await ghost.boundingBox();
    return Math.abs(box.y+box.height/2-center);
  };
  await expect.poll(alignmentError).toBeLessThan(1);
  await page.mouse.move(x,center+target.height*.39);
  await expect(guide).toHaveAttribute('data-edge','join');
  await expect.poll(alignmentError).toBeLessThan(1);
  await page.mouse.move(x,target.y+target.height*.95);
  await expect(guide).toHaveAttribute('data-edge','after');
  await expect(ghost).not.toHaveClass(/snapped/);
  const freeTop=target.y+target.height*.95-grab;
  await expect.poll(async()=>Math.abs((await ghost.boundingBox()).y-freeTop)).toBeLessThan(1.6);
  await page.mouse.move(x,target.y+target.height*.05);
  await expect(guide).toHaveAttribute('data-edge','before');
  await page.mouse.move(x,center);
  await expect(guide).toHaveAttribute('data-edge','join');
  await page.mouse.move(x,y+2);
  await expect(guide).toBeHidden();
  await page.mouse.up();
  await expect(ghost).toBeHidden();
  expect(await saved(page)).toEqual(before);
});

test('pull a block down and drag it back into the empty slot of its original three-task row',async({page})=>{
  const initial=structuredClone(model);
  initial.projects[0].phases.push(task('ship','2028-03-04','2028-03-23'));
  await mount(page,initial);
  const before=await saved(page);
  const brief=stage(page,'brief'),review=stage(page,'review'),ship=stage(page,'ship');
  const bar=brief.locator('[data-role="phase-bar"]');
  const start=await point(bar);
  await drag(page,start,{x:start.x,y:start.y+8});
  await expect(review).toHaveAttribute('data-lane','0');
  await expect(ship).toHaveAttribute('data-lane','0');
  await expect(brief).toHaveAttribute('data-lane','1');

  const from=await point(bar);
  const slot=await point(review.locator('[data-role="phase-bar"]'),.82);
  await drag(page,from,{x:from.x,y:slot.y});
  for(const block of [brief,review,ship]) await expect(block).toHaveAttribute('data-lane','0');
  const result=await saved(page);
  for(const original of before.projects[0].phases) {
    expect(result.projects[0].phases.find(task=>task.id===original.id)).toMatchObject(original);
  }
  await clickAction(page,'undo');
  await expect(brief).toHaveAttribute('data-lane','1');
  await clickAction(page,'redo');
  await page.reload();
  await clickAction(page,'simple');
  for(const block of [brief,review,ship]) await expect(block).toHaveAttribute('data-lane','0');
});

test('a block moved down into another project can be dragged straight back into its original row',async({page})=>{
  await mount(page);
  const original=await saved(page);
  const brief=stage(page,'brief');
  const bar=brief.locator('[data-role="phase-bar"]');
  await drag(page,await point(bar),await point(label(page,'empty')));
  const moved=await saved(page);
  const from=await point(bar);
  const slot=await point(stage(page,'review').locator('[data-role="phase-bar"]'));
  await drag(page,from,{x:from.x,y:slot.y});
  await expect(brief).toHaveAttribute('data-lane','0');
  await expect(stage(page,'review')).toHaveAttribute('data-lane','0');
  const after=await saved(page);
  expect(after.projects[2].phases).toEqual([]);
  expect(after.projects[0].phases.find(f=>f.id==='brief')).toMatchObject(original.projects[0].phases[0]);
  await clickAction(page,'undo');
  expect(await saved(page)).toEqual(moved);
});

test('the example roadmap accepts a return drag from the end of a separated task bar',async({page})=>{
  await mount(page,example);
  const before=await saved(page);
  const [first,second]=before.projects[0].phases;
  const block=stage(page,second.id),peer=stage(page,first.id);
  const bar=block.locator('[data-role="phase-bar"]');
  await bar.click({button:'right'});
  await page.getByRole('menuitem',{name:'移到獨立一列'}).click();
  await expect(block).toHaveAttribute('data-lane','1');
  const box=await bar.evaluate(node=>node.getBoundingClientRect().toJSON());
  const grab={x:box.right-3,y:box.y+box.height/2};
  const slot=await point(peer.locator('[data-role="phase-bar"]'));
  await drag(page,grab,{x:grab.x,y:slot.y});
  await expect(block).toHaveAttribute('data-lane','0');
  await expect(peer).toHaveAttribute('data-lane','0');
  expect((await saved(page)).projects[0].phases).toEqual(before.projects[0].phases);
});

test('a slow diagonal drag tracks the pointer horizontally and settles onto the destination row',async({page})=>{
  const initial=structuredClone(model);
  initial.projects[0].pictureTaskLayout='ordered';
  await mount(page,initial);
  const original=await saved(page);
  const brief=stage(page,'brief');
  const bar=brief.locator('[data-role="phase-bar"]');
  await bar.hover();
  const rect=node=>node.getBoundingClientRect().toJSON();
  const source=await bar.evaluate(rect);
  const pickup={x:Math.round(source.x+source.width*.4),y:Math.round(source.y+source.height*.3)};
  const target=await stage(page,'review').locator('[data-role="phase-bar"]').evaluate(rect);
  const x=pickup.x+45,y=Math.round(target.y+target.height*.57);
  await page.mouse.move(pickup.x,pickup.y);
  await page.mouse.down();
  await page.mouse.move(pickup.x+9,pickup.y+1,{steps:5});
  await expect(page.locator('.picture-date-preview')).toBeVisible();
  await page.mouse.move(x,y,{steps:12});
  await expect(page.locator('.picture-order-guide')).toHaveAttribute('data-edge','join');
  await expect(page.locator('.picture-date-preview')).toBeHidden();
  const ghost=await page.locator('.picture-order-source').boundingBox();
  expect(Math.abs(ghost.x-source.x-(x-pickup.x))).toBeLessThan(1.5);
  const preview=page.locator('.picture-order-source');
  await expect.poll(async()=>{
    const box=await preview.boundingBox();
    return Math.abs(box.y+box.height/2-(target.y+target.height/2));
  }).toBeLessThan(1.5);
  await page.mouse.up();
  await expect(brief).toHaveAttribute('data-lane','0');
  await expect(stage(page,'review')).toHaveAttribute('data-lane','0');
  expect((await saved(page)).projects[0].phases).toEqual(original.projects[0].phases);
});
