import { env, runInDurableObject } from 'cloudflare:test'
import { Client } from 'pg'
import { describe, expect, it } from 'vitest'
import { D1QB, DOQB, FetchTypes, PGQB, QueryBuilderOptions, Raw, SelectBuilder } from '../../src'

// Awaiting the synchronous results of DOQB is harmless, so the same tests can run against every database
type AnyQB = D1QB
type Run = (test: (qb: AnyQB) => Promise<void>, options?: QueryBuilderOptions) => Promise<void>

const databases: Array<{ name: string; enabled: boolean; run: Run }> = [
  {
    name: 'D1QB',
    enabled: true,
    run: async (test, options) => test(new D1QB(env.DB, options)),
  },
  {
    name: 'DOQB',
    enabled: true,
    run: async (test, options) => {
      const stub = env.TEST_DO.get(env.TEST_DO.idFromName('databases'))
      await runInDurableObject(stub, async (_instance, state) => {
        await test(new DOQB(state.storage, options as QueryBuilderOptions<any>) as unknown as AnyQB)
      })
    },
  },
  {
    name: 'PGQB',
    enabled: env.PG_URL !== '',
    run: async (test, options) => {
      const qb = new PGQB(new Client({ connectionString: env.PG_URL }), options)
      await qb.connect()
      try {
        // Temporary tables are private to the connection
        await qb.db.query('SET search_path TO pg_temp')
        await test(qb as unknown as AnyQB)
      } finally {
        await qb.close()
      }
    },
  },
]

async function seed(qb: AnyQB) {
  await qb.createTable({ tableName: 'items', schema: 'name TEXT, n INTEGER' }).execute()
  await qb
    .insert({
      tableName: 'items',
      data: [
        { name: 'a', n: 1 },
        { name: 'a', n: 2 },
        { name: 'b', n: 3 },
      ],
    })
    .execute()
}

const numbers = (result: any) => result.results.map((row: any) => row.n)

