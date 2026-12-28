---
"workers-qb": minor
---

Fix queries that returned or stored wrong data, `DOQB` transactions and skipped hooks.

- Multiple row inserts match values by column name instead of position. Rows with different columns now throw.
- Whitespace and question marks inside string literals, quoted identifiers and comments are preserved. This also fixes migrations with `--` comments. Custom adapters opt in by setting `dialect`.
- Queries created from the same `SelectBuilder` no longer share their subqueries.
- `count()` and `paginate()` count the resulting rows of queries with `groupBy`, `having`, `distinct`, set operations or aggregates. They also work with `orderBy` in PostgreSQL, where the total is now a number.
- `DOQB.transaction()` uses `transactionSync()`. It always failed before.
- `beforeQuery` and `afterQuery` run in `PGQB`, D1 batches and D1 transactions. `beforeQuery` also runs in lazy `DOQB` queries.
- `SelectBuilder` conditions can reuse numbered parameters, such as `?1`. Each number is bound to the value it received, also when mixed with `?`, subqueries or `Raw` values.
- Hooks receive the right type for `WITH ... DELETE` and queries that start with a comment. A `SELECT` with a CTE that changes data has the type of that change.
- `explain()` works with numbered parameters in several clauses.
- `whereIn()` and `whereNotIn()` work with non-text columns in PostgreSQL.
- `SelectBuilder` is exported, and the package defines `exports`.

## Upgrade notes

- `whereIn()` with an empty list matches no rows. It used to be ignored, returning every row. Use `.when(ids.length, (q) => q.whereIn('id', ids))` to keep the old behavior.
- Create the query builder with `new DOQB(ctx.storage)` to use `transaction()`. `new DOQB(ctx.storage.sql)` still works for everything else.
- In object conditions that only have numbered parameters, `?1` is always the first of `params`, `?2` the second, and so on. It used to depend on the order of appearance when `params` had a `Raw` value. When mixed with `?`, each `?` takes the parameter at its position, and the numbers share the remaining ones in ascending order.
- A subquery inside the list of `whereIn()`, as in `whereIn('id', [subquery])`, is compared with all its rows in D1 and Durable Objects, instead of only the first. Prefer `.where('id IN ?', subquery)`.
- `.fields('count(*)').count()` returns 1, the number of rows of that query. Use `.count()` without `fields` to count the rows of the table.
- Hooks that were registered in `PGQB`, or in a `D1QB` that runs batches, start being called. `afterQuery` hooks must return the result.
- The CommonJS file is now `dist/index.cjs`. Imports of `workers-qb` aren't affected, but files inside `dist` can no longer be imported directly.
