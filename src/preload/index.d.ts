import type { PoeasyApi } from '../shared/types'

declare global {
  interface Window {
    poeasy: PoeasyApi
  }
}

export {}
