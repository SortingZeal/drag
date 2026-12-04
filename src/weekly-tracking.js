import { isValidDate, taskProgress } from './model.js';
import { statusKind } from './task-glyphs.js';

const kinds = ['blocked', 'overdue', 'unconfirmed', 'onHold', 'pending', 'due', 'unreported', 'reported'];
export const reviewLabels = {
  all: ['全部追蹤項目', 'All review items'],
  pending: ['本期待回報', 'Awaiting update'],
  reported: ['本期已回報', 'Reported'],
  blocked: ['受阻', 'Blocked'],
  onHold: ['暫緩', 'On hold'],
  due: ['本週到期', 'Due this week'],
  overdue: ['已逾期', 'Overdue'],
  unconfirmed: ['到期待確認', 'Past due, unconfirmed'],
  unreported: ['完成度未填', 'No percentage entered'],
};

export function localDate(date) {
  return [String(date.getFullYear()).padStart(4, '0'), String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0')].join('-');
}

export function reviewRange(period, today = new Date(), from, to) {
  const start = new Date(today), end = new Date(today);
  if (period === 'all') return {period, from: null, to: null};
  if (period === 'custom' && isValidDate(from) && isValidDate(to) && from <= to) {
    return {period, from, to};
  }
  if (period === 'lastWeek') {
    start.setDate(start.getDate() - 7);
    end.setDate(end.getDate() - 7);
  }
  if (period === 'month') {
    start.setDate(1);
    end.setMonth(end.getMonth() + 1, 0);
  } else {
    start.setDate(start.getDate() - (start.getDay() + 6) % 7);
    end.setDate(end.getDate() + (7 - end.getDay()) % 7);
  }
  return {period, from: localDate(start), to: localDate(end)};
}

export function weeklyEntries(projects, filter = 'all', today = new Date(), range = reviewRange('week', today)) {
  const start = localDate(today);
  const historical = Boolean(range.to && (range.to < start || range.from > start));
  const entries = [];
  projects.forEach(({ name, phases }, project) => {
    phases.forEach((task, phase) => {
      const history = Array.isArray(task.trackingReports) ? task.trackingReports.filter(report =>
        report && isValidDate(report.date) && ['update','confirm'].includes(report.kind)).sort((a,b) => a.date.localeCompare(b.date)) : [];
      const reports = history.filter(report => (!range.from || report.date >= range.from) && (!range.to || report.date <= range.to));
      const latest = reports.at(-1);
      if (historical && !latest) return;
      const progress = taskProgress(historical ? latest.progress : task.progress);
      if (progress === 100 && !latest) return;
      const end = historical ? latest.end : task.open_end ? null : task.end;
      const status = historical ? latest.status : task.status;
      const reasons = [];
      const phaseStatus = statusKind(status);
      if (progress !== 100 && (phaseStatus === 'blocked' || phaseStatus === 'onHold')) reasons.push(phaseStatus);
      const asOf = historical ? range.to : start;
      if (progress !== 100 && end && end < asOf) reasons.push(progress === null ? 'unconfirmed' : 'overdue');
      else if (progress !== 100 && end && (!range.to || end <= range.to)) reasons.push('due');
      if (progress === null) reasons.push('unreported');
      const overlaps = (!range.to || task.start <= range.to) && (!range.from || !end || end >= range.from);
      if (!latest && !reasons.length && !overlaps && range.period !== 'all') return;
      reasons.push(latest ? 'reported' : 'pending');
      if (filter !== 'all' && !reasons.includes(filter)) return;
      entries.push({ project, phase, projectName: name, task, progress, status, end,
        title: historical ? latest.label : task.label, historical, reports, lastReport: historical ? latest : history.at(-1),
        kind: reasons[0], reasons });

    });
  });
  return entries.sort((a, b) => {
    const priority = (a.kind ? kinds.indexOf(a.kind) : kinds.length) - (b.kind ? kinds.indexOf(b.kind) : kinds.length);
    if (priority) return priority;
    if (!a.end || !b.end) return Number(!a.end) - Number(!b.end);
    return a.end.localeCompare(b.end);
  });
}
