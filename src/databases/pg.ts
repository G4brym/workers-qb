import { QueryBuilder } from '../builder'
import { FetchTypes } from '../enums'
import { PGResult, QueryBuilderOptions } from '../interfaces'
import { asyncMigrationsBuilder, MigrationOptions } from '../migrations'
import { TableSchema } from '../schema'
import { Query } from '../tools'

class PGMigrationsBuilder extends asyncMigrationsBuilder<PGResult> {
  async initialize(): Promise<void> {
    await this._builder
      .createTable({
        tableName: this._tableName,
        schema: `id         SERIAL PRIMARY KEY,
               name       TEXT UNIQUE,
               applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL`,
        ifNotExists: true,
      })
      .execute()
  }

  async apply(): Promise<Array<{ name: string; sql: string }>> {
    const appliedMigrations: Array<{ name: string; sql: string }> = []

    for (const migration of await this.getUnapplied()) {
      try {
        await this._builder.raw({ query: 'BEGIN' }).execute()

        await this._builder
          .raw({
            query: migration.sql,
          })
          .execute()

        await this._builder
          .raw({
            query: `INSERT INTO ${this._tableName} (name)
            values (?);`,
            args: [migration.name],
          })
          .execute()

        await this._builder.raw({ query: 'COMMIT' }).execute()
        appliedMigrations.push(migration)
      } catch (error) {
        // Sent directly, so that hooks can't leave the transaction open. A lost connection must not hide the error.
        try {
          await (this._builder as PGQB).db.query({ text: 'ROLLBACK' })
        } catch {}
        throw error
      }
    }

    return appliedMigrations
  }
}

export class PGQB<Schema extends TableSchema = {}> extends QueryBuilder<Schema, PGResult, true> {
  protected dialect = 'postgres' as const
  public db: any

  constructor(db: any, options?: QueryBuilderOptions) {
    super(options)
    this.db = db
  }

  migrations(options: MigrationOptions) {
    return new PGMigrationsBuilder(options, this)
  }

  async connect() {
    await this.db.connect()
  }

  async close() {
    await this.db.end()
  }

  async execute(query: Query) {
    const startTime = Date.now()
    const processedQuery = await this._runBeforeQuery(query, 'postgres')

    const result = await this.loggerWrapper(query, this.options.logger, async () => {
      let result

      if (processedQuery.args) {
        result = await this.db.query({
          values: processedQuery.args,
          text: processedQuery.query,
        })
      } else {
        result = await this.db.query({
          text: processedQuery.query,
        })
      }

      if (query.fetchType === FetchTypes.ONE || query.fetchType === FetchTypes.ALL) {
        return {
          command: result.command,
          lastRowId: result.oid,
          rowCount: result.rowCount,
          results: query.fetchType === FetchTypes.ONE ? result.rows[0] : result.rows,
        }
      }

      return {
        command: result.command,
        lastRowId: result.oid,
        rowCount: result.rowCount,
      }
    })

    if (this.options.afterQuery) {
      return await this.options.afterQuery(result, processedQuery, Date.now() - startTime)
    }

    return result
  }
}