for (const { name, enabled, run } of databases) {
  describe.skipIf(!enabled)(name, () => {
    describe('insert', () => {
      it('matches the values of every row by column name', () =>
        run(async (qb) => {
          await qb.createTable({ tableName: 'items', schema: 'name TEXT, n INTEGER' }).execute()
          await qb
            .insert({
              tableName: 'items',
              data: [
                { name: 'g', n: 8 },
                { n: 9, name: 'h' },
                { n: new Raw('5 + 5'), name: 'i' },
              ],
            })
            .execute()

          const result = await qb.fetchAll({ tableName: 'items', orderBy: 'n' }).execute()
          expect(result.results).toEqual([
            { name: 'g', n: 8 },
            { name: 'h', n: 9 },
            { name: 'i', n: 10 },
          ])
        }))
    })

    describe('literals', () => {
      it('keeps whitespace and question marks', () =>
        run(async (qb) => {
          await qb.createTable({ tableName: 'texts', schema: 'body TEXT, n INTEGER' }).execute()
          await qb
            .raw({ query: `INSERT INTO texts   (body, n)\n\n VALUES ('a  b?\n\n  c''s  d', ?)`, args: [1] })
            .execute()

          const found = await qb.select('texts').where(`body LIKE '%b?%  d' AND n = ?`, 1).one()
          expect(found.results).toEqual({ body: `a  b?\n\n  c's  d`, n: 1 })
        }))

      it('applies migrations with comments', () =>
        run(async (qb) => {
          const migrations = [
            {
              name: '0001',
              sql: `CREATE TABLE one (id INTEGER);
                -- what's   next?
                CREATE TABLE two (id INTEGER); /* it's   done? */`,
            },
          ]
          expect(await qb.migrations({ migrations }).apply()).toHaveLength(1)
          expect(await qb.migrations({ migrations }).apply()).toHaveLength(0)
          await qb.insert({ tableName: 'two', data: { id: 1 } }).execute()
          expect((await qb.select('two').count()).results?.total).toBe(1)
        }))
    })

    describe('conditions', () => {
      it('reuses numbered parameters', () =>
        run(async (qb) => {
          await seed(qb)
          const query = qb.select('items').orderBy('n')
          expect(numbers(await query.where('n = ?1 OR n = ?1 + 1', 2).all())).toEqual([2, 3])
          expect(numbers(await query.where('n >= ?1', 2).where('n <= ?1').all())).toEqual([2])
          expect(numbers(await query.where('n > ?1', 1).orWhere('n = ?1').all())).toEqual([1, 2, 3])
        }))

      it('does not share subqueries between queries with the same base', () =>
        run(async (qb) => {
          await seed(qb)
          const values = (n: number) => qb.select('items').fields('n').where('n = ?', n)
          const base = qb.select('items').where('n > ?', 0)
          const first = base.where('n IN ?', values(1))
          const second = base.where('n IN ?', values(2))

          expect(numbers(await first.all())).toEqual([1])
          expect(numbers(await second.all())).toEqual([2])

          const grouped = qb.select('items').fields('n').groupBy('n').having('n > ?', 0)
          const firstGroup = grouped.having('n IN ?', values(1))
          const secondGroup = grouped.having('n IN ?', values(2))
          expect(numbers(await firstGroup.all())).toEqual([1])
          expect(numbers(await secondGroup.all())).toEqual([2])
        }))

      it('matches nothing with an empty whereIn and everything with an empty whereNotIn', () =>
        run(async (qb) => {
          await seed(qb)
          expect(numbers(await qb.select('items').whereIn('n', []).all())).toEqual([])
          expect(numbers(await qb.select('items').whereIn(['n', 'name'], []).all())).toEqual([])
          expect(numbers(await qb.select('items').whereNotIn('n', []).orderBy('n').all())).toEqual([1, 2, 3])
        }))

      it('filters by lists', () =>
        run(async (qb) => {
          await qb.createTable({ tableName: 'pairs', schema: 'x TEXT, y TEXT' }).execute()
          const [ab, ac, bc] = [
            { x: 'a', y: 'b' },
            { x: 'a', y: 'c' },
            { x: 'b', y: 'c' },
          ] as const
          await qb.insert({ tableName: 'pairs', data: [ab, ac, bc] }).execute()

          const pairs = qb.select('pairs').orderBy(['x', 'y'])
          expect((await pairs.whereIn('y', ['b', 'z']).all()).results).toEqual([ab])
          expect((await pairs.whereNotIn('y', ['b', 'z']).all()).results).toEqual([ac, bc])
          const rows = [
            ['a', 'c'],
            ['b', 'b'],
          ]
          expect((await pairs.whereIn(['x', 'y'], rows).all()).results).toEqual([ac])
          expect((await pairs.whereNotIn(['x', 'y'], rows).all()).results).toEqual([ab, bc])
        }))
    })

    describe('lists of numbers', () => {
      it('filters numeric columns', () =>
        run(async (qb) => {
          await seed(qb)
          const items = qb.select('items').orderBy('n')
          expect(numbers(await items.whereIn('n', [1, 3]).all())).toEqual([1, 3])
          expect(numbers(await items.whereNotIn('n', [1, 3]).all())).toEqual([2])

          const rows = [
            ['a', 2],
            ['b', 1],
            ['b', 3],
          ]
          expect(numbers(await items.whereIn(['name', 'n'], rows).all())).toEqual([2, 3])
          expect(numbers(await items.whereNotIn(['name', 'n'], rows).all())).toEqual([1])
          // The alternatives stay grouped when combined with other conditions
          expect(numbers(await items.where('n < ?', 3).whereIn(['name', 'n'], rows).all())).toEqual([2])
          expect(numbers(await items.whereIn(['name', 'n'], rows).where('n < ?', 3).all())).toEqual([2])
          expect(numbers(await items.where('n = ?', 1).orWhere('n = ?', 3).whereIn('n', [2, 3]).all())).toEqual([3])
        }))
    })

    describe('long lists', () => {
      it('accepts as many values as parameters', () =>
        run(async (qb) => {
          await seed(qb)
          const items = qb.select('items').orderBy('n')
          const many = Array.from({ length: 100 }, (_, index) => index + 2)
          expect(numbers(await items.whereIn('n', many).all())).toEqual([2, 3])
          expect(numbers(await items.whereNotIn('n', many).all())).toEqual([1])
          const rows = many.map((n) => [n])
          expect(numbers(await items.whereIn(['n'], rows).all())).toEqual([2, 3])
          expect(numbers(await items.whereNotIn(['n'], rows).all())).toEqual([1])

          const rawRows = Array.from({ length: 150 }, (_, index) => [new Raw(`'a'`), new Raw(`${index + 2}`)])
          expect(numbers(await items.whereIn(['name', 'n'], rawRows).all())).toEqual([2])
          expect(numbers(await items.whereNotIn(['name', 'n'], rawRows).all())).toEqual([1, 3])
        }))
    })

    describe('conditions of a builder', () => {
      it.each([20, 21, 40])('can be reused in other queries with %i rows', (length) =>
        run(async (qb) => {
          await qb.createTable({ tableName: 'items', schema: 'id INTEGER PRIMARY KEY, name TEXT, n INTEGER' }).execute()
          const data = [1, 2, 3].map((id) => ({ id, name: 'a', n: id }))
          await qb.insert({ tableName: 'items', data }).execute()
          const rows = Array.from({ length }, (_, index) => ['a', index + 2])
          const { where } = qb.select('items').whereIn(['items.name', 'items.n'], rows).getOptions()
          const names = async () =>
            (await qb.select('items').fields('name').orderBy('id').all()).results?.map((row) => row.name)

          await qb
            .insert({
              tableName: 'items',
              data: data.map((row) => ({ ...row, name: 'x' })),
              onConflict: { column: 'id', data: { name: new Raw(`'a' || excluded.name`) }, where },
            })
            .execute()
          expect(await names()).toEqual(['a', 'ax', 'ax'])

          await qb.update({ tableName: 'items', data: { name: 'a' } }).execute()
          await qb.update({ tableName: 'items', data: { name: 'b' }, where }).execute()
          expect(await names()).toEqual(['a', 'b', 'b'])

          await qb.update({ tableName: 'items', data: { name: 'a' } }).execute()
          await qb.delete({ tableName: 'items', where: where! }).execute()
          expect(numbers(await qb.select('items').all())).toEqual([1])
        })
      )
    })

    describe('numbered parameters', () => {
      it('binds each number to the value it received', () =>
        run(async (qb) => {
          await seed(qb)
          const items = qb.select('items').orderBy('n')
          expect(numbers(await items.where('n > ?', 1).where('n = ?1', 3).where('n < ?', 9).all())).toEqual([3])
          expect(numbers(await items.whereIn('n', [2, 3]).where('n = ?1', 3).where('n < ?', 9).all())).toEqual([3])
          expect(numbers(await items.where('n = ?2', 3).where('n > ?1', 1).all())).toEqual([3])
          expect(numbers(await items.where('n = ?2 AND n > ?1', [1, 3]).all())).toEqual([3])
          expect(numbers(await items.where('n = ?5', 2).all())).toEqual([2])

          const subquery = qb.select('items').fields('n').where('n > ?', 1)
          expect(numbers(await items.where('n IN ?', subquery).where('n = ?1', 3).all())).toEqual([3])
          expect(numbers(await items.where('n = ?1', 3).where('n IN ?', subquery).where('n = ?1').all())).toEqual([3])
          const query = items.where('n > ?', 1).where('n = ?1', 3)
          expect((await query.count()).results?.total).toBe(1)
          expect(
            numbers(
              await qb
                .fetchAll({ tableName: 'items', where: { conditions: 'n = ?2 AND n > ?1', params: [new Raw('1'), 3] } })
                .execute()
            )
          ).toEqual([3])

          await qb
            .update({
              tableName: 'items',
              data: { name: 'z' },
              where: { conditions: 'n > ? AND n = ?1 AND n < ?', params: [1, 3, 9] },
            })
            .execute()
          expect(numbers(await qb.select('items').where('name = ?', 'z').all())).toEqual([3])
        }))
    })

    describe('count', () => {
      it('counts the rows that the query returns', () =>
        run(async (qb) => {
          await seed(qb)
          const names = qb.select('items').fields('name')
          const total = async (query: typeof names) => (await query.count()).results?.total

          expect(await total(names)).toBe(3)
          expect(await total(names.orderBy('name').limit(1).offset(1))).toBe(3)
          expect(await total(names.groupBy('name'))).toBe(2)
          expect(await total(names.groupBy('name').having('count(*) > ?', 1))).toBe(1)
          expect(await total(names.distinct())).toBe(2)
          expect(await total(names.unionAll(names.where('n = ?', 1)))).toBe(4)
          expect(await total(names.where('n > ?', 1).union(names.where('n = ?', 1)))).toBe(2)
          const cte = qb.select('big').with('big', qb.select('items').where('n > ?', 1))
          expect(await total(cte.fields('name').distinct())).toBe(2)
        }))

      it('counts the single row of an aggregate', () =>
        run(async (qb) => {
          await seed(qb)
          expect((await qb.select('items').fields('count(*) AS total_items').count()).results?.total).toBe(1)
          expect((await qb.select('items').fields(['max(n)', 'min(n)']).count()).results?.total).toBe(1)
          expect((await qb.select('items').fields(['upper(name)', 'n']).count()).results?.total).toBe(3)
          expect((await qb.select('items').fields('DISTINCT name').count()).results?.total).toBe(2)
        }))

      it('paginates grouped queries', () =>
        run(async (qb) => {
          await seed(qb)
          const result = await qb
            .select('items')
            .fields('name')
            .groupBy('name')
            .orderBy('name')
            .paginate({ page: 2, perPage: 1 })

          expect(result.results).toEqual([{ name: 'b' }])
          expect(result.pagination).toEqual({
            page: 2,
            perPage: 1,
            total: 2,
            totalPages: 2,
            hasNext: false,
            hasPrev: true,
          })
        }))
    })

    describe('hooks', () => {
      it('runs before and after each query', async () => {
        const calls: string[] = []
        await run(
          async (qb) => {
            await seed(qb)
            expect(numbers(await qb.select('items').where('n = ?', 1).all())).toEqual([2])
          },
          {
            beforeQuery: (query, type) => {
              calls.push(`before ${type}`)
              // Hooks of synchronous databases can't return a promise
              return (type === 'SELECT' ? { ...query, args: [2] } : undefined) as any
            },
            afterQuery: (result, query, duration) => {
              expect(duration).toBeGreaterThanOrEqual(0)
              calls.push(`after ${query.query.slice(0, 6)}`)
              return result
            },
          }
        )

        expect(calls).toEqual([
          'before RAW',
          'after CREATE',
          'before INSERT',
          'after INSERT',
          'before SELECT',
          'after SELECT',
        ])
      })

      it('cancels the query when the hook throws', () =>
        run(async (qb) => {
          await seed(qb)
          qb.beforeQuery(() => {
            throw new Error('not allowed')
          })
          await expect((async () => qb.delete({ tableName: 'items', where: 'n > 0' }).execute())()).rejects.toThrow(
            'not allowed'
          )
          qb.beforeQuery((() => undefined) as any)
          expect((await qb.select('items').count()).results?.total).toBe(3)
        }))
    })
  })
}

