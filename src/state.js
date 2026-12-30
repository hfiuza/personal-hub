// What the app loads: everything it shows, in one reply, plus the parts it asks for separately.
import { all, kvGet, timezone } from './db.js';
import { driveState } from './drive/client.js';
import { json } from './http.js';

const TASK_FIELDS =
  'id,num,project_id,parent_id,title,notes,status,priority,labels,section,due_date,due_time,deadline,duration,repeat,repeat_text,remind_before,sort,created_at,updated_at,done_at';
const readTask = t => ({
  ...t,
  labels: JSON.parse(t.labels),
  repeat: t.repeat ? JSON.parse(t.repeat) : null,
});
/** Everything on screen, or 204 when the app already has version `v`. */
export async function state(req, env) {
  const v = (await kvGet(env, 'v')) || '0',
    url = new URL(req.url);
  if (url.searchParams.get('v') === v) return new Response(null, { status: 204 });
  const [ini, pro, open, done, ev, cal, con, the, pag] = (
    await env.DB.batch(
      [
        `SELECT id,name,summary,color,status,target_date,sort FROM initiatives WHERE deleted_at=0 ORDER BY sort`,
        `SELECT id,key,name,summary,color,status,target_date,initiative_id,kind,sort FROM projects WHERE deleted_at=0 ORDER BY sort`,
        `SELECT ${TASK_FIELDS},(SELECT COUNT(*) FROM comments WHERE task_id=tasks.id) comments FROM tasks WHERE deleted_at=0 AND status NOT IN ('done','canceled')`,
        `SELECT ${TASK_FIELDS},(SELECT COUNT(*) FROM comments WHERE task_id=tasks.id) comments FROM tasks WHERE deleted_at=0 AND status IN ('done','canceled') ORDER BY done_at DESC LIMIT 200`,
        `SELECT cal,id,title,start,end,all_day,location,notes,series,rrule,guests,locked,link,pending FROM events WHERE pending<>'delete' AND end>=strftime('%Y-%m-%d','now','-31 days') ORDER BY start LIMIT 2500`,
        `SELECT id,name,role,error,synced_at,page_token<>'' loading FROM calendars ORDER BY rowid`,
        `SELECT * FROM conflicts ORDER BY at DESC LIMIT 50`,
        `SELECT id,name,color,icon,sort FROM themes WHERE deleted_at=0 ORDER BY sort`,
        `SELECT id,theme_id,parent_id,project_id,initiative_id,title,excerpt,tags,props,pinned,sort,rev,body_at,created_at,updated_at FROM pages WHERE deleted_at=0 ORDER BY sort`,
      ].map(s => env.DB.prepare(s)),
    )
  ).map(r => r.results);
  return json({
    v,
    tz: await timezone(env),
    initiatives: ini,
    projects: pro,
    tasks: [...open, ...done].map(readTask),
    events: ev,
    calendars: cal,
    conflicts: con.map(c => ({ ...c, data: JSON.parse(c.data) })),
    themes: the,
    pages: pag.map(p => ({ ...p, tags: JSON.parse(p.tags), props: JSON.parse(p.props) })),
    drive: await driveState(env),
  });
}

export const comments = (env, taskId) =>
  all(
    env,
    'SELECT id,body,file_name,file_url,created_at FROM comments WHERE task_id=? ORDER BY created_at',
    taskId,
  );

/** Finished tasks, newest first, 50 at a time. */
export async function doneTasks(env, { before, text, project }) {
  const rows = await all(
    env,
    `SELECT ${TASK_FIELDS} FROM tasks WHERE deleted_at=0 AND done_at>0 AND done_at<?1 AND (?2='' OR instr(lower(title||' '||notes),lower(?2))) AND (?3='' OR project_id=?3) ORDER BY done_at DESC LIMIT 50`,
    before,
    text,
    project,
  );
  return rows.map(readTask);
}

/** Page texts changed after a point, oldest first, 40 at a time. */
export const pageBodies = (env, at, id) =>
  all(
    env,
    'SELECT id,body,rev,body_at FROM pages WHERE deleted_at=0 AND (body_at,id)>(?,?) ORDER BY body_at,id LIMIT 40',
    at,
    id,
  );

export const pageVersions = (env, pageId) =>
  all(
    env,
    'SELECT id,title,reason,at,length(body) size FROM page_versions WHERE page_id=? ORDER BY at DESC',
    pageId,
  );

export const pageVersion = (env, id) => all(env, 'SELECT body FROM page_versions WHERE id=?', id);
