import { defineConfig, externalizeDepsPlugin } from 'electron-vite'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = dirname(fileURLToPath(import.meta.url))

export default defineConfig({
  main: {
    // 主进程产物为 ESM（package.json type=module），依赖保持外置
    plugins: [externalizeDepsPlugin()]
  },
  preload: {
    plugins: [externalizeDepsPlugin()],
    build: {
      rollupOptions: {
        input: {
          capture: resolve(root, 'src/preload/capture.ts'),
          overlay: resolve(root, 'src/preload/overlay.ts'),
          control: resolve(root, 'src/preload/control.ts')
        },
        output: {
          // 沙箱渲染进程的 preload 必须是 CJS，强制输出 .cjs
          format: 'cjs',
          entryFileNames: '[name].cjs'
        }
      }
    }
  },
  renderer: {
    build: {
      rollupOptions: {
        // 三个渲染页面入口（renderer 根目录默认为 src/renderer）
        input: {
          capture: resolve(root, 'src/renderer/capture/index.html'),
          overlay: resolve(root, 'src/renderer/overlay/index.html'),
          control: resolve(root, 'src/renderer/control/index.html')
        }
      }
    }
  }
})
