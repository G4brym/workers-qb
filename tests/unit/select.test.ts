import { describe, expect, it } from 'vitest'
import { JoinTypes, OrderTypes } from '../../src/enums'
import { InvalidConfigurationError } from '../../src/errors'
import { Raw } from '../../src/tools'
import { QuerybuilderTest } from '../utils'

type TestQueryResult = {
  results: {
    query: string
    arguments: any[]
    fetchType: string
  }
}

describe('Select Builder', () => {
  it('select simple', async () => {
    for (const result of [
      new QuerybuilderTest().fetchAll({
        tableName: 'testTable',
        fields: '*',
      }),
      new QuerybuilderTest().select('testTable').fields('*').getQueryAll(),
    ]) {
      expect(result.query).toEqual('SELECT * FROM testTable')
      expect(result.arguments).toEqual([])
      expect(result.fetchType).toEqual('ALL')
    }
  })

  it('select fields default value', async () => {
    for (const result of [
      new QuerybuilderTest().fetchAll({
        tableName: 'testTable',
      }),
      new QuerybuilderTest().select('testTable').getQueryAll(),
    ]) {
      expect(result.query).toEqual('SELECT * FROM testTable')
      expect(result.arguments).toEqual([])
      expect(result.fetchType).toEqual('ALL')
    }
  })

  it('select fields default value one', async () => {
    for (const result of [
      new QuerybuilderTest().fetchOne({
        tableName: 'testTable',
      }),
      new QuerybuilderTest().select('testTable').getQueryOne(),
    ]) {
      expect(result.query).toEqual('SELECT * FROM testTable LIMIT 1')
      expect(result.arguments).toEqual([])
      expect(result.fetchType).toEqual('ONE')
    }
  })

  it('select with one where', async () => {
    for (const result of [
      new QuerybuilderTest().fetchOne({
        tableName: 'testTable',
        fields: '*',
        where: {
          conditions: 'field = ?',
          params: ['test'],
        },
      }),
      new QuerybuilderTest().select('testTable').where('field = ?', 'test').getQueryOne(),
    ]) {
      expect(result.query).toEqual('SELECT * FROM testTable WHERE field = ? LIMIT 1')
      expect(result.arguments).toEqual(['test'])
      expect(result.fetchType).toEqual('ONE')
    }
  })

  it('select with simplified where', async () => {
    for (const result of [
      new QuerybuilderTest().fetchOne({
        tableName: 'testTable',
        fields: '*',
        where: 'field = true',
      }),
    ]) {
      expect(result.query).toEqual('SELECT * FROM testTable WHERE field = true LIMIT 1')
      expect(result.arguments).toEqual([])
      expect(result.fetchType).toEqual('ONE')
    }
  })

  it('select with falsy where param: false', async () => {
    for (const result of [
      new QuerybuilderTest().fetchAll({
        tableName: 'testTable',
        where: { conditions: 'active = ?', params: false },
      }),
      new QuerybuilderTest().select('testTable').where('active = ?', false).getQueryAll(),
    ]) {
      expect(result.query).toEqual('SELECT * FROM testTable WHERE active = ?')
      expect(result.arguments).toEqual([false])
    }
  })

  it('select with falsy where param: 0', async () => {
    for (const result of [
      new QuerybuilderTest().fetchAll({
        tableName: 'testTable',
        where: { conditions: 'count = ?', params: 0 },
      }),
      new QuerybuilderTest().select('testTable').where('count = ?', 0).getQueryAll(),
    ]) {
      expect(result.query).toEqual('SELECT * FROM testTable WHERE count = ?')
      expect(result.arguments).toEqual([0])
    }
  })

  it('select with falsy where param: empty string', async () => {
    for (const result of [
      new QuerybuilderTest().fetchAll({
        tableName: 'testTable',
        where: { conditions: 'label = ?', params: '' },
      }),
      new QuerybuilderTest().select('testTable').where('label = ?', '').getQueryAll(),
    ]) {
      expect(result.query).toEqual('SELECT * FROM testTable WHERE label = ?')
      expect(result.arguments).toEqual([''])
    }
  })

  it('select with empty where', async () => {
    for (const result of [
      new QuerybuilderTest().fetchOne({
        tableName: 'testTable',
        fields: '*',
        // @ts-ignore
        where: null,
      }),
    ]) {
      expect(result.query).toEqual('SELECT * FROM testTable LIMIT 1')
      expect(result.arguments).toEqual([])
      expect(result.fetchType).toEqual('ONE')
    }
  })

  it('select with empty where 2', async () => {
    for (const result of [
      new QuerybuilderTest().fetchOne({
        tableName: 'testTable',
        fields: '*',
        where: {
          conditions: [],
          params: [],
        },
      }),
    ]) {
      expect(result.query).toEqual('SELECT * FROM testTable LIMIT 1')
      expect(result.arguments).toEqual([])
      expect(result.fetchType).toEqual('ONE')
    }
  })

  it('count with empty where 2', async () => {
    for (const result of [
      (await new QuerybuilderTest()
        .fetchOne({
          tableName: 'testTable',
          fields: '*',
          where: {
            conditions: [],
            params: [],
          },
        })
        .count()) as unknown as TestQueryResult,
    ]) {
      expect(result.results.query).toEqual('SELECT count(*) as total FROM testTable LIMIT 1')
      expect(result.results.arguments).toEqual([])
      expect(result.results.fetchType).toEqual('ONE')
    }
  })

  it('count from fetchOne with offset defined', async () => {
    for (const result of [
      (await new QuerybuilderTest()
        .fetchOne({
          tableName: 'testTable',
          fields: '*',
          where: {
            conditions: [],
            params: [],
          },
          offset: 3,
        })
        .count()) as unknown as TestQueryResult,
    ]) {
      expect(result.results.query).toEqual('SELECT count(*) as total FROM testTable LIMIT 1')
      expect(result.results.arguments).toEqual([])
      expect(result.results.fetchType).toEqual('ONE')
    }
  })

  it('count from fetchAll with offset defined', async () => {
    for (const result of [
      (await new QuerybuilderTest()
        .fetchAll({
          tableName: 'testTable',
          offset: 4,
        })
        .count()) as unknown as TestQueryResult,
    ]) {
      expect(result.results.query).toEqual('SELECT count(*) as total FROM testTable LIMIT 1')
      expect(result.results.arguments).toEqual([])
      expect(result.results.fetchType).toEqual('ONE')
    }
  })

  it('count should count the groups when there is a group by', async () => {
    for (const result of [
      (await new QuerybuilderTest()
        .fetchAll({
          tableName: 'testTable',
          offset: 4,
          groupBy: ['field'],
        })
        .count()) as unknown as TestQueryResult,
    ]) {
      expect(result.results.query).toEqual(
        'SELECT count(*) as total FROM (SELECT * FROM testTable GROUP BY field) AS count_query LIMIT 1'
      )
      expect(result.results.arguments).toEqual([])
      expect(result.results.fetchType).toEqual('ONE')
    }
  })

  it('select with simplified where list', async () => {
    for (const result of [
      new QuerybuilderTest().fetchOne({
        tableName: 'testTable',
        fields: '*',
        where: ['field = true', 'active = false'],
      }),
    ]) {
      expect(result.query).toEqual('SELECT * FROM testTable WHERE (field = true) AND (active = false) LIMIT 1')
      expect(result.arguments).toEqual([])
      expect(result.fetchType).toEqual('ONE')
    }
  })

  it('select with where numbered', async () => {
    for (const result of [
      new QuerybuilderTest().fetchOne({
        tableName: 'testTable',
        fields: '*',
        where: {
          conditions: 'name = ?1 or id = ?1',
          params: ['asd'],
        },
      }),
    ]) {
      expect(result.query).toEqual('SELECT * FROM testTable WHERE name = ?1 or id = ?1 LIMIT 1')
      expect(result.arguments).toEqual(['asd'])
      expect(result.fetchType).toEqual('ONE')
    }
  })

  it('select with where numbered reuse across multiple conditions', async () => {
    const result = new QuerybuilderTest().fetchOne({
      tableName: 'testTable',
      fields: '*',
      where: {
        conditions: ['name = ?1', 'alias = ?1'],
        params: ['test_value'],
      },
    })

    expect(result.query).toEqual('SELECT * FROM testTable WHERE (name = ?1) AND (alias = ?1) LIMIT 1')
    expect(result.arguments).toEqual(['test_value'])
    expect(result.fetchType).toEqual('ONE')
  })

  it('select with where multiple numbered params with partial reuse', async () => {
    const result = new QuerybuilderTest().fetchAll({
      tableName: 'testTable',
      fields: '*',
      where: {
        conditions: 'status = ?1 AND (created_by = ?2 OR updated_by = ?2)',
        params: ['active', 'admin'],
      },
    })

    expect(result.query).toEqual('SELECT * FROM testTable WHERE status = ?1 AND (created_by = ?2 OR updated_by = ?2)')
    expect(result.arguments).toEqual(['active', 'admin'])
    expect(result.fetchType).toEqual('ALL')
  })

  it('select with simple join', async () => {
    for (const result of [
      new QuerybuilderTest().fetchAll({
        tableName: 'testTable',
        fields: '*',
        where: {
          conditions: 'field = ?1',
          params: ['test'],
        },
        join: {
          table: 'employees',
          on: 'testTable.employee_id = employees.id',
        },
      }),
      new QuerybuilderTest()
        .select('testTable')
        .fields('*')
        .where('field = ?1', 'test')
        .join({ table: 'employees', on: 'testTable.employee_id = employees.id' })
        .getQueryAll(),
    ]) {
      expect(result.query).toEqual(
        'SELECT * FROM testTable JOIN employees ON testTable.employee_id = employees.id ' + 'WHERE field = ?1'
      )
      expect(result.arguments).toEqual(['test'])
      expect(result.fetchType).toEqual('ALL')
    }
  })

  it('select with multiple joins', async () => {
    for (const result of [
      (await new QuerybuilderTest()
        .fetchAll({
          tableName: 'testTable',
          fields: '*',
          where: {
            conditions: 'field = ?1',
            params: ['test'],
          },
          join: [
            {
              table: 'employees',
              on: 'testTable.employee_id = employees.id',
            },
            {
              table: 'offices',
              on: 'testTable.office_id = offices.id',
            },
          ],
        })
        .execute()) as unknown as TestQueryResult,
      (await new QuerybuilderTest()
        .select('testTable')
        .fields('*')
        .where('field = ?1', 'test')
        .join({ table: 'employees', on: 'testTable.employee_id = employees.id' })
        .join({ table: 'offices', on: 'testTable.office_id = offices.id' })
        .execute()) as unknown as TestQueryResult,
    ]) {
      expect(result.results.query).toEqual(
        'SELECT * FROM testTable' +
          ' JOIN employees ON testTable.employee_id = employees.id' +
          ' JOIN offices ON testTable.office_id = offices.id' +
          ' WHERE field = ?1'
      )
      expect(result.results.arguments).toEqual(['test'])
      expect(result.results.fetchType).toEqual('ALL')
    }
  })

  it('count with multiple joins', async () => {
    for (const result of [
      (await new QuerybuilderTest()
        .fetchAll({
          tableName: 'testTable',
          fields: '*',
          where: {
            conditions: 'field = ?1',
            params: ['test'],
          },
          join: [
            {
              table: 'employees',
              on: 'testTable.employee_id = employees.id',
            },
            {
              table: 'offices',
              on: 'testTable.office_id = offices.id',
            },
          ],
        })
        .count()) as unknown as TestQueryResult,
      (await new QuerybuilderTest()
        .select('testTable')
        .fields('*')
        .where('field = ?1', 'test')
        .join({ table: 'employees', on: 'testTable.employee_id = employees.id' })
        .join({ table: 'offices', on: 'testTable.office_id = offices.id' })
        .count()) as unknown as TestQueryResult,
    ]) {
      expect(result.results.query).toEqual(
        'SELECT count(*) as total FROM testTable' +
          ' JOIN employees ON testTable.employee_id = employees.id' +
          ' JOIN offices ON testTable.office_id = offices.id' +
          ' WHERE field = ?1 LIMIT 1'
      )
      expect(result.results.arguments).toEqual(['test'])
      expect(result.results.fetchType).toEqual('ONE')
    }
  })

  it('select with left join', async () => {
    for (const result of [
      new QuerybuilderTest().fetchAll({
        tableName: 'testTable',
        fields: ['id', 'name'],
        where: {
          conditions: 'field = ?1',
          params: ['test'],
        },
        join: {
          type: JoinTypes.LEFT,
          table: 'employees',
          on: 'testTable.employee_id = employees.id',
        },
      }),
      new QuerybuilderTest()
        .select('testTable')
        .fields(['id', 'name'])
        .where('field = ?1', 'test')
        .join({ type: JoinTypes.LEFT, table: 'employees', on: 'testTable.employee_id = employees.id' })
        .getQueryAll(),
    ]) {
      expect(result.query).toEqual(
        'SELECT id, name FROM testTable LEFT JOIN employees ON testTable.employee_id = employees.id WHERE field = ?1'
      )
      expect(result.arguments).toEqual(['test'])
      expect(result.fetchType).toEqual('ALL')
    }
  })

  it('select with subquery join', async () => {
    for (const result of [
      new QuerybuilderTest().fetchAll({
        tableName: 'testTable',
        fields: '*',
        where: {
          conditions: 'field = ?1',
          params: ['test'],
        },
        join: {
          table: {
            tableName: 'otherTable',
            fields: ['test_table_id', 'GROUP_CONCAT(attribute) AS attributes'],
            groupBy: 'test_table_id',
          },
          on: 'testTable.id = otherTableGrouped.test_table_id',
          alias: 'otherTableGrouped',
        },
      }),
      new QuerybuilderTest()
        .select('testTable')
        .fields('*')
        .where('field = ?1', 'test')
        .join({
          table: {
            tableName: 'otherTable',
            fields: ['test_table_id', 'GROUP_CONCAT(attribute) AS attributes'],
            groupBy: 'test_table_id',
          },
          on: 'testTable.id = otherTableGrouped.test_table_id',
          alias: 'otherTableGrouped',
        })
        .getQueryAll(),
    ]) {
      expect(result.query).toEqual(
        'SELECT * FROM testTable JOIN (SELECT test_table_id, GROUP_CONCAT(attribute) ' +
          'AS attributes FROM otherTable GROUP BY test_table_id) AS otherTableGrouped ON testTable.id = otherTableGrouped.' +
          'test_table_id WHERE field = ?1'
      )
      expect(result.arguments).toEqual(['test'])
      expect(result.fetchType).toEqual('ALL')
    }
  })

  it('count with subquery join', async () => {
    for (const result of [
      (await new QuerybuilderTest()
        .fetchAll({
          tableName: 'testTable',
          fields: '*',
          where: {
            conditions: 'field = ?1',
            params: ['test'],
          },
          join: {
            table: {
              tableName: 'otherTable',
              fields: ['test_table_id', 'GROUP_CONCAT(attribute) AS attributes'],
              groupBy: 'test_table_id',
            },
            on: 'testTable.id = otherTableGrouped.test_table_id',
            alias: 'otherTableGrouped',
          },
        })
        .count()) as unknown as TestQueryResult,
      (await new QuerybuilderTest()
        .select('testTable')
        .fields('*')
        .where('field = ?1', 'test')
        .join({
          table: {
            tableName: 'otherTable',
            fields: ['test_table_id', 'GROUP_CONCAT(attribute) AS attributes'],
            groupBy: 'test_table_id',
          },
          on: 'testTable.id = otherTableGrouped.test_table_id',
          alias: 'otherTableGrouped',
        })
        .count()) as unknown as TestQueryResult,
    ]) {
      expect(result.results.query).toEqual(
        'SELECT count(*) as total FROM testTable JOIN (SELECT test_table_id, GROUP_CONCAT(attribute) ' +
          'AS attributes FROM otherTable GROUP BY test_table_id) AS otherTableGrouped ON testTable.id = otherTableGrouped.' +
          'test_table_id WHERE field = ?1 LIMIT 1'
      )
      expect(result.results.arguments).toEqual(['test'])
      expect(result.results.fetchType).toEqual('ONE')
    }
  })

  it('select with nested subquery joins', async () => {
    for (const result of [
      new QuerybuilderTest().fetchAll({
        tableName: 'testTable',
        fields: '*',
        where: {
          conditions: 'field = ?1',
          params: ['test'],
        },
        join: {
          table: {
            tableName: 'otherTable',
            fields: [
              'test_table_id',
              'GROUP_CONCAT(attribute) AS attributes',
              'GROUP_CONCAT(other_attributes, ";") AS other_attributes',
            ],
            groupBy: 'test_table_id',
            join: {
              table: {
                tableName: 'otherTableTwo',
                fields: ['other_table_id', 'GROUP_CONCAT(other_attribute) AS other_attributes'],
                groupBy: 'other_table_id',
              },
              on: 'otherTable.id = otherTableTwoGrouped.other_table_id',
              alias: 'otherTableTwoGrouped',
            },
          },
          on: 'testTable.id = otherTableGrouped.test_table_id',
          alias: 'otherTableGrouped',
        },
      }),
      new QuerybuilderTest()
        .select('testTable')
        .fields('*')
        .where('field = ?1', 'test')
        .join({
          table: {
            tableName: 'otherTable',
            fields: [
              'test_table_id',
              'GROUP_CONCAT(attribute) AS attributes',
              'GROUP_CONCAT(other_attributes, ";") AS other_attributes',
            ],
            groupBy: 'test_table_id',
            join: {
              table: {
                tableName: 'otherTableTwo',
                fields: ['other_table_id', 'GROUP_CONCAT(other_attribute) AS other_attributes'],
                groupBy: 'other_table_id',
              },
              on: 'otherTable.id = otherTableTwoGrouped.other_table_id',
              alias: 'otherTableTwoGrouped',
            },
          },
          on: 'testTable.id = otherTableGrouped.test_table_id',
          alias: 'otherTableGrouped',
        })
        .getQueryAll(),
    ]) {
      expect(result.query).toEqual(
        'SELECT * FROM testTable JOIN (SELECT test_table_id, GROUP_CONCAT(attribute) ' +
          'AS attributes, GROUP_CONCAT(other_attributes, ";") AS other_attributes FROM otherTable JOIN ' +
          '(SELECT other_table_id, GROUP_CONCAT(other_attribute) AS other_attributes FROM otherTableTwo ' +
          'GROUP BY other_table_id) AS otherTableTwoGrouped ON otherTable.id = otherTableTwoGrouped.other_table_id ' +
          'GROUP BY test_table_id) AS otherTableGrouped ON testTable.id = otherTableGrouped.test_table_id WHERE field = ?1'
      )
      expect(result.arguments).toEqual(['test'])
      expect(result.fetchType).toEqual('ALL')
    }
  })

  it('select with one where no parameters', async () => {
    for (const result of [
      new QuerybuilderTest().fetchOne({
        tableName: 'testTable',
        fields: '*',
        where: {
          conditions: "field = 'test'",
        },
      }),
    ]) {
      expect(result.query).toEqual("SELECT * FROM testTable WHERE field = 'test' LIMIT 1")
      expect(result.arguments).toEqual([])
      expect(result.fetchType).toEqual('ONE')
    }
  })

  it('select with multiple where', async () => {
    for (const result of [
      new QuerybuilderTest().fetchAll({
        tableName: 'testTable',
        fields: '*',
        where: {
          conditions: ['field = ?', 'test = ?'],
          params: ['test', 123],
        },
      }),
      new QuerybuilderTest()
        .select('testTable')
        .fields('*')
        .where('field = ?', 'test')
        .where('test = ?', 123)
        .getQueryAll(),
    ]) {
      expect(result.query).toEqual('SELECT * FROM testTable WHERE (field = ?) AND (test = ?)')
      expect(result.arguments).toEqual(['test', 123])
      expect(result.fetchType).toEqual('ALL')
    }
  })

  it('select with multiple where and one group by', async () => {
    for (const result of [
      new QuerybuilderTest().fetchAll({
        tableName: 'testTable',
        fields: '*',
        where: {
          conditions: ['field = ?1', 'test = ?2'],
          params: ['test', 123],
        },
        groupBy: 'type',
      }),
      new QuerybuilderTest()
        .select('testTable')
        .fields('*')
        .where('field = ?1', 'test')
        .where('test = ?2', 123)
        .groupBy('type')
        .getQueryAll(),
    ]) {
      expect(result.query).toEqual('SELECT * FROM testTable WHERE (field = ?1) AND (test = ?2) GROUP BY type')
      expect(result.arguments).toEqual(['test', 123])
      expect(result.fetchType).toEqual('ALL')
    }
  })

  it('select with multiple where and multiple group by', async () => {
    for (const result of [
      new QuerybuilderTest().fetchAll({
        tableName: 'testTable',
        fields: '*',
        where: {
          conditions: ['field = ?1', 'test = ?2'],
          params: ['test', 123],
        },
        groupBy: ['type', 'day'],
      }),
      new QuerybuilderTest()
        .select('testTable')
        .fields('*')
        .where('field = ?1', 'test')
        .where('test = ?2', 123)
        .groupBy('type')
        .groupBy('day')
        .getQueryAll(),
    ]) {
      expect(result.query).toEqual('SELECT * FROM testTable WHERE (field = ?1) AND (test = ?2) GROUP BY type, day')
      expect(result.arguments).toEqual(['test', 123])
      expect(result.fetchType).toEqual('ALL')
    }
  })

  it('select with multiple where and one group by and having', async () => {
    for (const result of [
      new QuerybuilderTest().fetchAll({
        tableName: 'testTable',
        fields: '*',
        where: {
          conditions: ['field = ?1', 'test = ?2'],
          params: ['test', 123],
        },
        groupBy: 'type',
        having: 'COUNT(trackid) > 15',
      }),
      new QuerybuilderTest()
        .select('testTable')
        .fields('*')
        .where('field = ?1', 'test')
        .where('test = ?2', 123)
        .groupBy('type')
        .having('COUNT(trackid) > 15')
        .getQueryAll(),
    ]) {
      expect(result.query).toEqual(
        'SELECT * FROM testTable WHERE (field = ?1) AND (test = ?2) GROUP BY type HAVING COUNT(trackid) > 15'
      )
      expect(result.arguments).toEqual(['test', 123])
      expect(result.fetchType).toEqual('ALL')
    }
  })

  it('select with multiple where and one group by and multiple having', async () => {
    for (const result of [
      new QuerybuilderTest().fetchAll({
        tableName: 'testTable',
        fields: '*',
        where: {
          conditions: ['field = ?1', 'test = ?2'],
          params: ['test', 123],
        },
        groupBy: 'type',
        having: ['COUNT(trackid) > 15', 'COUNT(trackid) < 30'],
      }),
      new QuerybuilderTest()
        .select('testTable')
        .fields('*')
        .where('field = ?1', 'test')
        .where('test = ?2', 123)
        .groupBy('type')
        .having('COUNT(trackid) > 15')
        .having('COUNT(trackid) < 30')
        .getQueryAll(),
    ]) {
      expect(result.query).toEqual(
        'SELECT * FROM testTable WHERE (field = ?1) AND (test = ?2) GROUP BY type HAVING (COUNT(trackid) > 15) AND (COUNT(trackid) < 30)'
      )
      expect(result.arguments).toEqual(['test', 123])
      expect(result.fetchType).toEqual('ALL')
    }
  })

  it('select with multiple where and one group by and one order by', async () => {
    for (const result of [
      new QuerybuilderTest().fetchAll({
        tableName: 'testTable',
        fields: '*',
        where: {
          conditions: ['field = ?1', 'test = ?2'],
          params: ['test', 123],
        },
        groupBy: 'type',
        orderBy: 'id',
      }),
      new QuerybuilderTest()
        .select('testTable')
        .fields('*')
        .where('field = ?1', 'test')
        .where('test = ?2', 123)
        .groupBy('type')
        .orderBy('id')
        .getQueryAll(),
    ]) {
      expect(result.query).toEqual(
        'SELECT * FROM testTable WHERE (field = ?1) AND (test = ?2) GROUP BY type ORDER BY id'
      )
      expect(result.arguments).toEqual(['test', 123])
      expect(result.fetchType).toEqual('ALL')
    }
  })

  it('select with multiple where and one group by and multiple order by', async () => {
    for (const result of [
      new QuerybuilderTest().fetchAll({
        tableName: 'testTable',
        fields: '*',
        where: {
          conditions: ['field = ?1', 'test = ?2'],
          params: ['test', 123],
        },
        groupBy: 'type',
        orderBy: ['id', 'timestamp'],
      }),
      new QuerybuilderTest()
        .select('testTable')
        .fields('*')
        .where('field = ?1', 'test')
        .where('test = ?2', 123)
        .groupBy('type')
        .orderBy('id')
        .orderBy('timestamp')
        .getQueryAll(),
    ]) {
      expect(result.query).toEqual(
        'SELECT * FROM testTable WHERE (field = ?1) AND (test = ?2) GROUP BY type ORDER BY id, timestamp'
      )
      expect(result.arguments).toEqual(['test', 123])
      expect(result.fetchType).toEqual('ALL')
    }
  })

  it('select with multiple where and one group by and object order by', async () => {
    for (const result of [
      new QuerybuilderTest().fetchAll({
        tableName: 'testTable',
        fields: '*',
        where: {
          conditions: ['field = ?1', 'test = ?2'],
          params: ['test', 123],
        },
        groupBy: 'type',
        orderBy: {
          id: 'ASC',
          timestamp: OrderTypes.DESC,
        },
      }),
      new QuerybuilderTest()
        .select('testTable')
        .fields('*')
        .where('field = ?1', 'test')
        .where('test = ?2', 123)
        .groupBy('type')
        .orderBy({ id: 'ASC' })
        .orderBy({ timestamp: OrderTypes.DESC })
        .getQueryAll(),
    ]) {
      expect(result.query).toEqual(
        'SELECT * FROM testTable WHERE (field = ?1) AND (test = ?2) GROUP BY type ORDER BY id ASC, timestamp DESC'
      )
      expect(result.arguments).toEqual(['test', 123])
      expect(result.fetchType).toEqual('ALL')
    }
  })

  it('select with multiple where and one group by and limit and offset', async () => {
    for (const result of [
      new QuerybuilderTest().fetchAll({
        tableName: 'testTable',
        fields: '*',
        where: {
          conditions: ['field = ?1', 'test = ?2'],
          params: ['test', 123],
        },
        groupBy: 'type',
        limit: 10,
        offset: 15,
      }),
      new QuerybuilderTest()
        .select('testTable')
        .fields('*')
        .where('field = ?1', 'test')
        .where('test = ?2', 123)
        .groupBy('type')
        .limit(10)
        .offset(15)
        .getQueryAll(),
    ]) {
      expect(result.query).toEqual(
        'SELECT * FROM testTable WHERE (field = ?1) AND (test = ?2) GROUP BY type LIMIT 10 OFFSET 15'
      )
      expect(result.arguments).toEqual(['test', 123])
      expect(result.fetchType).toEqual('ALL')
    }
  })

  it('select with limit 0 should produce LIMIT 0', async () => {
    for (const result of [
      new QuerybuilderTest().fetchAll({
        tableName: 'testTable',
        fields: '*',
        limit: 0,
      }),
      new QuerybuilderTest().select('testTable').fields('*').limit(0).getQueryAll(),
    ]) {
      expect(result.query).toEqual('SELECT * FROM testTable LIMIT 0')
      expect(result.fetchType).toEqual('ALL')
    }
  })

  it('select with offset 0 should produce OFFSET 0', async () => {
    for (const result of [
      new QuerybuilderTest().fetchAll({
        tableName: 'testTable',
        fields: '*',
        limit: 10,
        offset: 0,
      }),
      new QuerybuilderTest().select('testTable').fields('*').limit(10).offset(0).getQueryAll(),
    ]) {
      expect(result.query).toEqual('SELECT * FROM testTable LIMIT 10 OFFSET 0')
      expect(result.fetchType).toEqual('ALL')
    }
  })

  it('select with multiple where with OR conditions', async () => {
    for (const result of [
      new QuerybuilderTest().fetchAll({
        tableName: 'testTable',
        fields: '*',
        where: {
          conditions: ['field = ?1 OR test = ?2', 'test = ?3 OR field = ?4'],
          params: ['test', 123, 456, 'test'],
        },
      }),
      new QuerybuilderTest()
        .select('testTable')
        .fields('*')
        .where('field = ?1 OR test = ?2', ['test', 123])
        .where('test = ?3 OR field = ?4', [456, 'test'])
        .getQueryAll(),
    ]) {
      expect(result.query).toEqual(
        'SELECT * FROM testTable WHERE (field = ?1 OR test = ?2) AND (test = ?3 OR field = ?4)'
      )
      expect(result.arguments).toEqual(['test', 123, 456, 'test'])
      expect(result.fetchType).toEqual('ALL')
    }
  })

  it('select whereIn single field', async () => {
    const result = new QuerybuilderTest().select('testTable').whereIn('field', [1, 2, 3, 4]).getQueryAll()

    expect(result.query).toEqual('SELECT * FROM testTable WHERE field IN (?, ?, ?, ?)')
    expect(result.arguments).toEqual([1, 2, 3, 4])
    expect(result.fetchType).toEqual('ALL')
  })

  it('select whereIn multiple fields', async () => {
    const result = new QuerybuilderTest()
      .select('testTable')
      .whereIn(
        ['field', 'test'],
        [
          ['somebody', 1],
          ['once', 2],
          ['told', 3],
          ['me', 4],
        ]
      )
      .getQueryAll()

    expect(result.query).toEqual(
      'SELECT * FROM testTable WHERE (field = ? AND test = ?) OR (field = ? AND test = ?) OR (field = ? AND test = ?) OR (field = ? AND test = ?)'
    )
    expect(result.arguments).toEqual(['somebody', 1, 'once', 2, 'told', 3, 'me', 4])
    expect(result.fetchType).toEqual('ALL')
  })

  it('select whereIn multiple fields with another where', async () => {
    const result = new QuerybuilderTest()
      .select('testTable')
      .where('commited = ?', 1)
      .whereIn(
        ['field', 'test'],
        [
          ['somebody', 1],
          ['once', 2],
          ['told', 3],
          ['me', 4],
        ]
      )
      .getQueryAll()

    expect(result.query).toEqual(
      'SELECT * FROM testTable WHERE (commited = ?) AND ((field = ? AND test = ?) OR (field = ? AND test = ?) OR (field = ? AND test = ?) OR (field = ? AND test = ?))'
    )
    expect(result.arguments).toEqual([1, 'somebody', 1, 'once', 2, 'told', 3, 'me', 4])
    expect(result.fetchType).toEqual('ALL')

    const result2 = new QuerybuilderTest()
      .select('testTable')
      .whereIn(
        ['field', 'test'],
        [
          ['somebody', 1],
          ['once', 2],
          ['told', 3],
          ['me', 4],
        ]
      )
      .where('commited = ?', 1)
      .getQueryAll()

    expect(result2.query).toEqual(
      'SELECT * FROM testTable WHERE ((field = ? AND test = ?) OR (field = ? AND test = ?) OR (field = ? AND test = ?) OR (field = ? AND test = ?)) AND (commited = ?)'
    )
    expect(result2.arguments).toEqual(['somebody', 1, 'once', 2, 'told', 3, 'me', 4, 1])
    expect(result2.fetchType).toEqual('ALL')
  })

  it('select with simple cross join', async () => {
    for (const result of [
      new QuerybuilderTest().fetchAll({
        tableName: 'testTable',
        fields: '*',
        join: {
          type: JoinTypes.CROSS,
          table: 'employees',
          on: '1=1',
        },
      }),
      new QuerybuilderTest()
        .select('testTable')
        .fields('*')
        .join({ type: JoinTypes.CROSS, table: 'employees', on: '1=1' })
        .getQueryAll(),
    ]) {
      expect(result.query).toEqual('SELECT * FROM testTable CROSS JOIN employees ON 1=1')
      expect(result.arguments).toEqual([])
      expect(result.fetchType).toEqual('ALL')
    }
  })

  it('select with cross join and where', async () => {
    for (const result of [
      new QuerybuilderTest().fetchAll({
        tableName: 'testTable',
        fields: '*',
        join: {
          type: JoinTypes.CROSS,
          table: 'employees',
          on: '1=1',
        },
        where: {
          conditions: 'field = ?',
          params: ['test'],
        },
      }),
      new QuerybuilderTest()
        .select('testTable')
        .fields('*')
        .join({ type: JoinTypes.CROSS, table: 'employees', on: '1=1' })
        .where('field = ?', 'test')
        .getQueryAll(),
    ]) {
      expect(result.query).toEqual('SELECT * FROM testTable CROSS JOIN employees ON 1=1 WHERE field = ?')
      expect(result.arguments).toEqual(['test'])
      expect(result.fetchType).toEqual('ALL')
    }
  })

  it('select with cross join and fields', async () => {
    for (const result of [
      new QuerybuilderTest().fetchAll({
        tableName: 'testTable',
        fields: ['id', 'name'],
        join: {
          type: JoinTypes.CROSS,
          table: 'employees',
          on: '1=1',
        },
      }),
      new QuerybuilderTest()
        .select('testTable')
        .fields(['id', 'name'])
        .join({ type: JoinTypes.CROSS, table: 'employees', on: '1=1' })
        .getQueryAll(),
    ]) {
      expect(result.query).toEqual('SELECT id, name FROM testTable CROSS JOIN employees ON 1=1')
      expect(result.arguments).toEqual([])
      expect(result.fetchType).toEqual('ALL')
    }
  })
})

