import { ConflictTypes, FetchTypes, JoinTypes, OrderTypes, SetOperationType } from './enums'
import { SelectBuilder } from './modularBuilder'
import { ColumnName, TableName, TableSchema } from './schema'
import { Raw, SqlDialect } from './tools'
import { Merge } from './typefest'

export type Primitive =
  null | string | number | boolean | bigint | ArrayBuffer | Raw | SelectAll | SelectBuilder<any, any, any>

export type QueryLoggerMeta = {
  duration?: number
}

/**
 * Hook called before a query is executed.
 * Can modify the query or cancel execution by throwing.
 */
export type BeforeQueryHook<IsAsync extends boolean = true> = (
  query: RawQuery,
  type: 'SELECT' | 'INSERT' | 'UPDATE' | 'DELETE' | 'RAW'
) => MaybeAsync<IsAsync, RawQuery | void>

/**
 * Hook called after a query is executed.
 * Can modify the result or perform side effects.
 */
export type AfterQueryHook<IsAsync extends boolean = true> = (
  result: any,
  query: RawQuery,
  duration: number
) => MaybeAsync<IsAsync, any>

export type QueryBuilderOptions<IsAsync extends boolean = true> = {
  logger?: (query: RawQuery, meta: QueryLoggerMeta) => MaybeAsync<IsAsync, void>
  /** Hook called before each query execution */
  beforeQuery?: BeforeQueryHook<IsAsync>
  /** Hook called after each query execution */
  afterQuery?: AfterQueryHook<IsAsync>
}

export type DefaultObject = Record<string, Primitive>
export type DefaultReturnObject = Record<string, null | string | number | boolean | bigint | ArrayBuffer>
export type SqlExpression = string | Raw

export type Where =
  | {
      conditions: string | Array<string>
      // TODO: enable named parameters with DefaultObject
      params?: Primitive | Primitive[]
    }
  | string
  | Array<string>

export type Join = {
  type?: JoinTypes | `${JoinTypes}`
  table: string | Raw | SelectAll | SelectBuilder<any, any, any>
  on: SqlExpression
  alias?: string
  indexedBy?: string | false
}

export type SelectOne = {
  tableName: string
  /** SQLite only. An index name renders INDEXED BY <name>; false renders NOT INDEXED */
  indexedBy?: string | false
  fields?: SqlExpression | Array<SqlExpression>
  where?: Where
  join?: Join | Array<Join>
  groupBy?: SqlExpression | Array<SqlExpression>
  having?: Where
  orderBy?: SqlExpression | Array<SqlExpression> | Record<string, OrderTypes | `${OrderTypes}`>
  offset?: number
  subQueryPlaceholders?: Record<string, SelectAll>
  subQueryTokenNextId?: number
  /** Set by the query builder that created the query */
  dialect?: SqlDialect
  /** Enable DISTINCT selection. Can be true for simple DISTINCT or an array of columns for DISTINCT ON */
  distinct?: boolean | Array<SqlExpression>
}

export type RawQuery = {
  query: string
  args?: Primitive[]
  fetchType?: FetchTypes
}

export type RawQueryFetchOne = Omit<RawQuery, 'fetchType'> & {
  fetchType: FetchTypes.ONE
}

export type RawQueryFetchAll = Omit<RawQuery, 'fetchType'> & {
  fetchType: FetchTypes.ALL
}

export type RawQueryWithoutFetching = Omit<RawQuery, 'fetchType'>

export type SetOperation = {
  type: SetOperationType | `${SetOperationType}`
  query: SelectAll
}

export type CTEDefinition = {
  name: string
  query: SelectAll
  columns?: string[]
}

export type SelectAll = SelectOne & {
  limit?: number
  lazy?: boolean
  /** Set operations (UNION, INTERSECT, EXCEPT) to combine with this query */
  setOperations?: SetOperation[]
  /** Common Table Expressions (CTEs) for WITH clause */
  cteDefinitions?: CTEDefinition[]
}

export type ConflictUpsert = {
  column: string | Array<string>
  data: DefaultObject
  where?: Where
}

export type Insert = {
  tableName: string
  data: DefaultObject | Array<DefaultObject>
  returning?: SqlExpression | Array<SqlExpression>
  onConflict?: ConflictTypes | `${ConflictTypes}` | ConflictUpsert
}

export type InsertOne = Omit<Insert, 'data' | 'returning'> & {
  data: DefaultObject
  returning: SqlExpression | Array<SqlExpression>
}

export type InsertMultiple = Omit<Insert, 'data' | 'returning'> & {
  data: Array<DefaultObject>
  returning: SqlExpression | Array<SqlExpression>
}

export type InsertWithoutReturning = Omit<Insert, 'returning'>

export type Update = {
  tableName: string
  indexedBy?: string | false
  data: DefaultObject
  where?: Where
  returning?: SqlExpression | Array<SqlExpression>
  onConflict?: ConflictTypes | `${ConflictTypes}`
}

export type UpdateReturning = Omit<Update, 'returning'> & {
  returning: SqlExpression | Array<SqlExpression>
}
export type UpdateWithoutReturning = Omit<Update, 'returning'>

export type Delete = {
  tableName: string
  indexedBy?: string | false
  where: Where // This field is optional, but is kept required in type to warn users of delete without where
  returning?: SqlExpression | Array<SqlExpression>
  orderBy?: SqlExpression | Array<SqlExpression> | Record<string, OrderTypes | `${OrderTypes}`>
  limit?: number
  offset?: number
}

