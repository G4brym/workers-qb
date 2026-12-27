import { FetchTypes } from './enums'
import { CountResult, MaybeAsync, Primitive, QueryLoggerMeta, RawQuery } from './interfaces'

const RAW_QUESTION_MARK = '\u001fworkers_qb_raw_question_mark\u001f'
const PARAMETER_PATTERN = /\u001eworkers_qb_parameter:(\d+):(\d+)\u001e/g
const INTERNAL_TOKEN_PATTERN = /\u001fworkers_qb_raw_question_mark\u001f|\u001eworkers_qb_parameter:(\d+):(\d+)\u001e/g

export type SqlDialect = 'postgres' | 'sqlite'

const OPAQUE_SQL = {
  escapeString: String.raw`\b[eE]'[^'\\]*(?:(?:\\[\s\S]|'')[^'\\]*)*'`,
  string: String.raw`'[^']*(?:''[^']*)*'`,
  identifier: String.raw`"[^"]*(?:""[^"]*)*"`,
  backtickIdentifier: '`[^`]*(?:``[^`]*)*`',
  bracketIdentifier: String.raw`\[[^\]]*\]`,
  dollarString: String.raw`(?<![\w$])(\$(?:[A-Za-z_]\w*)?\$)[\s\S]*?\1`,
  lineComment: String.raw`--[^\n]*(?:\n|$)`,
  blockComment: String.raw`/\*[\s\S]*?\*/`,
}

function opaquePattern(...names: Array<keyof typeof OPAQUE_SQL>): RegExp {
  return new RegExp(names.map((name) => OPAQUE_SQL[name]).join('|'), 'g')
}

const OPAQUE_PATTERNS = {
  sqlite: opaquePattern(
    'string',
    'identifier',
    'backtickIdentifier',
    'bracketIdentifier',
    'lineComment',
    'blockComment'
  ),
  postgres: opaquePattern('escapeString', 'string', 'identifier', 'dollarString', 'lineComment', 'blockComment'),
}

/** PostgreSQL block comments can be nested. Returns the end of the one that starts at `start`, or -1. */
function findNestedCommentEnd(sql: string, start: number): number {
  let depth = 0
  const pattern = /\/\*|\*\//g
  pattern.lastIndex = start
  for (let match = pattern.exec(sql); match; match = pattern.exec(sql)) {
    depth += match[0] === '/*' ? 1 : -1
    if (depth === 0) return pattern.lastIndex
  }
  return -1
}

/**
 * Rewrites the executable parts of a SQL string. Literals, quoted identifiers and comments go through `mapOpaque`,
 * which leaves them untouched by default. Without a dialect, the whole string is considered executable.
 */
export function mapSql(
  sql: string,
  dialect: SqlDialect | undefined,
  mapCode: (code: string) => string,
  mapOpaque: (opaque: string) => string = (opaque) => opaque
): string {
  // The syntax of literals depends on the database, so nothing is skipped when it's unknown. Adapters written in
  // JavaScript can have any value here.
  const dialectPattern = dialect && Object.hasOwn(OPAQUE_PATTERNS, dialect) ? OPAQUE_PATTERNS[dialect] : undefined
  if (!dialectPattern) return mapCode(sql)

  // Copied, as the callbacks can also call this function
  const pattern = new RegExp(dialectPattern)
  let result = ''
  let offset = 0
  for (let match = pattern.exec(sql); match; match = pattern.exec(sql)) {
    let end = pattern.lastIndex
    if (dialect === 'postgres' && match[0].startsWith('/*')) {
      end = findNestedCommentEnd(sql, match.index)
      if (end === -1) {
        pattern.lastIndex = match.index + 2
        continue
      }
      pattern.lastIndex = end
    }
    result += mapCode(sql.slice(offset, match.index)) + mapOpaque(sql.slice(match.index, end))
    offset = end
  }
  return result + mapCode(sql.slice(offset))
}

/** Replaced in conditions by the FROM clause of their query, including its joins */
export const QUERY_SOURCE_TOKEN = '__QUERY_SOURCE_TOKEN__'

