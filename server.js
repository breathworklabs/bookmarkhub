import { diagnostics } from './diagnostics-server.js'
import express from 'express'
import path from 'path'
import { fileURLToPath } from 'url'
import compression from 'compression'
import helmet from 'helmet'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)

export const app = express()
const PORT = process.env.PORT || 3000

// Security middleware
app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: [
          "'self'",
          "'unsafe-inline'",
          'https://platform.twitter.com',
          'https://cdn.jsdelivr.net',
          'https://static.cloudflareinsights.com',
        ],
        styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
        fontSrc: ["'self'", 'https://fonts.gstatic.com'],
        imgSrc: ["'self'", 'data:', 'https:', 'blob:'],
        connectSrc: [
          "'self'",
          'https://api.twitter.com',
          'https://x.com',
          'https://cloudflareinsights.com',
          'https://bookmarkhub-share-api.bartlomiej-sobera.workers.dev',
        ],
        frameSrc: ["'self'", 'https://platform.twitter.com'],
        mediaSrc: ["'self'", 'https:', 'blob:'],
      },
    },
    crossOriginEmbedderPolicy: false,
  })
)

// Compression middleware
app.use(compression())
app.use('/api/diagnostics', diagnostics(process.env.SENTRY_DSN))

// Health check endpoint
app.get('/health', (req, res) => {
  res.status(200).json({
    status: 'healthy',
    timestamp: new Date().toISOString(),
    uptime: process.uptime(),
    environment: process.env.NODE_ENV || 'production',
  })
})

// Serve only known routes. The private shell contains no public landing page.
const dist = path.join(__dirname, 'dist')
function sendPage(res, file) {
  res.set('Cache-Control', 'no-cache, no-store, must-revalidate')
  res.sendFile(path.join(dist, file))
}

function sendApp(req, res) {
  res.set('X-Robots-Tag', 'noindex')
  sendPage(res, 'app.html')
}

app.get(['/welcome', '/index.html'], (req, res) => {
  const query = req.originalUrl.slice(req.path.length)
  res.redirect(301, '/' + query)
})
app.get('/', (req, res) => {
  if (req.query.import === 'twitter') return sendApp(req, res)
  sendPage(res, 'index.html')
})
app.get(['/settings', '/shared', '/trash', '/s/:shareId'], sendApp)
app.get(['/app', '/app.html'], (req, res) => res.sendStatus(404))
app.get(
  /^\/(help|privacy|cookies|changelog|terms|upcoming-features)(?:\.html|\/)$/,
  (req, res) => {
    res.redirect(
      301,
      '/' + req.params[0] + req.originalUrl.slice(req.path.length)
    )
  }
)

// Serve static files from the dist directory
app.use(
  express.static(dist, {
    extensions: ['html'],
    redirect: false,
    etag: true,
    lastModified: true,
    setHeaders: (res, filepath) => {
      // Cache static assets for 1 year
      if (
        filepath.match(/\.(js|css|png|jpg|jpeg|gif|svg|woff|woff2|ttf|eot)$/)
      ) {
        res.setHeader('Cache-Control', 'public, max-age=31536000, immutable')
      }
      // Don't cache HTML files
      if (filepath.match(/\.html$/)) {
        res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate')
      }
    },
  })
)

// API proxy for Twitter/X API (if needed in production)
if (process.env.ENABLE_API_PROXY === 'true') {
  const { createProxyMiddleware } = await import('http-proxy-middleware')

  app.use(
    '/api/twitter',
    createProxyMiddleware({
      target: 'https://api.twitter.com',
      changeOrigin: true,
      pathRewrite: { '^/api/twitter': '' },
      headers: {
        Authorization: `Bearer ${process.env.TWITTER_BEARER_TOKEN}`,
      },
    })
  )

  app.use(
    '/api/x',
    createProxyMiddleware({
      target: 'https://x.com',
      changeOrigin: true,
      pathRewrite: { '^/api/x': '' },
    })
  )
}

app.use((req, res) => {
  res
    .status(404)
    .send('<h1>Page not found</h1><a href="/">Back to BookmarkHub</a>')
})

// Error handling middleware
app.use((err, req, res, next) => {
  if (err.status >= 400 && err.status < 500) return res.sendStatus(err.status)
  console.error('Server error:', err)
  res.status(500).json({
    error: 'Internal Server Error',
    message:
      process.env.NODE_ENV === 'development'
        ? err.message
        : 'Something went wrong',
  })
})

if (process.argv[1] === __filename) {
  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(`BookmarkHub listening on port ${PORT}`)
  })
  process.on('SIGTERM', () => {
    server.close(() => process.exit(0))
  })
}
