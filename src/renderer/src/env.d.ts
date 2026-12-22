/// <reference types="vite/client" />
import type { CadCheckApi } from '@shared/ipc'

declare global {
  interface Window {
    cadcheck: CadCheckApi
  }
}