export function renderRawSql(value: string): string {
  return value.replaceAll('?', RAW_QUESTION_MARK)
}

export function renderRaw(value: Raw): string {
  return renderRawSql(value.content)
}

export function renderParameter(index: number, displayIndex?: number): string {
  return `\u001eworkers_qb_parameter:${index}:${displayIndex ?? 0}\u001e`
}

function restoreRawQuestionMarks(query: string): string {
  return query.replaceAll(RAW_QUESTION_MARK, '?')
}

function renderPublicQuery(query: string): string {
  return restoreRawQuestionMarks(
    query.replace(PARAMETER_PATTERN, (_, _index, displayIndex) => (displayIndex === '0' ? '?' : `?${displayIndex}`))
  )
}

function preserveInternalTokens(statement: string, publicQuery: string, replacement: string): string {
  let prefixLength = 0
  while (
    prefixLength < publicQuery.length &&
    prefixLength < replacement.length &&
    publicQuery[prefixLength] === replacement[prefixLength]
  ) {
    prefixLength += 1
  }

  let suffixLength = 0
  while (
    suffixLength < publicQuery.length - prefixLength &&
    suffixLength < replacement.length - prefixLength &&
    publicQuery[publicQuery.length - suffixLength - 1] === replacement[replacement.length - suffixLength - 1]
  ) {
    suffixLength += 1
  }

  const replacements: Array<{ start: number; end: number; token: string }> = []
  let statementOffset = 0
  let publicOffset = 0

  for (const match of statement.matchAll(INTERNAL_TOKEN_PATTERN)) {
    const tokenStart = match.index
    publicOffset += tokenStart - statementOffset

    const token = match[0]
    const publicToken = token === RAW_QUESTION_MARK ? '?' : match[2] === '0' ? '?' : `?${match[2]}`
    const publicEnd = publicOffset + publicToken.length

    if (publicEnd <= prefixLength) {
      replacements.push({ start: publicOffset, end: publicEnd, token })
    } else if (publicOffset >= publicQuery.length - suffixLength) {
      const replacementStart = replacement.length - (publicQuery.length - publicOffset)
      replacements.push({ start: replacementStart, end: replacementStart + publicToken.length, token })
    }

    statementOffset = tokenStart + token.length
    publicOffset = publicEnd
  }

  let result = replacement
  for (const item of replacements.sort((a, b) => b.start - a.start)) {
    result = result.slice(0, item.start) + item.token + result.slice(item.end)
  }
  return result
}

export class Raw {
  public isRaw = true
  public content: string
  constructor(content: string) {
    this.content = content
  }
}

export class Query<Result = any, IsAsync extends boolean = true> {
  public executeMethod: (query: Query<Result, IsAsync>) => MaybeAsync<IsAsync, Result>
  private _query: string
  private statement: string
  public arguments?: Primitive[]
  public fetchType?: FetchTypes

  constructor(
    executeMethod: (query: Query<Result, IsAsync>) => MaybeAsync<IsAsync, Result>,
    query: string,
    args?: Primitive[],
    fetchType?: FetchTypes,
    public readonly dialect?: SqlDialect
  ) {
    this.executeMethod = executeMethod
    this.statement = trimQuery(query, dialect)
    this._query = renderPublicQuery(this.statement)
    this.arguments = args
    this.fetchType = fetchType
  }

  execute(): MaybeAsync<IsAsync, Result> {
    return this.executeMethod(this)
  }

  get query(): string {
    return this._query
  }

  set query(query: string) {
    const replacement = trimQuery(query, this.dialect)
    this.statement = preserveInternalTokens(this.statement, this._query, replacement)
    this._query = replacement
  }

  getStatement(): string {
    return this.statement
  }

