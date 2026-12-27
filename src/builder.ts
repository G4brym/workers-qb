import { ConflictTypes, FetchTypes, JoinTypes, OrderTypes } from './enums'
import {
  InvalidConfigurationError,
  MissingDataError,
  MissingSubqueryContextError,
  ParameterMismatchError,
  SubqueryTokenError,
} from './errors'
import {
  AfterQueryHook,
  ArrayResult,
  BeforeQueryHook,
  ConflictUpsert,
  DefaultObject,
  DefaultReturnObject,
  Delete,
  DeleteReturning,
  DeleteWithoutReturning,
  InferResult,
  Insert,
  InsertMultiple,
  InsertOne,
  InsertWithoutReturning,
  Join,
  MaybeAsync,
  OneResult,
  Primitive,
  QueryBuilderOptions,
  QueryLoggerMeta,
  RawQuery,
  RawQueryFetchAll,
  RawQueryFetchOne,
  RawQueryWithoutFetching,
  SelectAll,
  SelectOne,
  SqlExpression,
  TypedDelete,
  TypedInsert,
  TypedSelectAll,
  TypedSelectOne,
  TypedUpdate,
  Update,
  UpdateReturning,
  UpdateWithoutReturning,
  Where,
} from './interfaces'
import { asyncLoggerWrapper, defaultLogger } from './logger'
import { SelectBuilder } from './modularBuilder'
import { bindParameters, readPlaceholders } from './parameters'
import { ColumnName, TableName, TableSchema } from './schema'
import {
  renderConflictType,
  renderExpression,
  renderIdentifier,
  renderJoinCondition,
  renderJoinType,
  renderOrderBy,
  renderOrderDirection,
  renderSetOperationType,
} from './sql'
import {
  mapSql,
  QUERY_SOURCE_TOKEN,
  Query,
  QueryWithExtra,
  Raw,
  renderParameter,
  renderRaw,
  renderRawSql,
  SqlDialect,
} from './tools'

type ConditionContext = {
  subQueryPlaceholders?: Record<string, SelectAll>
  queryArgs: any[]
  numberParameters?: boolean
  // Only provided by _select, as other statements don't support subqueries
  toSQLCompiler?: (params: SelectAll, queryArgs: any[]) => string
  renderSource?: () => string
}

export class QueryBuilder<
  Schema extends TableSchema = {},
  GenericResultWrapper = unknown,
  IsAsync extends boolean = true,
