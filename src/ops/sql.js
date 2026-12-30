// Statements built from an object of checked fields. Field names come from fields.js, never from a request.

export const update = (env, table, id, f) =>
  env.DB.prepare(
    `UPDATE ${table} SET ${Object.keys(f)
      .map(k => k + '=?')
      .join()} WHERE id=?`,
  ).bind(...Object.values(f), id);

export const insert = (env, table, f) =>
  env.DB.prepare(
    `INSERT INTO ${table}(${Object.keys(f).join()}) VALUES(${Object.keys(f)
      .map(() => '?')
      .join()})`,
  ).bind(...Object.values(f));
