import { settle } from './settle'

export function retry(units: number, attempts: number): number {
  return settle(units, attempts)
}
