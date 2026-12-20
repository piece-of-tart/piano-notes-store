import { copyFileSync, mkdirSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { defineConfig, type Plugin } from 'vite'
import { layers, samplePath } from './src/player/keys'

// Serve the same versioned, same-origin files in development and production.
// Numeric URLs avoid sharps in filenames being interpreted as URL fragments.
function piano(): Plugin {
  const files = new Map<string, string>()
  for (const layer of layers) {
    for (let root = 21; root <= 108; root += 3) {
      const pitch = ['C', 'D#', 'F#', 'A'][(root % 12) / 3]
      const octave = Math.floor(root / 12) - 1
      const dir = `node_modules/@audio-samples/piano-mp3-velocity${layer}/audio`
      files.set(samplePath(root, layer), `${dir}/${pitch}${octave}v${layer}.mp3`)
    }
  }
  return localFiles('local-grand-piano', files)
}

// PDF.js requests these by name for missing fonts, CMaps and scanned scores.
// Only serve the JS image decoders, so the existing CSP needs no wasm/eval.
function readerAssets(): Plugin {
  const root = 'node_modules/pdfjs-dist'
  const files = new Map([['/pdfjs/LICENSE', root + '/LICENSE']])
  for (const dir of ['cmaps', 'standard_fonts', 'wasm']) {
    for (const file of readdirSync(join(root, dir))) {
      if (
        dir === 'wasm' &&
        !file.endsWith('_nowasm_fallback.js') &&
        !/^LICENSE_(PDFJS_)?(OPENJPEG|JBIG2)$/.test(file)
      )
        continue
      files.set('/pdfjs/' + dir + '/' + file, join(root, dir, file))
    }
  }
  return localFiles('local-pdf-assets', files)
}

function localFiles(name: string, files: Map<string, string>): Plugin {
  return {
    name,
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const file = files.get(req.url ?? '')
        if (!file) return next()
        const type = file.endsWith('.mp3')
          ? 'audio/mpeg'
          : file.endsWith('.js')
            ? 'text/javascript'
            : 'application/octet-stream'
        res.setHeader('Content-Type', type)
        res.end(readFileSync(file))
      })
    },
    writeBundle({ dir }) {
      for (const [url, file] of files) {
        const dest = join(dir!, url)
        mkdirSync(dirname(dest), { recursive: true })
        copyFileSync(file, dest)
      }
    },
  }
}

const api = { target: process.env.PIANO_API_URL || 'http://127.0.0.1:8080', changeOrigin: false }
export default defineConfig({
  // All fonts must be served from this origin, including small subsets.
  build: {
    assetsInlineLimit: 0,
    rollupOptions: {
      onwarn(warning, warn) {
        if (warning.code === 'CIRCULAR_DEPENDENCY') throw new Error(warning.message)
        warn(warning)
      },
    },
  },
  plugins: [piano(), readerAssets()],
  server: { proxy: { '/api': api, '/media/images': api } },
})