describe('D1QB batches', () => {
  it('runs the hooks for each query of a transaction', async () => {
    const qb = new D1QB(env.DB)
    await seed(qb)

    const calls: string[] = []
    qb.beforeQuery(async (query, type) => {
      calls.push(`before ${type}`)
      return type === 'SELECT' ? { ...query, args: [3] } : undefined
    })
    qb.afterQuery(async (result, query) => {
      calls.push(`after ${query.query.slice(0, 6)}`)
      return { ...result, hooked: true }
    })

    const results = await qb.transaction((tx) => [
      tx.update({ tableName: 'items', data: { name: 'c' }, where: { conditions: 'n = ?', params: 3 } }),
      tx.fetchOne({ tableName: 'items', where: { conditions: 'n = ?', params: 1 } }),
    ])

    expect(calls).toEqual(['before UPDATE', 'before SELECT', 'after UPDATE', 'after SELECT'])
    expect(results[1]).toMatchObject({ results: { name: 'c', n: 3 }, hooked: true })
  })

  it('does not run any query of the batch when a hook throws', async () => {
    const qb = new D1QB(env.DB)
    await seed(qb)
    qb.beforeQuery((_query, type) => {
      if (type === 'UPDATE') throw new Error('not allowed')
      return undefined as any
    })

    await expect(
      qb.transaction((tx) => [
        tx.delete({ tableName: 'items', where: 'n > 0' }),
        tx.update({ tableName: 'items', data: { n: 0 } }),
      ])
    ).rejects.toThrow('not allowed')
    expect((await qb.select('items').count()).results?.total).toBe(3)
  })
})

