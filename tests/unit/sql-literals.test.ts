import { describe, expect, it } from 'vitest'
import { FetchTypes, Query, Raw, SelectBuilder } from '../../src'
import { trimQuery } from '../../src/tools'
import { QuerybuilderTest } from '../utils'

const qb = new QuerybuilderTest()

describe('SQL literals', () => {
  it.each([
    ['SELECT  1', 'SELECT 1'],
    [`SELECT  'a  b'`, `SELECT 'a  b'`],
    [`SELECT  'it''s  a'   ,  1`, `SELECT 'it''s  a' , 1`],
    [`SELECT  "a  b"  FROM  t`, `SELECT "a  b" FROM t`],
    ['SELECT  `a  b`  FROM  t', 'SELECT `a  b` FROM t'],
    [`SELECT  E'a\\'  b'  ,  1`, `SELECT E'a\\'  b' , 1`],
    ['SELECT  $fn$ a  b $fn$  ,  $$ c  d $$', 'SELECT $fn$ a  b $fn$ , $$ c  d $$'],
    [`SELECT  1 -- it's  one\n   ,  2`, `SELECT 1 -- it's  one\n , 2`],
    [`SELECT  1 /* it's  one */  ,  2`, `SELECT 1 /* it's  one */ , 2`],
    [`SELECT  'unterminated  string`, `SELECT 'unterminated string`],
  ])('trims %j', (query, expected) => {
    expect(trimQuery(query)).toBe(expected)
  })

  it('only converts placeholders to PostgreSQL ones', () => {
    const query = new Query(
      () => Promise.resolve(),
      `SELECT '?', 'costs $9', "?" -- ?\n FROM t WHERE a = ? AND b = ?`,
      [1, 2],
      FetchTypes.ALL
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