  toStatement(dialect: SqlDialect): string {
    let statement = this.statement.replace(PARAMETER_PATTERN, (_, index) =>
      dialect === 'postgres' ? `$${index}` : `?${index}`
    )

    if (dialect === 'postgres') {
      let paramIndex = 0
      mapSql(statement, dialect, (code) => {
        for (const match of code.matchAll(/[?$](\d+)/g)) {
          paramIndex = Math.max(paramIndex, Number.parseInt(match[1]!, 10))
        }
        return code
      })
      statement = mapSql(statement, dialect, (code) =>
        code.replace(/\?(\d+)?/g, (_, index) => (index !== undefined ? `$${index}` : `$${++paramIndex}`))
      )
    }

    return restoreRawQuestionMarks(statement)
  }

  toObject(): RawQuery {
    return {
      query: this.query,
      args: this.arguments,
      fetchType: this.fetchType,
    }
  }

  /**
   * Returns the SQL query string and parameters without executing.
   * Useful for debugging and logging.
   *
   * @example
   * const { sql, params } = qb.select('users').where('id = ?', 1).getQueryAll().toSQL()
   * // sql: "SELECT * FROM users WHERE id = ?"
   * // params: [1]
   */
  toSQL(): { sql: string; params: Primitive[] } {
    return {
      sql: this.query,
      params: this.arguments ?? [],
    }
  }

  /**
   * Returns the SQL query with parameters interpolated for debugging purposes.
   * WARNING: This should NEVER be used to execute queries as it bypasses parameterization.
   *
   * @example
   * const debugSql = qb.select('users').where('id = ?', 1).getQueryAll().toDebugSQL()
   * // "SELECT * FROM users WHERE id = 1"
   */
  toDebugSQL(): string {
    if (!this.arguments || this.arguments.length === 0) {
      return this.query
    }

    let paramIndex = 0
    const debugSql = mapSql(this.statement, this.dialect, (code) =>
      code.replace(/\u001eworkers_qb_parameter:(\d+):\d+\u001e|\?(\d+)?/g, (_, tokenIndex, numberedIndex) => {
        const index = tokenIndex ?? numberedIndex
        return formatDebugParam(this.arguments?.[index !== undefined ? Number.parseInt(index, 10) - 1 : paramIndex++])
      })
    )

    return restoreRawQuestionMarks(debugSql)
  }
}

/**
 * Format a parameter value for debug SQL output.
 */
function formatDebugParam(value: Primitive | undefined): string {
  if (value === undefined) return '?'
  if (value === null) return 'NULL'
  if (typeof value === 'string') return `'${value.replace(/'/g, "''")}'`
  if (typeof value === 'number' || typeof value === 'bigint') return String(value)
  if (typeof value === 'boolean') return value ? '1' : '0'
  if (value instanceof ArrayBuffer) return "'[ArrayBuffer]'"
  return String(value)
}

export class QueryWithExtra<GenericResultWrapper, Result = any, IsAsync extends boolean = true> extends Query<
  Result,
  IsAsync
> {
  private countQuery: string

  constructor(
    executeMethod: (query: Query<Result, IsAsync>) => MaybeAsync<IsAsync, Result>,
    query: string,
    countQuery: string,
    args?: Primitive[],
    fetchType?: FetchTypes,
    dialect?: SqlDialect
  ) {
    super(executeMethod, query, args, fetchType, dialect)
    this.countQuery = countQuery
  }

  count(): MaybeAsync<IsAsync, CountResult<GenericResultWrapper>> {
    const result: any = this.executeMethod(
      new Query(this.executeMethod, this.countQuery, this.arguments, FetchTypes.ONE, this.dialect)
    )
    return (result instanceof Promise ? result.then(normalizeCount) : normalizeCount(result)) as MaybeAsync<
      IsAsync,
      CountResult<GenericResultWrapper>
    >
  }
}

// node-postgres returns count(*) as a string, because it is a 64-bit integer
function normalizeCount(result: any): any {
  if (typeof result?.results?.total !== 'string') return result
  return { ...result, results: { ...result.results, total: Number(result.results.total) } }
}

export function trimQuery(query: string, dialect?: SqlDialect): string {
  return mapSql(query, dialect, (code) => code.replace(/\s\s+/g, ' '))
}
