import type { Fixing } from './lookup.ts'
import { integer } from './project.ts'

export const memberStates =
  'AT BE BG HR CY CZ DK EE FI FR DE GR HU IE IT LV LT LU MT NL PL PT RO SK SI ES SE'.split(' ')
export const euCurrencies = ['CZK', 'EUR', 'PLN', 'DKK', 'HUF', 'RON', 'SEK'] as const
export function toCZK(cents: number, currency: string, fixing?: Fixing) {
  integer(cents, 'Amount')
  if (currency === 'CZK') return cents
  const factor = fixing?.rates[currency]
  if (!factor || !euCurrencies.some((c) => c === currency))
    throw new Error('No supported CZK rate for ' + currency + '.')
  const [a, b] = factor.map((x) => BigInt(integer(x, 'exchange rate', 1)))
  const result = integer(Number((BigInt(cents) * a * 2n + b) / (b * 2n)), 'Converted amount')
  if (cents && !result) throw new Error('Amount is below the CZK precision of this project.')
  return result
}
