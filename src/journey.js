// What the Journey is drawn from: tasks done and added, per day and project.
import { MINUTE, localDate, localTime, zonedToUtc } from '../public/core.js';
import { monthStart, weekStart } from '../public/journey.js';
import { all, kvGet, timezone } from './db.js';

/**
 * Notes in knowledge projects and deleted tasks don't count. `closed` is what left the open list:
 * a repeating task done today is `done` but not `closed`. Days follow today's distance from UTC,
 * so around a clock change an hour near midnight can land on the next day.
 */
const COUNTED = `t AS (
  SELECT tasks.*, date((done_at+?2)/1000,'unixepoch') done_day FROM tasks
  JOIN projects p ON p.id=project_id AND p.kind='tasks' AND p.deleted_at=0
  WHERE tasks.deleted_at=0
)`;
const TOTALS = `
WITH ${COUNTED}, x AS (
  SELECT done_day day, project_id project, status='done' done,
    status='done' AND deadline<>'' AND done_day<=deadline ontime, 1 closed, 0 added
  FROM t WHERE done_at>=?1 AND status IN ('done','canceled')
  UNION ALL
  SELECT date((c.at+?2)/1000,'unixepoch'), project_id, 1,
    c.due_date<>'' AND date((c.at+?2)/1000,'unixepoch')<=c.due_date, 0, 0
  FROM completions c JOIN t ON t.id=c.task_id WHERE c.repeated=1 AND c.at>=?1
  UNION ALL
  SELECT date((created_at+?2)/1000,'unixepoch'), project_id, 0, 0, 0, 1 FROM t WHERE created_at>=?1
)
SELECT day, project, SUM(done) done, SUM(ontime) ontime, SUM(closed) closed, SUM(added) added
FROM x GROUP BY day, project ORDER BY day`;

/** Each task done in a period, newest first; a repeating one once for every time. */
const DONE = `
WITH ${COUNTED}, x AS (
  SELECT id, title, project_id project, done_day day, done_at at, 0 repeated
  FROM t WHERE done_at>=?1 AND status='done'
  UNION ALL
  SELECT t.id, title, project_id, date((c.at+?2)/1000,'unixepoch'), c.at, 1
  FROM completions c JOIN t ON t.id=c.task_id WHERE c.repeated=1 AND c.at>=?1
)
SELECT * FROM x WHERE day BETWEEN ?3 AND ?4 AND (?5='' OR project=?5) ORDER BY at DESC LIMIT 300`;

/**
 * `start` is where the long road begins. Weeks and months count from their own first day, so the first
 * ones need the days before it too: `since` is the start of the week that holds the 1st of that month.
 */
async function clock(env) {
  const tz = await timezone(env),
    now = Date.now(),
    start = localDate(tz, +(await kvGet(env, 'journey_start'))),
    here = Date.parse(`${localDate(tz, now)}T${localTime(tz, now)}:00Z`);
  return {
    start,
    since: zonedToUtc(weekStart(monthStart(start)), '00:00', tz),
    offset: here - Math.floor(now / MINUTE) * MINUTE,
  };
}

export async function journey(env) {
  const { start, since, offset } = await clock(env);
  return { v: (await kvGet(env, 'v')) || '0', start, days: await all(env, TOTALS, since, offset) };
}

export async function journeyTasks(env, from, to, project) {
  const { since, offset } = await clock(env);
  return all(env, DONE, since, offset, from, to, project);
}
