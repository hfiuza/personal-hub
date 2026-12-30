// Every change to the data goes through applyOps, whether it comes from the app or from Claude.
// Each op carries a unique id, so a retry is harmless.
import { all, bump, run } from '../db.js';
import { UserError } from '../errors.js';
import { eventOps } from './events.js';
import { pageOps } from './pages.js';
import { structureOps } from './structure.js';
import { taskOps } from './tasks.js';

const OPS = { ...taskOps, ...structureOps, ...pageOps, ...eventOps };

/** Applies ops in order. Returns [{id, error?}]; one bad op doesn't stop the rest. */
export async function applyOps(env, ops) {
  const out = [],
    fine = []; // few queries per change: the free plan limits them per request
  const seen = new Set(
    (
      await all(
        env,
        'SELECT id FROM op_log WHERE id IN (SELECT value FROM json_each(?))',
        JSON.stringify(ops.map(o => String(o?.id))),
      )
    ).map(x => x.id),
  );
  try {
    for (const op of ops) {
      if (!OPS[op?.op] || typeof op.id !== 'string' || !op.id) {
        out.push({ id: op?.id, error: 'Unknown change' });
        continue;
      }
      if (!seen.has(op.id))
        try {
          await OPS[op.op](env, op, Date.now());
          seen.add(op.id);
          fine.push(op.id);
        } catch (e) {
          if (!(e instanceof UserError)) throw e;
          out.push({ id: op.id, error: e.message });
          continue;
        }
      out.push({ id: op.id });
    }
  } finally {
    if (fine.length)
      await run(
        env,
        'INSERT OR IGNORE INTO op_log SELECT value, ?2 FROM json_each(?1)',
        JSON.stringify(fine),
        Date.now(),
      );
  }
  await bump(env);
  return out;
}