describe('Subqueries in SELECT statements', () => {
  it('column IN (subquery) - no parameters', () => {
    const sub = new QuerybuilderTest().select('allowed_ids').fields('id')
    const q = new QuerybuilderTest().select('users').where('id IN ?', [sub.getOptions()]).getQueryAll()

    expect(q.query).toEqual('SELECT * FROM users WHERE id IN (SELECT id FROM allowed_ids)')
    expect(q.arguments).toEqual([])
  })

  it('column IN (subquery) - subquery with parameters', () => {
    const sub = new QuerybuilderTest().select('projects').fields('id').where('status = ?', ['active'])
    const q = new QuerybuilderTest().select('tasks').where('project_id IN ?', [sub.getOptions()]).getQueryAll()

    expect(q.query).toEqual('SELECT * FROM tasks WHERE project_id IN (SELECT id FROM projects WHERE status = ?)')
    expect(q.arguments).toEqual(['active'])
  })

  it('column IN (subquery) - subquery with parameters, main query also with parameters', () => {
    const sub = new QuerybuilderTest().select('projects').fields('id').where('status = ?', ['active'])
    const q = new QuerybuilderTest()
      .select('tasks')
      .where('user_id = ?', [10])
      .where('project_id IN ?', [sub.getOptions()])
      .getQueryAll()

    expect(q.query).toEqual(
      'SELECT * FROM tasks WHERE (user_id = ?) AND (project_id IN (SELECT id FROM projects WHERE status = ?))'
    )
    expect(q.arguments).toEqual([10, 'active'])

    // Test reverse order of where clauses
    const q2 = new QuerybuilderTest()
      .select('tasks')
      .where('project_id IN ?', [sub.getOptions()])
      .where('user_id = ?', [10])
      .getQueryAll()

    expect(q2.query).toEqual(
      'SELECT * FROM tasks WHERE (project_id IN (SELECT id FROM projects WHERE status = ?)) AND (user_id = ?)'
    )
    expect(q2.arguments).toEqual(['active', 10])
  })

  it('EXISTS (subquery) - subquery with parameters', () => {
    const sub = new QuerybuilderTest()
      .select('permissions')
      .fields('id')
      .where('user_id = ? AND action = ?', [100, 'edit']) // This will become (user_id = ?) AND (action = ?)
    const q = new QuerybuilderTest().select('documents').where('EXISTS ?', [sub.getOptions()]).getQueryAll()

    // The modularBuilder.where currently splits 'user_id = ? AND action = ?' into one condition string.
    // The builder.ts _where method then processes it.
    // The condition 'user_id = ? AND action = ?' becomes '(user_id = ? AND action = ?)' by _where.
    // So the subquery is (SELECT id FROM permissions WHERE ((user_id = ?) AND (action = ?)))
    // And the outer query is WHERE (EXISTS (SELECT id FROM permissions WHERE ((user_id = ?) AND (action = ?))))
    // Let's verify if SelectBuilder's where() with multiple params like `where('col1 = ? AND col2 = ?', [1, 2])` is handled as one condition by _where.
    // ModularBuilder: `currentInputConditions = Array.isArray(conditions) ? conditions : [conditions]` -> `['user_id = ? AND action = ?']`
    // ModularBuilder: `currentInputParams = params === undefined ? [] : Array.isArray(params) ? params : [params]` -> `[100, 'edit']`
    // ModularBuilder loops `for (const conditionStr of currentInputConditions)`. Only one string.
    // ModularBuilder `conditionParts = conditionStr.split('?')` -> `['user_id = ', ' AND action = ', '']`
    // ModularBuilder `builtCondition = 'user_id = ' + '?' + ' AND action = ' + '?' + ''` -> `user_id = ? AND action = ?`
    // This `builtCondition` is then passed to QueryBuilder `_where`'s `conditionStrings`.
    // QueryBuilder `_where` iterates `conditionStrings`. `parts = builtCondition.split(...)` -> `['user_id = ', '?', ' AND action = ', '?', '']`
    // QueryBuilder `_where` then reconstructs it, adding params to queryArgs. `(user_id = ? AND action = ?)`
    // So the final subquery SQL will be `SELECT id FROM permissions WHERE (user_id = ? AND action = ?)`
    // And the final outer query SQL will be `SELECT * FROM documents WHERE (EXISTS (SELECT id FROM permissions WHERE (user_id = ? AND action = ?)))`

    // If the where in subquery was instead `.where('user_id = ?', [100]).where('action = ?', ['edit'])`
    // then sub.getOptions().where.conditions would be `['user_id = ?', 'action = ?']`
    // QueryBuilder `_where` would process these into `(user_id = ?)` and `(action = ?)`, joined by AND.
    // Resulting in `WHERE (user_id = ?) AND (action = ?)`. The parentheses around each are correct.
    // The current subquery uses a single string `where('user_id = ? AND action = ?', [100, 'edit'])`
    // The modular select builder `where` processes this into a single condition string `user_id = ? AND action = ?` and its params `[100, 'edit']`.
    // This single string goes into `_where`'s `conditionStrings`.
    // `_where` splits this single string "user_id = ? AND action = ?" by token/?, processes it, and wraps it: `(user_id = ? AND action = ?)`
    // So the subquery SQL is `SELECT id FROM permissions WHERE (user_id = ? AND action = ?)`
    // The outer query is `WHERE (EXISTS (SELECT id FROM permissions WHERE (user_id = ? AND action = ?)))`
    expect(q.query).toEqual(
      'SELECT * FROM documents WHERE EXISTS (SELECT id FROM permissions WHERE user_id = ? AND action = ?)'
    )
    expect(q.arguments).toEqual([100, 'edit'])
  })

  it('column = (subquery) - scalar subquery', () => {
    const sub = new QuerybuilderTest().select('settings').fields('value').where('key = ?', ['default_role']).limit(1) // limit is important for scalar subquery
    const q = new QuerybuilderTest().select('users').where('role = ?', [sub.getOptions()]).getQueryAll()

    expect(q.query).toEqual('SELECT * FROM users WHERE role = (SELECT value FROM settings WHERE key = ? LIMIT 1)')
    expect(q.arguments).toEqual(['default_role'])
  })

  it('Multiple subqueries', () => {
    const sub1 = new QuerybuilderTest().select('group_members').fields('user_id').where('group_id = ?', [1])
    const sub2 = new QuerybuilderTest().select('banned_users').fields('user_id').where('reason = ?', ['spam'])
    const q = new QuerybuilderTest()
      .select('users')
      .where('id IN ?', [sub1.getOptions()])
      .where('id NOT IN ?', [sub2.getOptions()])
      .getQueryAll()

    expect(q.query).toEqual(
      'SELECT * FROM users WHERE (id IN (SELECT user_id FROM group_members WHERE group_id = ?)) AND (id NOT IN (SELECT user_id FROM banned_users WHERE reason = ?))'
    )
    expect(q.arguments).toEqual([1, 'spam'])
  })

  it('Subquery in HAVING clause', () => {
    // Subquery to get customer_ids with total order sum > 1000
    const sub = new QuerybuilderTest()
      .select('orders')
      .fields('customer_id')
      .groupBy('customer_id')
      .having('SUM(total) > ?', [1000])

    // Main query to get customer details for those identified by subquery
    const q = new QuerybuilderTest()
      .select('customers')
      .fields(['id', 'name', 'COUNT(orders.id) as order_count'])
      .join({ table: 'orders', on: 'customers.id = orders.customer_id' })
      .groupBy(['customers.id', 'customers.name']) // Group by an array of fields
      .having('id IN ?', [sub.getOptions()])
      .getQueryAll()

    // Expected SQL for subquery: SELECT customer_id FROM orders GROUP BY customer_id HAVING (SUM(total) > ?)
    // Expected SQL for main query:
    // SELECT id, name, COUNT(orders.id) as order_count
    // FROM customers JOIN orders ON customers.id = orders.customer_id
    // GROUP BY customers.id, customers.name
    // HAVING (id IN (SELECT customer_id FROM orders GROUP BY customer_id HAVING (SUM(total) > ?)))
    expect(q.query).toEqual(
      'SELECT id, name, COUNT(orders.id) as order_count FROM customers' +
        ' JOIN orders ON customers.id = orders.customer_id' +
        ' GROUP BY customers.id, customers.name' +
        ' HAVING id IN (SELECT customer_id FROM orders GROUP BY customer_id HAVING SUM(total) > ?)'
    )
    expect(q.arguments).toEqual([1000])
  })

  it('HAVING with numbered param reuse', () => {
    const q = new QuerybuilderTest().fetchAll({
      tableName: 'sales',
      fields: ['region', 'SUM(amount) as total'],
      groupBy: 'region',
      having: {
        conditions: 'SUM(amount) > ?1 AND AVG(amount) > ?1',
        params: [1000],
      },
    })

    expect(q.query).toEqual(
      'SELECT region, SUM(amount) as total FROM sales GROUP BY region HAVING SUM(amount) > ?1 AND AVG(amount) > ?1'
    )
    expect(q.arguments).toEqual([1000])
  })

  it('HAVING with multiple conditions reusing numbered params', () => {
    const q = new QuerybuilderTest().fetchAll({
      tableName: 'orders',
      fields: ['customer_id', 'COUNT(*) as order_count', 'SUM(total) as total_spent'],
      groupBy: 'customer_id',
      having: {
        conditions: ['COUNT(*) >= ?1', 'SUM(total) >= ?1'],
        params: [100],
      },
    })

    expect(q.query).toEqual(
      'SELECT customer_id, COUNT(*) as order_count, SUM(total) as total_spent FROM orders' +
        ' GROUP BY customer_id HAVING (COUNT(*) >= ?1) AND (SUM(total) >= ?1)'
    )
    expect(q.arguments).toEqual([100])
  })
})