export type DeleteReturning = Omit<Delete, 'returning'> & {
  returning: SqlExpression | Array<SqlExpression>
}
export type DeleteWithoutReturning = Omit<Delete, 'returning'>

export type D1Meta = {
  changed_db: boolean
  changes: number
  duration: number
  last_row_id: string | number
  rows_read: number
  rows_written: number
  served_by: string
  size_after: number
}

export type D1Result = {
  // These 4 fields are deprecated, and only kept here for retro compatibility, users should use the meta field bellow
  changes?: number
  duration: number
  last_row_id?: string | number
  served_by: string
  rowsRead?: number
  rowsWritten?: number

  meta?: D1Meta
  success: boolean
}

export type DOResult = {
  rowsRead: number
  rowsWritten: number
}

export type PGResult = {
  command: string
  lastRowId?: string | number
  rowCount: number
}

export type IterableResult<ResultWrapper, Result, IsAsync extends boolean> = IsAsync extends true
  ? Promise<Merge<ResultWrapper, { results?: AsyncIterable<Result> }>>
  : Merge<ResultWrapper, { results?: Iterable<Result> }>

export type FullArrayResult<ResultWrapper, Result, IsAsync extends boolean> = IsAsync extends true
  ? Promise<Merge<ResultWrapper, { results?: Array<Result> }>>
  : Merge<ResultWrapper, { results?: Array<Result> }>

export type ArrayResult<
  ResultWrapper,
  Result,
  IsAsync extends boolean,
  IsLazy extends boolean = false,
> = IsLazy extends true
  ? IterableResult<ResultWrapper, Result, IsAsync>
  : FullArrayResult<ResultWrapper, Result, IsAsync>

export type OneResult<ResultWrapper, Result> = Merge<ResultWrapper, { results?: Result }>

export type CountResult<GenericResultWrapper> = OneResult<GenericResultWrapper, { total: number }>

export type PaginationMeta = {
  page: number
  perPage: number
  total: number
  totalPages: number
  hasNext: boolean
  hasPrev: boolean
}

export type PaginatedResult<ResultWrapper, Result> = Merge<
  ResultWrapper,
  {
    results?: Array<Result>
    pagination: PaginationMeta
  }
>

export type AsyncType<T> = Promise<T>
export type SyncType<T> = T
export type MaybeAsync<IsAsync extends boolean, T> = IsAsync extends true ? AsyncType<T> : SyncType<T>

// ============================================================================
// Schema-Aware Types
// ============================================================================

/**
 * Schema-aware SELECT parameters.
 * When a schema is provided, tableName and fields get autocomplete.
 */
export type TypedSelectOne<
  S extends TableSchema,
  T extends TableName<S>,
  F extends ColumnName<S, T> = ColumnName<S, T>,
> = {
  tableName: T
  indexedBy?: string | false
  fields?: F[] | F | '*'
  where?: Where
  join?: Join | Array<Join>
  groupBy?: ColumnName<S, T> | ColumnName<S, T>[] | Raw | Array<ColumnName<S, T> | Raw>
  having?: Where
  orderBy?:
    | Partial<Record<ColumnName<S, T>, OrderTypes | `${OrderTypes}`>>
    | ColumnName<S, T>
    | Array<ColumnName<S, T>>
    | Raw
    | Array<ColumnName<S, T> | Raw>
  offset?: number
}

/**
 * Schema-aware SELECT ALL parameters (includes limit and lazy).
 */
export type TypedSelectAll<
  S extends TableSchema,
  T extends TableName<S>,
  F extends ColumnName<S, T> = ColumnName<S, T>,
> = TypedSelectOne<S, T, F> & {
  limit?: number
  lazy?: boolean
}

/**
 * Schema-aware INSERT parameters.
 */
export type TypedInsert<S extends TableSchema, T extends TableName<S>> = {
  tableName: T
  data: Partial<S[T]> | Array<Partial<S[T]>>
  returning?: Array<ColumnName<S, T> | Raw> | ColumnName<S, T> | Raw | '*'
  onConflict?: ConflictTypes | `${ConflictTypes}` | ConflictUpsert
}

/**
 * Schema-aware UPDATE parameters.
 */
export type TypedUpdate<S extends TableSchema, T extends TableName<S>> = {
  tableName: T
  indexedBy?: string | false
  data: Partial<S[T]>
  where?: Where
  returning?: Array<ColumnName<S, T> | Raw> | ColumnName<S, T> | Raw | '*'
  onConflict?: ConflictTypes | `${ConflictTypes}`
}

/**
 * Schema-aware DELETE parameters.
 */
export type TypedDelete<S extends TableSchema, T extends TableName<S>> = {
  tableName: T
  indexedBy?: string | false
  where: Where
  returning?: Array<ColumnName<S, T> | Raw> | ColumnName<S, T> | Raw | '*'
  orderBy?:
    | Partial<Record<ColumnName<S, T>, OrderTypes | `${OrderTypes}`>>
    | ColumnName<S, T>
    | Array<ColumnName<S, T>>
    | Raw
    | Array<ColumnName<S, T> | Raw>
  limit?: number
  offset?: number
}

/**
 * Infer the result type based on selected fields.
 * If fields is '*' or undefined, returns full table type.
 * If fields is an array, returns Pick of those fields.
 */
export type InferResult<S extends TableSchema, T extends TableName<S>, F> = F extends '*'
  ? S[T]
  : F extends ColumnName<S, T>[]
    ? Pick<S[T], F[number]>
    : F extends ColumnName<S, T>
      ? Pick<S[T], F>
      : S[T]
