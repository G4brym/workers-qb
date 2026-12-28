import { describe, expect, it } from 'vitest'
import { FetchTypes, Query, Raw, SelectBuilder } from '../../src'
import { trimQuery } from '../../src/tools'
import { QuerybuilderTest } from '../utils'

class SQLiteTest extends QuerybuilderTest {
  protected dialect = 'sqlite' as const
  typeOf = (sql: string) => this._getQueryType(sql)
}

const qb = new SQLiteTest()

describe('SQL literals', () => {
  it.each([
    ['SELECT  1', 'SELECT 1'],
    [`SELECT  'a  b'`, `SELECT 'a  b'`],
    [`SELECT  'it''s  a'   ,  1`, `SELECT 'it''s  a' , 1`],
    [`SELECT  "a  b"  FROM  t`, `SELECT "a  b" FROM t`],
    [`SELECT  [it's  a]  ,  1`, `SELECT [it's  a] , 1`],
    ['SELECT  `a  b`  FROM  t', 'SELECT `a  b` FROM t'],
    [`SELECT  1 -- it's  one\n   ,  2`, `SELECT 1 -- it's  one\n , 2`],
    [`SELECT  1 /* it's  one */  ,  2`, `SELECT 1 /* it's  one */ , 2`],
    [`SELECT  'unterminated  string`, `SELECT 'unterminated string`],
  ])('trims %j', (query, expected) => {
    expect(trimQuery(query, 'sqlite')).toBe(expected)
  })

  it.each([
    [`SELECT  E'a\\'  b'  ,  1`, `SELECT E'a\\'  b' , 1`],
    ['SELECT  $fn$ a  b $fn$  ,  $$ c  d $$', 'SELECT $fn$ a  b $fn$ , $$ c  d $$'],
    [`SELECT  ARRAY['a  b',  'c']`, `SELECT ARRAY['a  b', 'c']`],
    [`/* a  /* b */  don't */  SELECT  1`, `/* a  /* b */  don't */ SELECT 1`],
  ])('trims %j in PostgreSQL', (query, expected) => {
    expect(trimQuery(query, 'postgres')).toBe(expected)
  })

  it('only converts placeholders to PostgreSQL ones', () => {
    const query = new Query(
      () => Promise.resolve(),
      `SELECT '?', 'costs $9', "?" -- ?\n FROM t WHERE a = ? AND b = ?`,
      [1, 2],
      FetchTypes.ALL,
      'postgres'
    )
    expect(query.toStatement('postgres')).toBe(`SELECT '?', 'costs $9', "?" -- ?\n FROM t WHERE a = $1 AND b = $2`)
  })

  it('does not replace question marks of literals and values in debug queries', () => {
    const query = qb.select('t').where(`a = 'x?' AND b = ? AND c = ?`, ['y?', 1])
    expect(query.toSQL()).toEqual({ sql: `SELECT * FROM t WHERE a = 'x?' AND b = ? AND c = ?`, params: ['y?', 1] })
    expect(query.toDebugSQL()).toBe(`SELECT * FROM t WHERE a = 'x?' AND b = 'y?' AND c = 1`)
  })

  it('accepts question marks inside literals in object queries', () => {
    const where = { conditions: [`a = '?'`, 'b = ?'], params: [1] }
    expect(qb.fetchAll({ tableName: 't', where }).query).toBe(`SELECT * FROM t WHERE (a = '?') AND (b = ?)`)
    expect(qb.delete({ tableName: 't', where }).query).toBe(`DELETE FROM t WHERE (a = '?') AND (b = ?)`)
    expect(qb.update({ tableName: 't', data: { c: 2 }, where }).query).toBe(
      `UPDATE t SET c = ?2 WHERE (a = '?') AND (b = ?1)`
    )
  })
})

describe('conditions', () => {
  it('rejects wrong parameter counts', () => {
    expect(() => qb.select('t').where('a = ?1 OR b = ?1', [1, 2])).toThrow('Expected: 1 parameter(s)')
    expect(() => qb.select('t').where(`a = '?'`, 1)).toThrow('Expected: 0 parameter(s)')
    expect(() => qb.select('t').having('a = ? AND b = ?', 1)).toThrow('Clause: HAVING')
  })

  it('rejects subqueries in numbered placeholders', () => {
    expect(() => qb.select('t').where('a IN ?1', qb.select('u'))).toThrow('Use ? instead')
  })
})

describe('builders from another copy of the package', () => {
  it('can be used as subqueries', () => {
    const builder = qb.select('u').fields('id').where('a = ?', 1)
    const foreign = { getOptions: () => builder.getOptions() } as unknown as SelectBuilder<any, any, any>
    expect(qb.select('t').where('id IN ?', foreign).toSQL()).toEqual({
      sql: 'SELECT * FROM t WHERE id IN (SELECT id FROM u WHERE a = ?)',
      params: [1],
    })
  })
})

