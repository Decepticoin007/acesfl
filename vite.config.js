import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import intelHandler from './api/intel-feed.js'
import lineupsHandler from './api/predicted-lineups.js'
import fplBatchHandler from './api/fpl-batch.js'
import fplBatchHistoryHandler from './api/fpl-batch-history.js'
import fplHandler from './api/fpl.js'

// F-DEV-01: the dev proxy calls the same production handlers, so dev and
// production cannot diverge.

function adaptNodeRes(res) {
  return {
    setHeader: (k, v) => res.setHeader(k, v),
    status: (code) => {
      res.statusCode = code
      return {
        json: (obj) => {
          res.setHeader('Content-Type', 'application/json')
          res.end(JSON.stringify(obj))
        },
        send: (body) => res.end(body),
      }
    },
  }
}

// Dev-only CORS headers for proxied /api routes (same-origin fetches do not
// need them, but the dev proxy must not break cross-origin API checks).
const DEV_CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS, POST, PUT, DELETE, PATCH',
  'Access-Control-Allow-Headers': 'Content-Type, Accept, Authorization',
}

function fplProxyPlugin() {
  const handle = (req, res, next) => {
    const rawUrl = req.url || ''
    if (rawUrl.startsWith('/api/')) {
      for (const [key, value] of Object.entries(DEV_CORS_HEADERS)) {
        res.setHeader(key, value)
      }
    }

    if (rawUrl.startsWith('/api/intel-feed')) {
      return intelHandler(req, adaptNodeRes(res))
    }
    if (rawUrl.startsWith('/api/predicted-lineups')) {
      return lineupsHandler(req, adaptNodeRes(res))
    }
    if (rawUrl.startsWith('/api/fpl-batch/picks')) {
      const url = new URL(rawUrl, 'http://localhost')
      const query = Object.fromEntries(url.searchParams.entries())
      return fplBatchHandler({ method: req.method, query, headers: req.headers }, adaptNodeRes(res))
    }
    if (rawUrl.startsWith('/api/fpl-batch/history')) {
      const url = new URL(rawUrl, 'http://localhost')
      const query = Object.fromEntries(url.searchParams.entries())
      return fplBatchHistoryHandler({ method: req.method, query, headers: req.headers }, adaptNodeRes(res))
    }
    if (!rawUrl.startsWith('/api/fpl')) return next()

    const url = new URL(rawUrl, 'http://localhost')
    const path = url.pathname.replace(/^\/api\/fpl\/?/, '')
    const query = Object.fromEntries(url.searchParams.entries())
    query.path = path
    return fplHandler({ method: req.method, query, headers: req.headers }, adaptNodeRes(res))
  }

  return {
    name: 'fpl-api-proxy',
    configureServer(server) {
      server.middlewares.use(handle)
    },
    configurePreviewServer(server) {
      server.middlewares.use(handle)
    },
  }
}

export default defineConfig({
  plugins: [react(), tailwindcss(), fplProxyPlugin()],
  server: {
    port: 5173,
    host: true,
  },
})