describe('WHERE convenience methods', () => {
  it('.when() with truthy condition applies callback', () => {
    const result = new QuerybuilderTest()
      .select('testTable')
      .when(true, (q) => q.where('active = ?', 1))
      .getQueryAll()

    expect(result.query).toEqual('SELECT * FROM testTable WHERE active = ?')
    expect(result.arguments).toEqual([1])
  })

  it('.when() with falsy conditions returns builder unchanged', () => {
    for (const falsyValue of [null, undefined, false, 0, '']) {
      const result = new QuerybuilderTest()
        .select('testTable')
        .when(falsyValue, (q) => q.where('active = ?', 1))
        .getQueryAll()

      expect(result.query).toEqual('SELECT * FROM testTable')
      expect(result.arguments).toEqual([])
    }
  })

  it('.when() chained multiple times', () => {
    const nameFilter = 'john'
    const roleFilter = null

    const result = new QuerybuilderTest()
      .select('testTable')
      .when(nameFilter, (q) => q.where('name = ?', nameFilter))
      .when(roleFilter, (q) => q.where('role = ?', roleFilter))
      .getQueryAll()

    expect(result.query).toEqual('SELECT * FROM testTable WHERE name = ?')
    expect(result.arguments).toEqual(['john'])
  })

  it('.when() with truthy condition applies callback, not otherwise', () => {
    const result = new QuerybuilderTest()
      .select('testTable')
      .when(
        true,
        (q) => q.where('stock > ?', 0),
        (q) => q.where('stock = ?', 0)
      )
      .getQueryAll()

    expect(result.query).toEqual('SELECT * FROM testTable WHERE stock > ?')
    expect(result.arguments).toEqual([0])
  })

  it('.when() with falsy condition applies otherwise callback', () => {
    const result = new QuerybuilderTest()
      .select('testTable')
      .when(
        false,
        (q) => q.where('stock > ?', 0),
        (q) => q.where('stock = ?', 0)
      )
      .getQueryAll()

    expect(result.query).toEqual('SELECT * FROM testTable WHERE stock = ?')
    expect(result.arguments).toEqual([0])
  })

  it('.when() with falsy condition and no otherwise returns builder unchanged', () => {
    for (const falsyValue of [null, undefined, false, 0, '']) {
      const result = new QuerybuilderTest()
        .select('testTable')
        .when(falsyValue, (q) => q.where('active = ?', 1), undefined)
        .getQueryAll()

      expect(result.query).toEqual('SELECT * FROM testTable')
      expect(result.arguments).toEqual([])
    }
  })

  it('.when() otherwise can chain additional methods', () => {
    const isArchive = false

    const result = new QuerybuilderTest()
      .select('testTable')
      .when(
        isArchive,
        (q) => q.where('status = ?', 'archived').orderBy('archived_at'),
        (q) => q.where('status = ?', 'active').orderBy('created_at')
      )
      .getQueryAll()

    expect(result.query).toEqual('SELECT * FROM testTable WHERE status = ? ORDER BY created_at')
    expect(result.arguments).toEqual(['active'])
  })

  it('.whereNull(column)', () => {
    const result = new QuerybuilderTest().select('testTable').whereNull('deleted_at').getQueryAll()

    expect(result.query).toEqual('SELECT * FROM testTable WHERE deleted_at IS NULL')
    expect(result.arguments).toEqual([])
  })

  it('.whereNotNull(column)', () => {
    const result = new QuerybuilderTest().select('testTable').whereNotNull('email_verified_at').getQueryAll()

    expect(result.query).toEqual('SELECT * FROM testTable WHERE email_verified_at IS NOT NULL')
    expect(result.arguments).toEqual([])
  })

  it('.whereNull() combined with .where()', () => {
    const result = new QuerybuilderTest()
      .select('testTable')
      .where('active = ?', 1)
      .whereNull('deleted_at')
      .getQueryAll()

    expect(result.query).toEqual('SELECT * FROM testTable WHERE (active = ?) AND (deleted_at IS NULL)')
    expect(result.arguments).toEqual([1])
  })

  it('.whereBetween(column, [min, max])', () => {
    const result = new QuerybuilderTest().select('testTable').whereBetween('price', [10, 100]).getQueryAll()

    expect(result.query).toEqual('SELECT * FROM testTable WHERE price BETWEEN ? AND ?')
    expect(result.arguments).toEqual([10, 100])
  })

  it('.whereNotBetween(column, [min, max])', () => {
    const result = new QuerybuilderTest().select('testTable').whereNotBetween('price', [10, 100]).getQueryAll()

    expect(result.query).toEqual('SELECT * FROM testTable WHERE price NOT BETWEEN ? AND ?')
    expect(result.arguments).toEqual([10, 100])
  })

  it('.whereLike(column, pattern)', () => {
    const result = new QuerybuilderTest().select('testTable').whereLike('name', '%john%').getQueryAll()

    expect(result.query).toEqual('SELECT * FROM testTable WHERE name LIKE ?')
    expect(result.arguments).toEqual(['%john%'])
  })

  it('.whereNotLike(column, pattern)', () => {
    const result = new QuerybuilderTest().select('testTable').whereNotLike('email', '%@spam.com').getQueryAll()

    expect(result.query).toEqual('SELECT * FROM testTable WHERE email NOT LIKE ?')
    expect(result.arguments).toEqual(['%@spam.com'])
  })

  it('.whereNotIn single field', () => {
    const result = new QuerybuilderTest()
      .select('testTable')
      .whereNotIn('status', ['banned', 'suspended'])
      .getQueryAll()

    expect(result.query).toEqual('SELECT * FROM testTable WHERE status NOT IN (?, ?)')
    expect(result.arguments).toEqual(['banned', 'suspended'])
  })

  it('.whereNotIn multiple fields', () => {
    const result = new QuerybuilderTest()
      .select('testTable')
      .whereNotIn(
        ['field', 'test'],
        [
          ['a', 1],
          ['b', 2],
        ]
      )
      .getQueryAll()

    expect(result.query).toEqual(
      'SELECT * FROM testTable WHERE NOT ((field = ? AND test = ?) OR (field = ? AND test = ?))'
    )
    expect(result.arguments).toEqual(['a', 1, 'b', 2])
  })

  it('.whereNotIn with empty array is a no-op', () => {
    const result = new QuerybuilderTest().select('testTable').whereNotIn('status', []).getQueryAll()

    expect(result.query).toEqual('SELECT * FROM testTable')
    expect(result.arguments).toEqual([])
  })

  it('combined convenience methods compose correctly', () => {
    const result = new QuerybuilderTest()
      .select('testTable')
      .where('active = ?', 1)
      .whereNull('deleted_at')
      .whereBetween('age', [18, 65])
      .whereLike('name', '%test%')
      .getQueryAll()

    expect(result.query).toEqual(
      'SELECT * FROM testTable WHERE (active = ?) AND (deleted_at IS NULL) AND (age BETWEEN ? AND ?) AND (name LIKE ?)'
    )
    expect(result.arguments).toEqual([1, 18, 65, '%test%'])
  })
})

