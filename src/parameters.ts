import { Primitive } from './interfaces'
import { mapSql, SqlDialect } from './tools'

/** Placeholders that take a parameter, in order of appearance: the number of a new `?N`, or undefined for each `?` */
export type Placeholders = Array<number | undefined>

export type BoundParameters = { bare: Primitive[]; numbered: Map<number, Primitive> }

export function readPlaceholders(conditions: string[], dialect?: SqlDialect): Placeholders {
  const placeholders: Placeholders = []
  const seen = new Set<number>()
  for (const condition of conditions) {
    mapSql(condition, dialect, (code) => {
      for (const match of code.matchAll(/\?(\d+)?/g)) {
        const number = match[1] === undefined ? undefined : Number(match[1])
        if (number !== undefined) {
          if (seen.has(number)) continue
          seen.add(number)
        }
        placeholders.push(number)
      }
      return code
    })
  }
  return placeholders
}

function sortNumbers(placeholders: Placeholders): number[] {
  return placeholders.filter((number) => number !== undefined).sort((a, b) => a - b)
}

/**
 * Assigns each parameter to its placeholder. The parameters of numbered placeholders are in numeric order, regardless
 * of where each number appears.
 */
export function bindParameters(placeholders: Placeholders, params: Primitive[]): BoundParameters {
  const bound: BoundParameters = { bare: [], numbered: new Map() }
  const numbers = sortNumbers(placeholders)
  placeholders.forEach((number, index) => {
    if (number === undefined) bound.bare.push(params[index]!)
    else bound.numbered.set(numbers[bound.numbered.size]!, params[index]!)
  })
  return bound
}

/** The inverse of `bindParameters` */
export function listParameters(placeholders: Placeholders, { bare, numbered }: BoundParameters): Primitive[] {
  const numbers = sortNumbers(placeholders)
  let bareIndex = 0
  let numberIndex = 0
  return placeholders.map((number) =>
    number === undefined ? bare[bareIndex++]! : numbered.get(numbers[numberIndex++]!)!
  )
}