describe('query types in hooks', () => {
  it.each([
    ['select 1', 'SELECT'],
    ['-- comment\n DELETE FROM t', 'DELETE'],
    ['/* SELECT */ UPDATE t SET a = 1', 'UPDATE'],
    ['WITH x AS (SELECT 1) DELETE FROM t', 'DELETE'],
    ['WITH RECURSIVE "delete" (a) AS (SELECT (1)), y AS (SELECT 2) SELECT * FROM x', 'SELECT'],
    [`WITH x AS (SELECT ')') INSERT INTO t SELECT * FROM x`, 'INSERT'],
    ['WITH d AS MATERIALIZED (DELETE FROM t RETURNING *) SELECT * FROM d', 'DELETE'],
    ['CREATE TABLE t AS SELECT 1', 'RAW'],
    ['PRAGMA table_info(t)', 'RAW'],
  ])('%s is %s', (sql, type) => {
    expect(qb.typeOf(sql)).toBe(type)
  })
})

describe('insert', () => {
  it('rejects rows with different columns', () => {
    const insert = (data: any[]) => () => qb.insert({ tableName: 't', data })
    expect(insert([{ a: 1, b: 2 }, { a: 1 }])).toThrow('Row 1 of the INSERT data')
    expect(insert([{ a: 1 }, { a: 1, b: 2 }])).toThrow('Row 1 of the INSERT data')
    expect(
      insert([
        { a: 1, b: 2 },
        { a: 1, c: 2 },
      ])
    ).toThrow('Row 1 of the INSERT data')
  })

  it('orders the arguments by column, without the raw ones', () => {
    const query = qb.insert({
      tableName: 't',
      data: [
        { a: 1, b: 2 },
        { b: 4, a: new Raw('now()') },
      ],
      onConflict: { column: 'a', data: { b: 5 } },
    })
    expect(query.query).toBe('INSERT INTO t (a, b) VALUES (?2, ?3), (now(), ?4) ON CONFLICT (a) DO UPDATE SET b = ?1')
    expect(query.arguments).toEqual([5, 1, 2, 4])
  })

  it('does not change the conflict options', () => {
    const onConflict = { column: 'a', data: { b: 5 } }
    qb.insert({ tableName: 't', data: { a: 1 }, onConflict })
    expect(onConflict.column).toBe('a')
  })
})

it('exports SelectBuilder', () => {
  expect(qb.select('t')).toBeInstanceOf(SelectBuilder)
})

describe('adapters without a known dialect', () => {
  it.each([undefined, 'mysql', 'toString'])('treats every question mark as a placeholder with %s', (dialect) => {
    class Adapter extends QuerybuilderTest {
      protected dialect = dialect as undefined
    }
    const query = new Adapter().select('t').where("s = 'it\\'s' AND id = ? AND s = 'b'", 1)
    expect(query.toSQL()).toEqual({ sql: "SELECT * FROM t WHERE s = 'it\\'s' AND id = ? AND s = 'b'", params: [1] })
  })
})

describe('public queries', () => {
  it('numbers the parameters by the position of their arguments', () => {
    const subquery = { tableName: 'u', where: { conditions: 'a = ?', params: [1] } }
    const joined = qb.select('t').join({ table: subquery, alias: 'u', on: 't.id = u.id' })
    expect(joined.where('t.b = ?1', 2).where('t.c = ?1').toSQL()).toEqual({
      sql: 'SELECT * FROM t JOIN (SELECT * FROM u WHERE a = ?) AS u ON t.id = u.id WHERE (t.b = ?2) AND (t.c = ?2)',
      params: [1, 2],
    })
    expect(qb.select('t').where('a IN ? AND b = ?1', [subquery, 2]).toSQL()).toEqual({
      sql: 'SELECT * FROM t WHERE a IN (SELECT * FROM u WHERE a = ?) AND b = ?2',
      params: [1, 2],
    })
  })
})

describe('SelectBuilder created with object conditions', () => {
  it.each([
    ['a = 1', []],
    [['a = 1'], []],
    [{ conditions: 'a = ?', params: 0 }, [0]],
  ])('keeps %j', (where, params) => {
    const { _fetchAll, _fetchOne } = qb.select('t')
    const query = new SelectBuilder({ tableName: 't', where }, _fetchAll, _fetchOne).where('b = ?', 2).toSQL()
    expect(query.sql).toMatch(/^SELECT \* FROM t WHERE \(a = [1?]\) AND \(b = \?\)$/)
    expect(query.params).toEqual([...params, 2])
  })
})