> {
  protected options: QueryBuilderOptions<IsAsync>
  loggerWrapper = asyncLoggerWrapper
  /** Syntax of the literals and comments that are kept as they are. Adapters of other databases can leave it undefined */
  protected dialect?: SqlDialect

  constructor(options?: QueryBuilderOptions<IsAsync>) {
    this.options = options || {}
  }

  setDebugger(state: boolean): void {
    if (state === true) {
      if (this.options.logger) {
        // a logger already exists, so it shouldn't be overwritten
        return
      }

      this.options.logger = defaultLogger
    } else {
      this.options.logger = undefined
    }
  }

  /**
   * Register a hook to be called before each query execution.
   * The hook can modify the query or throw to cancel execution.
   *
   * @param hook - The hook function to call before query execution
   *
   * @example
   * qb.beforeQuery((query, type) => {
   *   // Refuse to run deletes that would affect the whole table
   *   if (type === 'DELETE' && !query.query.includes('WHERE')) {
   *     throw new Error('DELETE without WHERE is not allowed')
   *   }
   * })
   */
  beforeQuery(hook: BeforeQueryHook<IsAsync>): this {
    this.options.beforeQuery = hook
    return this
  }

  /**
   * Register a hook to be called after each query execution.
   * The hook receives the result and must return it, optionally modified.
   * It does not run for lazy queries, because their rows are only read while iterating.
   *
   * @param hook - The hook function to call after query execution
   *
   * @example
   * qb.afterQuery((result, query, duration) => {
   *   metrics.record(query.query, duration)
   *   return result
   * })
   */
  afterQuery(hook: AfterQueryHook<IsAsync>): this {
    this.options.afterQuery = hook
    return this
  }

  protected _getQueryType(sql: string): 'SELECT' | 'INSERT' | 'UPDATE' | 'DELETE' | 'RAW' {
    let code = ''
    mapSql(
      sql,
      this.dialect ?? 'sqlite',
      (part) => {
        code += part
        return part
      },
      (opaque) => {
        code += ' '
        return opaque
      }
    )

    // PostgreSQL can change data inside the CTEs of a SELECT
    const cteChange = code.match(/\bAS\s+(?:(?:NOT\s+)?MATERIALIZED\s+)?\(\s*(INSERT|UPDATE|DELETE)\b/i)?.[1]

    // The statement of a WITH query comes after its CTEs, which are inside parentheses
    let depth = 0
    for (const [token] of code.matchAll(/[()]|[\p{L}_][\p{L}\p{N}\p{M}_$]*/gu)) {
      if (token === '(') depth += 1
      else if (token === ')') depth -= 1
      else if (depth === 0) {
        const keyword = token.toUpperCase()
        if (keyword === 'SELECT' && cteChange) return cteChange.toUpperCase() as 'INSERT' | 'UPDATE' | 'DELETE'
        if (keyword === 'SELECT' || keyword === 'INSERT' || keyword === 'UPDATE' || keyword === 'DELETE') return keyword
        if (!/^\s*WITH\b/i.test(code)) return 'RAW'
      }
    }
    return 'RAW'
  }

  protected async _runBeforeQuery(query: Query<any, any>, dialect: SqlDialect): Promise<RawQuery> {
    const rawQuery: RawQuery = { ...query.toObject(), query: query.toStatement(dialect) }
    const hookResult = await this.options.beforeQuery?.(rawQuery, this._getQueryType(query.query))
    return (hookResult as RawQuery | void) || rawQuery
  }

  execute(query: Query<any, IsAsync>): MaybeAsync<IsAsync, any> {
    throw new Error('Execute method not implemented')
  }

  batchExecute(queryArray: Query<any, IsAsync>[]): MaybeAsync<IsAsync, any[]> {
    throw new Error('Batch execute method not implemented')
  }

  lazyExecute(query: Query<any, IsAsync>): IsAsync extends true ? Promise<AsyncIterable<any>> : Iterable<any> {
    throw new Error('Execute lazyExecute not implemented')
  }

  createTable<GenericResult = undefined>(params: {
    tableName: string
    schema: string
    ifNotExists?: boolean
  }): Query<ArrayResult<GenericResultWrapper, GenericResult, IsAsync>, IsAsync> {
    return new Query(
      (q) => {
        return this.execute(q)
      },
      `CREATE TABLE ${params.ifNotExists ? 'IF NOT EXISTS' : ''} ${renderIdentifier(params.tableName, 'table name')}
      ( ${params.schema})`,
      undefined,
      undefined,
      this.dialect
    )
  }

  dropTable<GenericResult = undefined>(params: {
    tableName: string
    ifExists?: boolean
  }): Query<ArrayResult<GenericResultWrapper, GenericResult, IsAsync>, IsAsync> {
    return new Query(
      (q) => {
        return this.execute(q)
      },
      `DROP TABLE ${params.ifExists ? 'IF EXISTS' : ''} ${renderIdentifier(params.tableName, 'table name')}`,
      undefined,
      undefined,
      this.dialect
    )
  }

  // Schema-aware overload: when Schema is defined, tableName is restricted to table names
  select<T extends TableName<Schema>>(tableName: T): SelectBuilder<Schema, GenericResultWrapper, Schema[T], IsAsync>
  // Fallback overload: when Schema is empty or explicit result type is provided
  select<GenericResult = DefaultReturnObject>(
    tableName: string
  ): SelectBuilder<{}, GenericResultWrapper, GenericResult, IsAsync>
  select<T extends string, GenericResult = DefaultReturnObject>(
    tableName: T
  ): SelectBuilder<Schema, GenericResultWrapper, GenericResult, IsAsync> {
    return new SelectBuilder<Schema, GenericResultWrapper, GenericResult, IsAsync>(
      {
        tableName: tableName,
        ...(this.dialect && { dialect: this.dialect }),
      },
      (params: SelectAll) => {
        return this.fetchAll<GenericResult>(params)
      },
      (params: SelectOne) => {
        return this.fetchOne<GenericResult>(params)
      }
    )
  }

  // Schema-aware overload: when Schema is defined
  fetchOne<T extends TableName<Schema>, F extends ColumnName<Schema, T> = ColumnName<Schema, T>>(
    params: TypedSelectOne<Schema, T, F>
  ): QueryWithExtra<
    GenericResultWrapper,
    OneResult<GenericResultWrapper, InferResult<Schema, T, F[] | undefined>>,
    IsAsync
  >
  // Fallback overload: when Schema is empty or explicit result type is provided
  fetchOne<GenericResult = DefaultReturnObject>(
    params: SelectOne
  ): QueryWithExtra<GenericResultWrapper, OneResult<GenericResultWrapper, GenericResult>, IsAsync>
  // Implementation signature - uses any for compatibility with both overloads
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  fetchOne(params: any): QueryWithExtra<GenericResultWrapper, any, IsAsync> {
    const queryArgs: any[] = []

    const mainSql = this._select({ ...params, limit: 1 } as SelectAll, queryArgs)
    const countSql = this._countSql(params)

    return new QueryWithExtra(
      (q) => {
        return this.execute(q)
      },
      mainSql,
      countSql,
      queryArgs, // Use the populated queryArgs from the main _select call
      FetchTypes.ONE,
      this.dialect
    )
  }

  // Schema-aware overload: when Schema is defined
  fetchAll<
    T extends TableName<Schema>,
    F extends ColumnName<Schema, T> = ColumnName<Schema, T>,
    P extends TypedSelectAll<Schema, T, F> = TypedSelectAll<Schema, T, F>,
  >(
    params: P
  ): QueryWithExtra<
    GenericResultWrapper,
    ArrayResult<
      GenericResultWrapper,
      InferResult<Schema, T, F[] | undefined>,
      IsAsync,
      P extends { lazy: true } ? true : false
    >,
    IsAsync
  >
  // Fallback overload: when Schema is empty or explicit result type is provided
  fetchAll<GenericResult = DefaultReturnObject, P extends SelectAll = SelectAll>(
    params: P
  ): QueryWithExtra<
    GenericResultWrapper,
    ArrayResult<GenericResultWrapper, GenericResult, IsAsync, P extends { lazy: true } ? true : false>,
    IsAsync
  >
  // Implementation signature - accepts any object with tableName
  fetchAll<GenericResult = DefaultReturnObject, P extends SelectAll = SelectAll>(
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    params: any
  ): QueryWithExtra<
    GenericResultWrapper,
    ArrayResult<GenericResultWrapper, GenericResult, IsAsync, P extends { lazy: true } ? true : false>,
    IsAsync
  > {
    const queryArgs: any[] = []

    const mainQueryParams = { ...params, lazy: undefined }
    const mainSql = this._select(mainQueryParams as SelectAll, queryArgs)
    const countSql = this._countSql(params)

    return new QueryWithExtra(
      (q) => {
        return (params as SelectAll).lazy
          ? (this.lazyExecute(q) as unknown as MaybeAsync<
              IsAsync,
              ArrayResult<GenericResultWrapper, any, IsAsync, P extends { lazy: true } ? true : false>
            >)
          : this.execute(q)
      },
      mainSql,
      countSql,
      queryArgs, // Use the populated queryArgs from the main _select call
      FetchTypes.ALL,
      this.dialect
    )
  }

  raw<GenericResult = DefaultReturnObject>(
    params: RawQueryFetchOne
  ): Query<OneResult<GenericResultWrapper, GenericResult>, IsAsync>
  raw<GenericResult = DefaultReturnObject>(
    params: RawQueryFetchAll
  ): Query<ArrayResult<GenericResultWrapper, GenericResult, IsAsync>, IsAsync>
  raw<GenericResult = DefaultReturnObject>(params: RawQueryWithoutFetching): Query<GenericResultWrapper, IsAsync>
  raw<GenericResult = DefaultReturnObject>(params: RawQuery): unknown {
    return new Query<any, IsAsync>(
      (q) => {
        return this.execute(q)
      },
      params.query,
      params.args,
      params.fetchType,
      this.dialect
    )
  }

  // Schema-aware overload: when Schema is defined
  insert<T extends TableName<Schema>>(params: TypedInsert<Schema, T>): Query<GenericResultWrapper, IsAsync>
  // Legacy overloads for backwards compatibility
  insert<GenericResult = DefaultReturnObject>(
    params: InsertOne
  ): Query<OneResult<GenericResultWrapper, GenericResult>, IsAsync>
  insert<GenericResult = DefaultReturnObject>(
    params: InsertMultiple
  ): Query<ArrayResult<GenericResultWrapper, GenericResult, IsAsync>, IsAsync>
  insert<GenericResult = DefaultReturnObject>(params: InsertWithoutReturning): Query<GenericResultWrapper, IsAsync>
  // Implementation signature - accepts any object with tableName
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  insert<GenericResult = DefaultReturnObject>(params: any): Query<any, IsAsync> {
    let args: any[] = []

    if (typeof params.onConflict === 'object') {
      // 1 - on conflict where parameters
      args = args.concat(this._parse_where_arguments(params.onConflict?.where))

      if (params.onConflict.data) {
        // 2 - on conflict data parameters
        args = args.concat(this._parse_arguments(params.onConflict.data))
      }
    }

    // 3 - insert data parameters
    for (const row of this._insertRows(params.data)) {
      args.push(...row.filter((value) => !(value instanceof Raw)))
    }

    const fetchType = Array.isArray(params.data) ? FetchTypes.ALL : FetchTypes.ONE

    return new Query<any, IsAsync>(
      (q) => {
        return this.execute(q)
      },
      this._insert(params),
      args,
      fetchType,
      this.dialect
    )
  }

  // Schema-aware overload: when Schema is defined
  update<T extends TableName<Schema>>(params: TypedUpdate<Schema, T>): Query<GenericResultWrapper, IsAsync>
  // Legacy overloads for backwards compatibility
  update<GenericResult = DefaultReturnObject>(
    params: UpdateReturning
  ): Query<ArrayResult<GenericResultWrapper, GenericResult, IsAsync>, IsAsync>
  update<GenericResult = DefaultReturnObject>(params: UpdateWithoutReturning): Query<GenericResultWrapper, IsAsync>
  // Implementation signature - accepts any object with tableName
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  update<GenericResult = DefaultReturnObject>(params: any): Query<any, IsAsync> {
    let args = this._parse_arguments(params.data)
    args = this._parse_where_arguments(params.where).concat(args)

    return new Query<any, IsAsync>(
      (q) => {
        return this.execute(q)
      },
      this._update(params),
      args,
      FetchTypes.ALL,
      this.dialect
    )
  }

  // Schema-aware overload: when Schema is defined
  delete<T extends TableName<Schema>>(params: TypedDelete<Schema, T>): Query<GenericResultWrapper, IsAsync>
  // Legacy overloads for backwards compatibility
  delete<GenericResult = DefaultReturnObject>(
    params: DeleteReturning
  ): Query<ArrayResult<GenericResultWrapper, GenericResult, IsAsync>, IsAsync>
  delete<GenericResult = DefaultReturnObject>(params: DeleteWithoutReturning): Query<GenericResultWrapper, IsAsync>
  // Implementation signature - accepts any object with tableName
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  delete<GenericResult = DefaultReturnObject>(params: any): Query<any, IsAsync> {
    const args = this._parse_where_arguments(params.where)

    return new Query<any, IsAsync>(
      (q) => {
        return this.execute(q)
      },
      this._delete(params),
      args.length > 0 ? args : undefined,
      FetchTypes.ALL,
      this.dialect
    )
  }

  protected _parse_arguments(row: DefaultObject): Array<any> {
    // Raw parameters are placed directly in the query, and keeping them here would result in more parameters that are
    // expected in the query and could result in weird results or outright errors when using PostgreSQL
    return Object.values(row).filter((value) => {
      return !(value instanceof Raw)
    })
  }

  protected _parse_where_arguments(value?: Where): Array<any> {
    // Only the arguments are used, so it doesn't matter which table is rendered
    const context: ConditionContext = { queryArgs: [], renderSource: () => '' }
    this._where(value, context)
    return context.queryArgs
  }

  protected _onConflict(resolution?: ConflictTypes | `${ConflictTypes}` | ConflictUpsert, tableName?: string): string {
    if (resolution) {
      if (typeof resolution === 'object') {
        const columns = Array.isArray(resolution.column) ? resolution.column : [resolution.column]

        const _update_query = this.update({
          tableName: '_REPLACE_',
          data: resolution.data,
          where: resolution.where,
        })
          .getStatement()
          .replace(' _REPLACE_', '') // Replace here is to lint the query
          // Conditions can also read the types of the columns from the table
          .replaceAll('FROM _REPLACE_ ', () => `FROM ${tableName} `)

        return ` ON CONFLICT (${columns
          .map((column) => renderIdentifier(column, 'conflict column'))
          .join(', ')}) DO ${_update_query}`
      }

      return `OR ${renderConflictType(resolution)} `
    }
    return ''
  }

  /**
   * Returns the values of each row in the column order of the first one.
   */
  protected _insertRows(input: Insert['data']): Primitive[][] {
    const data = Array.isArray(input) ? input : [input]
    if (!data[0]) {
      throw new MissingDataError('INSERT', 'data')
    }

    const columns = Object.keys(data[0])
    return data.map((row, index) => {
      if (Object.keys(row).length !== columns.length || !columns.every((column) => Object.hasOwn(row, column))) {
        throw new InvalidConfigurationError(
          `Row ${index} of the INSERT data doesn't have the same columns as the first row: ${columns.join(', ')}`,
          'Give every row the same keys, using null for empty values, or insert the rows separately.'
        )
      }
      return columns.map((column) => row[column]!)
    })
  }

  protected _insert(params: Insert): string {
    const rows = []

    const data = this._insertRows(params.data)
    const columns = Object.keys(Array.isArray(params.data) ? params.data[0]! : params.data)
      .map((column) => renderIdentifier(column, 'column name'))
      .join(', ')
    let index = 1

    let orConflict = ''
    let onConflict = ''
    if (params.onConflict && typeof params.onConflict === 'object') {
      onConflict = this._onConflict(params.onConflict, renderIdentifier(params.tableName, 'table name'))

      index += this._parse_where_arguments(params.onConflict?.where).length

      if (params.onConflict.data) {
        index += this._parse_arguments(params.onConflict.data).length
      }
    } else {
      orConflict = this._onConflict(params.onConflict)
    }

    for (const row of data) {
      const values: Array<string> = []
      row.forEach((value) => {
        if (value instanceof Raw) {
          // Raw parameters should not increase the index, as they are not a real parameter
          values.push(renderRaw(value))
        } else {
          values.push(renderParameter(index, index))
          index += 1
        }
      })

      rows.push(`(${values.join(', ')})`)
    }

    return (
      `INSERT ${orConflict} INTO ${renderIdentifier(params.tableName, 'table name')} (${columns})` +
      ` VALUES ${rows.join(', ')}` +
      onConflict +
      this._returning(params.returning)
    )
  }

  protected _update(params: Update): string {
    const whereParamsLength = this._parse_where_arguments(params.where).length

    const whereString = this._where(params.where, {
      queryArgs: [],
      numberParameters: true,
      renderSource: () => renderIdentifier(params.tableName, 'table name'),
    })

    const set: Array<string> = []
    let index = 1
    for (const [key, value] of Object.entries(params.data)) {
      if (value instanceof Raw) {
        // Raw parameters should not increase the index, as they are not a real parameter
        set.push(`${renderIdentifier(key, 'column name')} = ${renderRaw(value)}`)
      } else {
        const parameterIndex = whereParamsLength + index
        set.push(`${renderIdentifier(key, 'column name')} = ${renderParameter(parameterIndex, parameterIndex)}`)
        index += 1
      }
    }

    return (
      `UPDATE ${this._onConflict(params.onConflict)}${renderIdentifier(params.tableName, 'table name')}` +
      this._indexedBy(params.indexedBy) +
      ` SET ${set.join(', ')}` +
      whereString +
      this._returning(params.returning)
    )
  }

  protected _delete(params: Delete): string {
    return (
      `DELETE
            FROM ${renderIdentifier(params.tableName, 'table name')}` +
      this._indexedBy(params.indexedBy) +
      this._where(params.where, {
        queryArgs: [],
        renderSource: () => renderIdentifier(params.tableName, 'table name'),
      }) +
      this._orderBy(params.orderBy) +
      this._limit(params.limit) +
      this._offset(params.offset) +
      this._returning(params.returning)
    )
  }

  protected _select(params: SelectAll, queryArgs?: any[]): string {
    let newQueryArgs = queryArgs
    const isTopLevelCall = queryArgs === undefined
    if (isTopLevelCall) {
      newQueryArgs = []
    }

    // This assertion tells TypeScript that newQueryArgs is definitely assigned after the block above.
    const currentQueryArgs = newQueryArgs!

    const context = {
      subQueryPlaceholders: params.subQueryPlaceholders,
      queryArgs: currentQueryArgs,
      toSQLCompiler: this._select.bind(this),
      renderSource: (): string =>
        `${renderIdentifier(params.tableName, 'table name')}${this._join(params.join, context)}`,
    }

    // Build CTE clause (WITH ...) if present
    let cteClause = ''
    if (params.cteDefinitions && params.cteDefinitions.length > 0) {
      const cteParts: string[] = []
      for (const cte of params.cteDefinitions) {
        const cteColumns = cte.columns
          ? `(${cte.columns.map((column) => renderIdentifier(column, 'CTE column')).join(', ')})`
          : ''
        const cteSql = this._select(cte.query, currentQueryArgs)
        cteParts.push(`${renderIdentifier(cte.name, 'CTE name')}${cteColumns} AS (${cteSql})`)
      }
      cteClause = `WITH ${cteParts.join(', ')} `
    }

    let sql =
      cteClause +
      `SELECT ${this._distinct(params.distinct)}${this._fields(params.fields)}
       FROM ${renderIdentifier(params.tableName, 'table name')}` +
      this._indexedBy(params.indexedBy) +
      this._join(params.join, context) +
      this._where(params.where, context) +
      this._groupBy(params.groupBy) +
      this._having(params.having, context)

    // Handle set operations (UNION, INTERSECT, EXCEPT)
    // Note: ORDER BY, LIMIT, OFFSET apply to the combined result
    if (params.setOperations && params.setOperations.length > 0) {
      for (const setOp of params.setOperations) {
        const setQuerySql = this._select(setOp.query, currentQueryArgs)
        sql += ` ${renderSetOperationType(setOp.type)} ${setQuerySql}`
      }
    }

    sql += this._orderBy(params.orderBy) + this._limit(params.limit) + this._offset(params.offset)

    return sql
  }

  /**
   * Builds the query that counts the rows of a SELECT, ignoring its order, limit and offset.
   * It binds the same arguments, in the same order, as the SELECT itself.
   */
  protected _countSql(params: SelectAll): string {
    const countParams: SelectAll = { ...params, orderBy: undefined, limit: undefined, offset: undefined }

    const countRows = () => `SELECT count(*) as total FROM (${this._select(countParams, [])}) AS count_query LIMIT 1`

    // These clauses change how many rows are returned, so the rows of the full query have to be counted
    if (params.groupBy || params.having || params.distinct || params.setOperations?.length) {
      return countRows()
    }

    // Expressions can be aggregates, which return a single row, and DISTINCT can also be written in the fields
    const fields = Array.isArray(params.fields) ? params.fields : [params.fields ?? '*']
    if (fields.some((field) => field instanceof Raw || /\(|^\s*DISTINCT\b/i.test(field))) {
      return countRows()
    }

    return this._select({ ...countParams, fields: 'count(*) as total', limit: 1 }, [])
  }

  protected _distinct(value?: boolean | Array<SqlExpression>): string {
    if (!value) return ''
    if (value === true) return 'DISTINCT '
    // DISTINCT ON (columns) - PostgreSQL only
    return `DISTINCT ON (${value.map((item) => renderExpression(item, 'DISTINCT ON')).join(', ')}) `
  }

  protected _fields(value?: SqlExpression | Array<SqlExpression>): string {
    if (!value) return '*'
    if (!Array.isArray(value)) return value instanceof Raw ? renderRaw(value) : renderRawSql(value)

    return value.map((item) => (item instanceof Raw ? renderRaw(item) : renderRawSql(item))).join(', ')
  }

  protected _indexedBy(value?: string | false): string {
    if (value == null) return ''
    if (value === false) return ' NOT INDEXED'

    return ` INDEXED BY ${renderIdentifier(value, 'INDEXED BY')}`
  }

  protected _where(value: Where | undefined, context?: ConditionContext): string {
    return this._conditions('WHERE', value, context)
  }

  protected _having(value: Where | undefined, context?: ConditionContext): string {
    return this._conditions('HAVING', value, context)
  }

  private _conditions(clause: 'WHERE' | 'HAVING', value: Where | undefined, context?: ConditionContext): string {
    if (!value) return ''

    // Ensure context is initialized for standalone _where calls (e.g., in _delete, _update)
    const currentContext = context ?? { queryArgs: [] }

    let conditionStrings: string[]
    let primitiveParams: any[] = []

    if (typeof value === 'object' && !Array.isArray(value)) {
      conditionStrings = Array.isArray(value.conditions) ? value.conditions : [value.conditions]
      if (value.params != null) {
        primitiveParams = Array.isArray(value.params) ? value.params : [value.params]
      }
    } else if (Array.isArray(value)) {
      conditionStrings = value
    } else {
      // Assuming value is a single string condition
      conditionStrings = [value as string]
    }

    if (conditionStrings.length === 0) return ''

    const placeholders = readPlaceholders(conditionStrings, this.dialect)
    if (placeholders.length !== primitiveParams.length) {
      throw new ParameterMismatchError({
        clause,
        query: conditionStrings.join(' AND '),
        expectedParams: placeholders.length,
        receivedParams: primitiveParams.length,
      })
    }

    const { queryArgs } = currentContext
    const { bare, numbered } = bindParameters(placeholders, primitiveParams)
    const numberedSql = new Map<number, string>()
    let bareIndex = 0

    const bindArgument = (param: Primitive, displayIndex?: number): string => {
      if (param instanceof Raw) return renderRaw(param)
      queryArgs.push(param)
      return renderParameter(queryArgs.length, displayIndex)
    }

    // When the numbers match the positions of the arguments, they are kept in the public query
    const keepNumbers =
      queryArgs.length === 0 &&
      !conditionStrings.some((condition) => condition.includes('_TOKEN_')) &&
      bare.length === 0 &&
      primitiveParams.every((param, index) => numbered.has(index + 1) && !(param instanceof Raw))
    if (keepNumbers) {
      primitiveParams.forEach((param, index) => {
        numberedSql.set(index + 1, bindArgument(param, index + 1))
      })
    }

    const renderPart = (part: string): string => {
      if (part === '?') {
        return bindArgument(bare[bareIndex++]!, currentContext.numberParameters ? queryArgs.length + 1 : undefined)
      }

      if (/^\?\d+$/.test(part)) {
        const number = Number(part.slice(1))
        let sql = numberedSql.get(number)
        if (sql === undefined) {
          sql = bindArgument(numbered.get(number)!, queryArgs.length + 1)
          numberedSql.set(number, sql)
        }
        return sql
      }

      if (/^__SUBQUERY_TOKEN_\d+__$/.test(part)) {
        if (!currentContext.subQueryPlaceholders || !currentContext.toSQLCompiler) {
          throw new MissingSubqueryContextError()
        }
        const subQueryParams = currentContext.subQueryPlaceholders[part]
        if (!subQueryParams) {
          throw new SubqueryTokenError(part)
        }
        // The subquery's SQL is generated, and its arguments are added to the main query's argument list.
        return `(${currentContext.toSQLCompiler(subQueryParams, queryArgs)})`
      }

      if (part === QUERY_SOURCE_TOKEN) {
        if (!currentContext.renderSource) {
          throw new MissingSubqueryContextError()
        }
        return currentContext.renderSource()
      }

      return part
    }

    const processedConditions = conditionStrings.map((condition) =>
      mapSql(
        condition,
        this.dialect,
        // Split by token, numbered param (?1, ?2), or bare ?
        // Order matters: \?\d+ before \? to match numbered params first
        (code) =>
          code
            .split(/(__SUBQUERY_TOKEN_\d+__|__QUERY_SOURCE_TOKEN__|\?\d+|\?)/g)
            .map(renderPart)
            .join(''),
        // Question marks inside literals and comments aren't placeholders
        renderRawSql
      )
    )

    if (processedConditions.length === 0) return ''
    if (processedConditions.length === 1) {
      return ` ${clause} ${processedConditions[0]}`
    }
    return ` ${clause} (${processedConditions.join(') AND (')})`
  }

  protected _join(
    value: Join | Array<Join> | undefined,
    context: {
      // subQueryPlaceholders are not directly used by _join for its own structure,
      // but toSQLCompiler will need them if item.table is a SelectAll object
      // that itself has subQueryPlaceholders.
      subQueryPlaceholders?: Record<string, SelectAll>
      queryArgs: any[]
      toSQLCompiler: (params: SelectAll, queryArgs: any[]) => string
    }
  ): string {
    if (!value) return ''

    let joinArray: Join[]
    if (!Array.isArray(value)) {
      joinArray = [value]
    } else {
      joinArray = value
    }

    const joinQuery: Array<string> = []
    joinArray.forEach((item: Join) => {
      if (item.indexedBy != null && typeof item.table !== 'string') {
        throw new InvalidConfigurationError(
          'indexedBy can only be used when joining a table by name',
          'Set indexedBy on the subquery itself, or write the index clause inside the Raw expression.'
        )
      }

      const type = item.type ? `${renderJoinType(item.type)} ` : ''
      let tableSql: string
      if (typeof item.table === 'string') {
        tableSql = renderIdentifier(item.table, 'JOIN table')
      } else if (item.table instanceof Raw) {
        tableSql = renderRaw(item.table)
      } else if (item.table instanceof SelectBuilder) {
        tableSql = `(${context.toSQLCompiler(item.table.getOptions(), context.queryArgs)})`
      } else {
        // Subquery in JOIN. item.table is SelectAll in this case.
        // The toSQLCompiler (this._select) will handle any '?' or tokens within this subquery,
        // and push its arguments to context.queryArgs.
        tableSql = `(${context.toSQLCompiler(item.table, context.queryArgs)})`
      }
      const alias = item.alias ? ` AS ${renderIdentifier(item.alias, 'JOIN alias')}` : ''
      const joinSql = `${type}JOIN ${tableSql}${alias}${this._indexedBy(item.indexedBy)}`
      // NATURAL joins and joins with an empty ON clause don't include an ON clause
      if (item.type === JoinTypes.NATURAL || !item.on) {
        joinQuery.push(joinSql)
      } else {
        joinQuery.push(`${joinSql} ON ${renderJoinCondition(item.on)}`)
      }
    })

    return ' ' + joinQuery.join(' ')
  }

  protected _groupBy(value?: SqlExpression | Array<SqlExpression>): string {
    if (!value) return ''
    if (!Array.isArray(value)) return ` GROUP BY ${renderExpression(value, 'GROUP BY')}`

    return ` GROUP BY ${value.map((item) => renderExpression(item, 'GROUP BY')).join(', ')}`
  }

  protected _orderBy(
    value?: SqlExpression | Array<SqlExpression> | Record<string, OrderTypes | `${OrderTypes}`>
  ): string {
    if (!value) return ''
    if (typeof value === 'string' || value instanceof Raw) return ` ORDER BY ${renderOrderBy(value)}`

    const order: Array<Record<string, OrderTypes | `${OrderTypes}`> | SqlExpression> = []
    if (Array.isArray(value)) {
      for (const val of value) {
        order.push(val)
      }
    } else {
      order.push(value)
    }

    const result = order.map((obj) => {
      if (typeof obj === 'object' && !(obj instanceof Raw)) {
        const objs: Array<string> = []
        Object.entries(obj).forEach(([key, item]) => {
          objs.push(`${renderIdentifier(key, 'ORDER BY column')} ${renderOrderDirection(item)}`)
        })
        return objs.join(', ')
      }
      return renderOrderBy(obj)
    })

    return ` ORDER BY ${result.join(', ')}`
  }

  protected _limit(value?: number): string {
    if (value == null) return ''
    if (!Number.isSafeInteger(value) || value < 0) {
      throw new InvalidConfigurationError(`Invalid LIMIT value: ${value}`, 'Use a non-negative safe integer.')
    }

    return ` LIMIT ${value}`
  }

  protected _offset(value?: number): string {
    if (value == null) return ''
    if (!Number.isSafeInteger(value) || value < 0) {
      throw new InvalidConfigurationError(`Invalid OFFSET value: ${value}`, 'Use a non-negative safe integer.')
    }

    return ` OFFSET ${value}`
  }

  protected _returning(value?: SqlExpression | Array<SqlExpression>): string {
    if (!value) return ''
    if (!Array.isArray(value)) return ` RETURNING ${renderExpression(value, 'RETURNING')}`

    return ` RETURNING ${value.map((item) => renderExpression(item, 'RETURNING')).join(', ')}`
  }
}
