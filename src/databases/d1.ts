import { QueryBuilder } from '../builder'
import { FetchTypes } from '../enums'
import { D1Result, QueryBuilderOptions, RawQuery } from '../interfaces'
import { asyncMigrationsBuilder, MigrationOptions } from '../migrations'
import { TableSchema } from '../schema'
import { Query } from '../tools'

interface D1Database {
  prepare: any
  batch: any
  exec: any
}

export class D1QB<Schema extends TableSchema = {}> extends QueryBuilder<Schema, D1Result, true> {
  protected dialect = 'sqlite' as const
  public db: any
  constructor(db: D1Database, options?: QueryBuilderOptions) {
    super(options)
    this.db = db
  }

  migrations(options: MigrationOptions) {
    return new asyncMigrationsBuilder<D1Result>(options, this)
  }

  async execute(query: Query) {
    const startTime = Date.now()

    const processedQuery = await this._runBeforeQuery(query, 'sqlite')

    const result = await this.loggerWrapper(query, this.options.logger, async () => {
      let stmt = this.db.prepare(processedQuery.query)

      if (processedQuery.args) {
        stmt = stmt.bind(...processedQuery.args)
      }

      if (query.fetchType === FetchTypes.ONE || query.fetchType === FetchTypes.ALL) {
        const resp = await stmt.all()

        const meta = resp.meta as any
        return {
          changes: meta?.changes,
          duration: meta?.duration,
          last_row_id: meta?.last_row_id,
          served_by: meta?.served_by,
          rowsRead: meta?.rows_read,
          rowsWritten: meta?.rows_written,
          meta: resp.meta,
          success: resp.success,
          results: query.fetchType === FetchTypes.ONE ? resp.results[0] : resp.results,
        }
      }

      return stmt.run()
    })

    // Run afterQuery hook if registered
    if (this.options.afterQuery) {
      const duration = Date.now() - startTime
      return await this.options.afterQuery(result, processedQuery, duration)
    }

    return result
  }

  async batchExecute(queryArray: Query[]) {
    const startTime = Date.now()

    const processedQueries: RawQuery[] = []
    for (const query of queryArray) {
      processedQueries.push(await this._runBeforeQuery(query, 'sqlite'))
    }

    const results = await this.loggerWrapper(queryArray, this.options.logger, async () => {
      const statements = processedQueries.map((query) => {
        let stmt = this.db.prepare(query.query)
        if (query.args) {
          stmt = stmt.bind(...query.args)
        }
        return stmt
      })

      const responses = await this.db.batch(statements)

      return responses.map(
        (
          resp: {
            results?: any[]
            success: boolean
            meta: {
              duration: number
              changes: any
              last_row_id: any
              served_by: any
              rows_read: any
              rows_written: any
            }
          },
          i: number
        ) => {
          if (queryArray && queryArray[i] !== undefined && queryArray[i]?.fetchType) {
            return {
              changes: resp.meta?.changes,
              duration: resp.meta?.duration,
              last_row_id: resp.meta?.last_row_id,
              served_by: resp.meta?.served_by,
              rowsRead: resp.meta?.rows_read,
              rowsWritten: resp.meta?.rows_written,
              meta: resp.meta,
              success: resp.success,
              results: queryArray[i]?.fetchType === FetchTypes.ONE ? resp.results?.[0] : resp.results,
            }
          }
          return {
            changes: resp.meta?.changes,
            duration: resp.meta?.duration,
            last_row_id: resp.meta?.last_row_id,
            served_by: resp.meta?.served_by,
            rowsRead: resp.meta?.rows_read,
            rowsWritten: resp.meta?.rows_written,
            meta: resp.meta,
            success: resp.success,
          }
        }
      )
    })

    if (this.options.afterQuery) {
      // Queries of a batch aren't timed individually, so each one gets the duration of the whole batch
      const duration = Date.now() - startTime
      for (let i = 0; i < results.length; i++) {
        results[i] = await this.options.afterQuery(results[i], processedQueries[i]!, duration)
      }
    }

    return results
  }

  /**
   * Execute multiple queries atomically as a transaction.
   * D1 uses batching for transactions - all queries succeed or all fail together.
   *
   * @param callback - A function that receives a transaction builder and returns queries to execute
   * @returns Array of results from all queries in the transaction
   *
   * @example
   * const results = await qb.transaction(async (tx) => {
   *   return [
   *     tx.insert({ tableName: 'orders', data: { user_id: 1, total: 100 } }),
   *     tx.update({ tableName: 'users', data: { balance: 50 }, where: { conditions: 'id = ?', params: [1] } }),
   *   ]
   * })
   */
  async transaction<T extends Query<any, true>[]>(callback: (tx: D1QB<Schema>) => T | Promise<T>): Promise<any[]> {
    const queries = await callback(this)
    return this.batchExecute(queries)
  }
}
