// The first ID anchors a row in project order. IDs refer only to this project.
export function pictureRows(project) {
  const available = new Set(project.phases.map(task => task.id));
  const rows = [];
  if (Array.isArray(project.pictureRows)) {
    for (const ids of project.pictureRows) {
      if (!Array.isArray(ids)) continue;
      const members = ids.filter(id => available.delete(id));
      if (members.length) rows.push(members);
    }
  }
  return rows;
}

export function detachPictureTask(project, taskId) {
  if (!Array.isArray(project.pictureRows)) return;
  const rows = pictureRows(project).map(row => row.filter(id => id !== taskId)).filter(row => row.length);
  if (rows.length) project.pictureRows = rows;
  else delete project.pictureRows;
}

export function placePictureTask(project, taskId, destination = []) {
  const targets = new Set(destination);
  const row = new Set();
  const remaining = [];
  for (const ids of pictureRows(project)) {
    const others = ids.filter(id => id !== taskId);
    if (others.some(id => targets.has(id))) {
      for (const id of others) row.add(id);
    } else if (others.length) remaining.push(others);
  }
  for (const id of destination) row.add(id);
  row.add(taskId);
  project.pictureRows = [...remaining, [...row]];
}

export function fitsPictureRow(a, b) {
  const barsApart = !a.barVisible || !b.barVisible || a.right <= b.left + .01 || b.right <= a.left + .01;
  const badgesApart = !a.badge || !b.badge || a.badge.x + a.badge.width + 4 <= b.badge.x || b.badge.x + b.badge.width + 4 <= a.badge.x;
  return barsApart && badgesApart;
}

export function layoutPictureRows(project, phases) {
  const membership = new Map();
  const entries = new Map(phases.map(entry => [entry.phase.id, entry]));
  for (const ids of pictureRows(project)) {
    const group = ids.map(id => entries.get(id)).filter(Boolean);
    for (const entry of group) membership.set(entry, group);
  }
  const lanes = [], automatic = [];
  for (const entry of phases) {
    const group = membership.get(entry);
    if (group && group[0] !== entry) continue;
    const choices = group || project.pictureTaskLayout === 'ordered' ? [] : automatic;
    for (const member of group || [entry]) {
      let lane = choices.find(index => lanes[index].every(other => group
        ? member.phase.end < other.phase.start || other.phase.end < member.phase.start
        : fitsPictureRow(member, other)));
      if (lane === undefined) {
        lane = lanes.length;
        lanes.push([]);
        choices.push(lane);
      }
      lanes[lane].push(member);
      member.lane = lane;
    }
  }
  return lanes;
}
