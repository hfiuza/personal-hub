// What the Journey is drawn from: tasks done and added per day and project, since the road began.
import { MINUTE, localDate, localTime, zonedToUtc } from '../public/core.js';
import { all, kvGet, timezone } from './db.js';

/**
 * Notes in knowledge projects and deleted tasks don't count. `closed` is what left the open list:
 * a repeating task done today is `done` but not `closed`. Days follow today's distance from UTC,
 * so around a clock change an hour near midnight can land on the next day.
 */
const SQL = `
WITH t AS (
  SELECT tasks.*, date((done_at+?2)/1000,'unixepoch') done_day FROM tasks
  JOIN projects p ON p.id=project_id AND p.kind='tasks' AND p.deleted_at=0
  WHERE tasks.deleted_at=0
), x AS (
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

export async function journey(env) {
  const tz = await timezone(env),
    now = Date.now(),
    start = localDate(tz, +(await kvGet(env, 'journey_start'))),
    clock = Date.parse(`${localDate(tz, now)}T${localTime(tz, now)}:00Z`),
    offset = clock - Math.floor(now / MINUTE) * MINUTE;
  return {
    v: (await kvGet(env, 'v')) || '0',
    start,
    days: await all(env, SQL, zonedToUtc(start, '00:00', tz), offset),
  };
}
