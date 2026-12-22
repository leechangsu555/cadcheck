import { resolve } from 'node:path'
import { defineConfig } from 'electron-vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

const sharedAlias = {
  '@shared': resolve('src/shared'),
  '@core': resolve('src/core')
}

export default defineConfig({
  main: {
    resolve: { alias: sharedAlias }
  },
  preload: {
    resolve: { alias: sharedAlias }
  },
  renderer: {
    resolve: {
      alias: [
        { find: '@shared', replacement: sharedAlias['@shared'] },
        { find: '@core', replacement: sharedAlias['@core'] },
        { find: '@renderer', replacement: resolve('src/renderer/src') },
        // 패키지 exports 에 없는 .wasm 파일을 직접 가리킨다 (import wasmUrl from '@libredwg-wasm?url')
        // ?url 쿼리가 붙어도 매칭되도록 정규식 사용
        {
          find: /^@libredwg-wasm(?=\?|$)/,
          replacement: resolve('node_modules/@mlightcad/libredwg-web/wasm/libredwg-web.wasm')
        }
      ]
    },
    plugins: [react(), tailwindcss()],
    // DWG 파싱(WASM)은 Web Worker 에서 실행 → ES 모듈 워커
    worker: { format: 'es' },
    // libredwg-web 은 .wasm 을 런타임에 로드하므로 사전 번들링 제외
    optimizeDeps: { exclude: ['@mlightcad/libredwg-web'] },
    assetsInclude: ['**/*.wasm']
  }
})