describe('DOQB lazy queries', () => {
  it('runs the beforeQuery hook', async () => {
    const stub = env.TEST_DO.get(env.TEST_DO.idFromName('lazy'))
    await runInDurableObject(stub, (_instance, state) => {
      const qb = new DOQB(state.storage)
      qb.createTable({ tableName: 'items', schema: 'n INTEGER' }).execute()
      qb.insert({ tableName: 'items', data: [{ n: 1 }, { n: 2 }] }).execute()
      qb.beforeQuery((query) => ({ ...query, args: [2] }))

      const rows = qb.select('items').where('n = ?', 1).execute({ lazy: true }) as unknown as Iterable<{ n: number }>
      expect([...rows]).toEqual([{ n: 2 }])
    })
  })
})

describe('SQLite syntax', () => {
  it('explains queries with numbered parameters in several clauses', async () => {
    const qb = new D1QB(env.DB)
    await seed(qb)
    const query = qb.select('items').fields('name').where('n > ?', 0).groupBy('name').having('count(*) > ?1', 1)
    expect((await query.explain()).results?.length).toBeGreaterThan(0)
    expect((await query.all()).results).toEqual([{ name: 'a' }])
  })

  it('accepts apostrophes in bracketed identifiers', async () => {
    const qb = new D1QB(env.DB)
    await env.DB.exec("CREATE TABLE quotes ([it's  here] INTEGER)")
    await env.DB.exec('INSERT INTO quotes VALUES (1), (2)')
    const query = qb.select('quotes').where("[it's  here] = ? AND 'x' = 'x'", 2)
    expect((await query.all()).results).toEqual([{ "it's  here": 2 }])
  })
})

