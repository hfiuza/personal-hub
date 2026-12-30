// Tools that look across everything.
import { localDate, localTime, norm } from '../../public/core.js';
import { all } from '../db.js';
import { bad } from '../errors.js';
import { eventsBetween } from './events.js';
import { PAGES, TASKS, projects } from './lookup.js';
import { linked, showEvent, showTask } from './show.js';

export const overviewTools = {
  async get_overview(env, a, tz, at) {
    const today = localDate(tz),
      ps = await projects(env),
      n = Object.fromEntries(
        (
          await all(
            env,
            `SELECT project_id p, COUNT(*) n FROM tasks WHERE deleted_at=0 AND status NOT IN ('done','canceled') GROUP BY 1`,
          )
        ).map(x => [x.p, x.n]),
      ),
      show = p => ({
        key: p.key,
        name: p.name,
        status: p.status,
        kind: p.kind,
        open_tasks: n[p.id] || 0,
        pages: pn[p.id] || undefined,
        target_date: p.target_date || undefined,
      });
    const pn = Object.fromEntries(
        (
          await all(
            env,
            `SELECT CASE WHEN project_id<>'' THEN project_id ELSE initiative_id END k, COUNT(*) n FROM pages WHERE deleted_at=0 AND parent_id='' GROUP BY 1`,
          )
        ).map(x => [x.k, x.n]),
      ),
      live = ps.filter(p => p.status !== 'archived');
    return {
      today,
      now: localTime(tz),
      time_zone: tz,
      initiatives: (await all(env, 'SELECT * FROM initiatives WHERE deleted_at=0 ORDER BY sort')).map(i => ({
        name: i.name,
        status: i.status,
        target_date: i.target_date || undefined,
        own_pages: pn[i.id] || undefined,
        projects: live.filter(p => p.initiative_id === i.id).map(show),
      })),
      pages_not_placed_yet: pn[''] || undefined,
      projects_without_initiative: live.filter(p => !p.initiative).map(show),
      archived_projects: ps.filter(p => p.status === 'archived').map(p => p.name),
      calendars: (await all(env, 'SELECT name, error FROM calendars')).map(c => ({
        name: c.name,
        problem: c.error || undefined,
      })),
      overdue_or_due_today: (
        await all(
          env,
          TASKS +
            ` AND t.status NOT IN ('done','canceled') AND t.deadline<>'' AND t.deadline<=? ORDER BY t.deadline, t.priority=0, t.priority LIMIT 40`,
          today,
        )
      ).map(t => showTask(t, at)),
      events_today: (await eventsBetween(env, today, today, tz)).map(e => showEvent(e, tz)),
    };
  },
  async search(env, a, tz, at) {
    const q = '%' + String(a.query || bad('Give some words')).replace(/[\\%_]/g, '\\$&') + '%';
    return {
      tasks: (
        await all(
          env,
          TASKS +
            ` AND (t.title LIKE ?1 ESCAPE '\\' OR t.notes LIKE ?1 ESCAPE '\\' OR t.labels LIKE ?1 ESCAPE '\\' OR t.id IN (SELECT task_id FROM comments WHERE body LIKE ?1 ESCAPE '\\')) ORDER BY t.done_at>0, t.updated_at DESC LIMIT 40`,
          q,
        )
      ).map(t => showTask(t, at)),
      pages: (
        await all(
          env,
          PAGES +
            ` AND (p.title LIKE ?1 ESCAPE '\\' OR p.body LIKE ?1 ESCAPE '\\' OR p.tags LIKE ?1 ESCAPE '\\' OR p.props LIKE ?1 ESCAPE '\\') ORDER BY p.title LIKE ?1 ESCAPE '\\' DESC, p.updated_at DESC LIMIT 30`,
          q,
        )
      ).map(p => linked(p, at)),
      projects: (await projects(env))
        .filter(p => norm(p.name + p.summary).includes(norm(a.query)))
        .map(p => p.name),
      events: (
        await all(
          env,
          `SELECT * FROM events WHERE pending<>'delete' AND (title LIKE ?1 ESCAPE '\\' OR notes LIKE ?1 ESCAPE '\\' OR location LIKE ?1 ESCAPE '\\') ORDER BY ABS(julianday(start)-julianday('now')) LIMIT 20`,
          q,
        )
      ).map(e => showEvent(e, tz)),
    };
  },
};