describe('INDEXED BY', () => {
  it('select with indexed by', async () => {
    for (const result of [
      new QuerybuilderTest().fetchAll({
        tableName: 'testTable',
        indexedBy: 'idx_field',
        where: {
          conditions: 'field = ?',
          params: ['test'],
        },
      }),
      new QuerybuilderTest().select('testTable').indexedBy('idx_field').where('field = ?', 'test').getQueryAll(),
    ]) {
      expect(result.query).toEqual('SELECT * FROM testTable INDEXED BY idx_field WHERE field = ?')
      expect(result.arguments).toEqual(['test'])
      expect(result.fetchType).toEqual('ALL')
    }
  })

  it('select with not indexed', async () => {
    for (const result of [
      new QuerybuilderTest().fetchAll({
        tableName: 'testTable',
        indexedBy: false,
      }),
      new QuerybuilderTest().select('testTable').notIndexed().getQueryAll(),
    ]) {
      expect(result.query).toEqual('SELECT * FROM testTable NOT INDEXED')
      expect(result.arguments).toEqual([])
      expect(result.fetchType).toEqual('ALL')
    }
  })

  it('count with indexed by', async () => {
    for (const result of [
      (await new QuerybuilderTest()
        .fetchAll({
          tableName: 'testTable',
          indexedBy: 'idx_field',
          where: {
            conditions: 'field = ?',
            params: ['test'],
          },
        })
        .count()) as unknown as TestQueryResult,
      (await new QuerybuilderTest()
        .select('testTable')
        .indexedBy('idx_field')
        .where('field = ?', 'test')
        .count()) as unknown as TestQueryResult,
    ]) {
      expect(result.results.query).toEqual(
        'SELECT count(*) as total FROM testTable INDEXED BY idx_field WHERE field = ? LIMIT 1'
      )
      expect(result.results.arguments).toEqual(['test'])
      expect(result.results.fetchType).toEqual('ONE')
    }
  })

  it('join with alias and indexed by', async () => {
    for (const result of [
      new QuerybuilderTest().fetchAll({
        tableName: 'testTable',
        join: {
          type: JoinTypes.INNER,
          table: 'employees',
          alias: 'e',
          indexedBy: 'idx_employees_id',
          on: 'testTable.employee_id = e.id',
        },
      }),
      new QuerybuilderTest()
        .select('testTable')
        .innerJoin({
          table: 'employees',
          alias: 'e',
          indexedBy: 'idx_employees_id',
          on: 'testTable.employee_id = e.id',
        })
        .getQueryAll(),
    ]) {
      expect(result.query).toEqual(
        'SELECT * FROM testTable INNER JOIN employees AS e INDEXED BY idx_employees_id ON testTable.employee_id = e.id'
      )
      expect(result.arguments).toEqual([])
      expect(result.fetchType).toEqual('ALL')
    }
  })

  it('join helpers with not indexed and without an ON clause', async () => {
    const result = new QuerybuilderTest()
      .select('testTable')
      .leftJoin({ table: 'offices', indexedBy: false, on: 'testTable.office_id = offices.id' })
      .crossJoin({ table: 'employees', indexedBy: 'idx_employees_id' })
      .getQueryAll()

    expect(result.query).toEqual(
      'SELECT * FROM testTable LEFT JOIN offices NOT INDEXED ON testTable.office_id = offices.id CROSS JOIN employees INDEXED BY idx_employees_id'
    )
  })

  it('rejects indexed by on joined subqueries', async () => {
    const qb = new QuerybuilderTest()

    expect(() =>
      qb
        .select('testTable')
        .join({ table: qb.select('employees'), alias: 'e', indexedBy: 'idx_employees_id', on: 'testTable.id = e.id' })
        .getQueryAll()
    ).toThrow(InvalidConfigurationError)
    expect(() =>
      qb
        .select('testTable')
        .join({ table: new Raw('json_each(testTable.tags)'), indexedBy: false, on: '' })
        .getQueryAll()
    ).toThrow(InvalidConfigurationError)
  })

  it('indexed by in CTE and set operation queries', async () => {
    const qb = new QuerybuilderTest()
    const result = qb
      .select('active_users')
      .with('active_users', qb.select('users').indexedBy('idx_users_status').where('status = ?', 'active'))
      .union(qb.select('archived_users').notIndexed())
      .getQueryAll()

    expect(result.query).toEqual(
      'WITH active_users AS (SELECT * FROM users INDEXED BY idx_users_status WHERE status = ?) SELECT * FROM active_users UNION SELECT * FROM archived_users NOT INDEXED'
    )
    expect(result.arguments).toEqual(['active'])
  })
})