describe.skipIf(env.PG_URL === '')('PostgreSQL syntax', () => {
  const pg = databases[2]!

  it('accepts nested comments', () =>
    pg.run(async (qb) => {
      await seed(qb)
      const query = qb.raw({
        query: `/* a /* b */ don't ? */ SELECT n FROM items WHERE n = ? AND 'x' = 'x'`,
        args: [2],
        fetchType: FetchTypes.ALL,
      })
      expect(numbers(await query.execute())).toEqual([2])
    }))

  it('filters by thousands of rows', () =>
    pg.run(async (qb) => {
      await seed(qb)
      const rows = Array.from({ length: 30_000 }, (_, index) => ['a', index + 2])
      const items = qb.select('items').orderBy('n')
      const start = Date.now()
      expect(numbers(await items.whereIn(['name', 'n'], rows).all())).toEqual([2])
      expect(numbers(await items.whereNotIn(['name', 'n'], rows).all())).toEqual([1, 3])
      expect(numbers(await items.whereIn(['items.name', 'items.n'], rows).where('n > ?', 0).all())).toEqual([2])

      // The columns can belong to a joined table
      await qb.createTable({ tableName: 'prices', schema: 'item INTEGER, price INTEGER' }).execute()
      await qb.insert({ tableName: 'prices', data: [{ item: 2, price: 5 }] }).execute()
      const joined = qb.select('items').join({ table: 'prices', on: 'items.n = prices.item' })
      const prices = [...Array.from({ length: 600 }, (_, index) => [index, -1]), [2, 5]]
      expect(numbers(await joined.whereIn(['n', 'price'], prices).all())).toEqual([2])
      expect(Date.now() - start).toBeLessThan(4000)
    }))

  it('runs long lists of rows once, also with columns of joined tables', () =>
    pg.run(async (qb) => {
      await qb.db.query('CREATE TABLE a AS SELECT i AS id FROM generate_series(1, 20000) i')
      await qb.db.query(`CREATE TABLE b AS SELECT i AS a_id, 'k' || i AS k, i AS v FROM generate_series(1, 20000) i`)
      await qb.db.query('ANALYZE a, b')

      const rows = Array.from({ length: 600 }, (_, index) => [`k${index + 1}`, index + 1])
      const plan = async (query: SelectBuilder<any, any, any>) => {
        const statement = query.getQueryAll().getStatement()
        const { results } = await qb
          .raw({ query: `EXPLAIN ANALYZE ${statement}`, args: query.toSQL().params, fetchType: FetchTypes.ALL })
          .execute()
        return (results as any[]).map((row) => row['QUERY PLAN']).filter((line) => line.includes('Values Scan'))
      }

      const join = { table: 'b', on: 'b.a_id = a.id' }
      const subquery = { tableName: 'b', where: { conditions: 'v > ?', params: [0] } }
      for (const query of [
        qb.select('a').fields('a.id').join(join).whereIn(['b.k', 'b.v'], rows),
        qb.select('a').fields('a.id').join(join).whereIn(['k', 'v'], rows),
        // The join can be added later, and have its own arguments
        qb
          .select('a')
          .fields('a.id')
          .whereIn(['b.k', 'b.v'], rows)
          .join({ ...join, table: subquery, alias: 'b' }),
      ]) {
        expect(await plan(query)).toEqual([expect.stringMatching(/loops=1\)/)])
        expect((await query.all()).results).toHaveLength(600)
        expect((await query.count()).results?.total).toBe(600)
      }

      const others = qb.select('a').join(join).whereNotIn(['b.k', 'b.v'], rows)
      expect(await plan(others)).toEqual([expect.stringMatching(/loops=1\)/)])
      expect((await others.count()).results?.total).toBe(19400)
    }))

  it('keeps the error of a failed migration when the client is synchronous', async () => {
    const client = {
      query: ({ text }: { text: string }) => {
        if (text.startsWith('DROP')) throw new Error('real error')
        return { rows: [] }
      },
    }
    const migrations = [{ name: '1', sql: 'DROP TABLE items' }]
    await expect(new PGQB(client).migrations({ migrations }).apply()).rejects.toThrow('real error')
  })

  it('rolls back failed migrations even if a hook rejects every query', () =>
    pg.run(async (qb) => {
      await seed(qb)
      qb.beforeQuery((query) => {
        if (/DROP|ROLLBACK/.test(query.query)) throw new Error('not allowed')
        return undefined as any
      })
      const migrations = [{ name: '1', sql: 'DROP TABLE items' }]
      await expect(qb.migrations({ migrations }).apply()).rejects.toThrow('not allowed')

      const { rows } = await (qb as unknown as PGQB).db.query('SELECT now() = statement_timestamp() AS idle')
      expect(rows).toEqual([{ idle: true }])
      expect((await qb.select('items').count()).results?.total).toBe(3)
    }))
})
