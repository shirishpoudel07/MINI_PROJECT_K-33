import http from 'node:http'
import react from '@vitejs/plugin-react'
import { createLogger, defineConfig } from 'vite'

const baseLogger = createLogger()
const customLogger = {
  ...baseLogger,
  error(msg, options) {
    const text = String(msg || '')
    if (
      (text.includes('http proxy error:') ||
        text.includes('ws proxy error:') ||
        text.includes('ws proxy socket error:')) &&
      (text.includes('ECONNRESET') || text.includes('ECONNREFUSED') || text.includes('EPIPE'))
    ) {
      return
    }
    baseLogger.error(msg, options)
  },
}

// Prevent Node 20/22 globalAgent keepAlive socket reuse across backend restarts (causes read ECONNRESET on Windows)
const noKeepAliveAgent = new http.Agent({ keepAlive: false })

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  customLogger,
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:5000',
        changeOrigin: true,
        agent: noKeepAliveAgent,
        configure: (proxy) => {
          proxy.on('error', (_err, _req, res) => {
            if (res && !res.headersSent && typeof res.writeHead === 'function') {
              res.writeHead(502, { 'Content-Type': 'application/json' }).end(
                JSON.stringify({ error: 'Backend API temporarily unavailable' })
              )
            }
          })
        },
      },
      '/uploads': {
        target: 'http://127.0.0.1:5000',
        changeOrigin: true,
        agent: noKeepAliveAgent,
        configure: (proxy) => {
          proxy.on('error', () => {
            // Suppress proxy errors when backend is restarting
          })
        },
      },
      '/socket.io': {
        target: 'http://127.0.0.1:5000',
        ws: true,
        agent: noKeepAliveAgent,
        configure: (proxy) => {
          proxy.on('error', () => {
            // Suppress ws proxy errors during backend watch restarts
          })
          proxy.on('proxyReqWs', (_proxyReq, _req, socket) => {
            socket.on('error', () => {
              // Suppress socket errors during backend watch restarts
            })
          })
        },
      },
    },
  },
})
