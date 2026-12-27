import { QueryBuilder } from '../builder'
import { FetchTypes } from '../enums'
import { InvalidConfigurationError } from '../errors'
import { DOResult, QueryBuilderOptions, RawQuery } from '../interfaces'
import { syncLoggerWrapper } from '../logger'
import { MigrationOptions, syncMigrationsBuilder } from '../migrations'
import { TableSchema } from '../schema'
import { Query } from '../tools'

interface SqlStorage {
  exec: any
  get databaseSize(): number
  Cursor: any
  Statement: any
}

interface DurableObjectStorage {
  sql: SqlStorage
  transactionSync<T>(callback: () => T): T
}

export class DOQB<Schema extends TableSchema = {}> extends QueryBuilder<Schema, DOResult, false> {
  protected dialect = 'sqlite' as const
  public db: SqlStorage
  private storage?: DurableObjectStorage
  loggerWrapper = syncLoggerWrapper

  /**
   * @param storage - The Durable Object storage (`ctx.storage`). Passing only `ctx.storage.sql` is also supported, but
   *                  `transaction()` won't be available.
   */
  constructor(storage: DurableObjectStorage | SqlStorage, options?: QueryBuilderOptions<false>) {
    super(options)
    if (storage && 'transactionSync' in storage) {
      this.storage = storage
      this.db = storage.sql
    } else {
      this.db = storage
    }
  }

  migrations(options: MigrationOptions) {
    return new syncMigrationsBuilder<DOResult>(options, this)
  }

  execute(query: Query<any, false>) {
    const startTime = Date.now()

    const processedQuery = this._runBeforeQuerySync(query)

    const result = this.loggerWrapper(query, this.options.logger, () => {
      let cursor
      if (processedQuery.args) {
        cursor = this.db.exec(processedQuery.query, ...processedQuery.args)
      } else {
        cursor = this.db.exec(processedQuery.query)
      }

      const resultArray = cursor.toArray()
      const rowsRead = cursor.rowsRead
      const rowsWritten = cursor.rowsWritten

      if (query.fetchType === FetchTypes.ONE) {
        return {
          results: resultArray.length > 0 ? resultArray[0] : undefined,
          rowsRead,
          rowsWritten,
        }
      }

      return {
        results: resultArray,
        rowsRead,
        rowsWritten,
      }
    })

    // Run afterQuery hook if registered
    if (this.options.afterQuery) {
      const duration = Date.now() - startTime
      return this.options.afterQuery(result, processedQuery, duration)
    }

    return result
  }

  private _runBeforeQuerySync(query: Query<any, false>): RawQuery {
    const rawQuery: RawQuery = { ...query.toObject(), query: query.toStatement('sqlite') }
    return this.options.beforeQuery?.(rawQuery, this._getQueryType(query.query)) || rawQuery
  }

  lazyExecute(query: Query<any, false>): Iterable<any> {
    const processedQuery = this._runBeforeQuerySync(query)

    return this.loggerWrapper(query, this.options.logger, () => {
      return this.db.exec(processedQuery.query, ...(processedQuery.args ?? []))
    })
  }

  /**
   * Execute multiple queries atomically as a transaction.
   * All changes are rolled back if the callback throws.
   * Never pass an async callback: it throws, but the queries after its first `await` still run and are saved.
   * Requires the query builder to be created with `ctx.storage` instead of `ctx.storage.sql`.
   *
   * @param callback - A synchronous function that receives the query builder and executes queries
   * @returns The return value of the callback
   *
   * @example
   * // Inside a Durable Object
   * const qb = new DOQB(this.ctx.storage)
   *
   * qb.transaction((tx) => {
   *   tx.insert({ tableName: 'orders', data: { user_id: 1, total: 100 } }).execute()
   *   tx.update({ tableName: 'users', data: { balance: 50 }, where: { conditions: 'id = ?', params: [1] } }).execute()
   * })
   */
  transaction<T>(callback: (tx: DOQB<Schema>) => T): T {
    if (!this.storage) {
      throw new InvalidConfigurationError(
        'transaction() needs access to the Durable Object storage',
        'Create the query builder with new DOQB(ctx.storage) instead of new DOQB(ctx.storage.sql).'
      )
    }

    return this.storage.transactionSync(() => {
      const result = callback(this)
      if (result instanceof Promise) {
        // Throwing rolls back the queries that already ran. The ones after the first await can't be stopped, and run
        // outside of the transaction.
        result.catch(() => {})
        throw new InvalidConfigurationError(
          'The transaction() callback must be synchronous',
          'DOQB queries are synchronous, so remove async/await from the callback.'
        )
      }
      return result
    })
  }
}
