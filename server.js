/**
 * Custom Next.js Server with Socket.IO Integration
 * 
 * This server enables real-time WebSocket connections alongside Next.js
 * for the Informejo ticketing system.
 */

const { createServer } = require('http')
const { parse } = require('url')
const { resolve } = require('path')
const crypto = require('crypto')
const next = require('next')
const { Server } = require('socket.io')
const { Pool } = require('pg')
const { getToken } = require('next-auth/jwt')

let socketPool = null
function getSocketPool() {
  if (!process.env.DATABASE_URL) return null
  if (!socketPool) socketPool = new Pool({ connectionString: process.env.DATABASE_URL })
  return socketPool
}

async function socketUserFromHandshake(socket) {
  if (!process.env.NEXTAUTH_SECRET) return null
  const token = await getToken({
    req: socket.request,
    secret: process.env.NEXTAUTH_SECRET,
  })
  if (!token?.id || token.isApiOnly) return null
  const pool = getSocketPool()
  if (!pool) return null
  const result = await pool.query(
    'SELECT id, role, "isActive", "isApiOnly" FROM "User" WHERE id = $1',
    [token.id]
  )
  const user = result.rows[0]
  if (!user || !user.isActive || user.isApiOnly) return null
  return user
}

async function userCanJoinTicket(user, ticketId) {
  if (!user || typeof ticketId !== 'string' || ticketId.length === 0) return false
  if (user.role === 'ADMIN') {
    const pool = getSocketPool()
    if (!pool) return false
    const exists = await pool.query('SELECT 1 FROM "Ticket" WHERE id = $1', [ticketId])
    return exists.rowCount > 0
  }
  const pool = getSocketPool()
  if (!pool) return false
  const result = await pool.query(
    `SELECT 1
     FROM "Ticket" t
     WHERE t.id = $1
       AND (
         t."createdById" = $2
         OR t."assignedToId" = $2
         OR EXISTS (
           SELECT 1 FROM "TicketWatcher" w
           WHERE w."ticketId" = t.id AND w."userId" = $2
         )
       )`,
    [ticketId, user.id]
  )
  return result.rowCount > 0
}

if (!process.env.SCHEDULE_INTERNAL_SECRET) {
  process.env.SCHEDULE_INTERNAL_SECRET = crypto.randomBytes(32).toString('hex')
}

const dev = process.env.NODE_ENV !== 'production'
const hostname = 'localhost'
const port = parseInt(process.env.PORT || '3003', 10)

// Initialize Next.js app with explicit configuration for production
const app = next({ 
  dev,
  dir: resolve(__dirname), // Explicitly set the project directory
})
const handle = app.getRequestHandler()

app.prepare().then(() => {
  // Create HTTP server
  const httpServer = createServer(async (req, res) => {
    try {
      // Parse URL using Node's url.parse (Next.js standard approach)
      // The 'true' parameter parses query strings into an object
      const parsedUrl = parse(req.url, true)
      await handle(req, res, parsedUrl)
    } catch (err) {
      // Log full error details for debugging
      console.error('Error occurred handling', req.url)
      console.error('Error details:', err)
      if (err.stack) {
        console.error('Stack trace:', err.stack)
      }
      res.statusCode = 500
      res.end('Internal server error')
    }
  })

  // Initialize Socket.IO
  const io = new Server(httpServer, {
    path: '/socket.io',
    cors: {
      origin: process.env.NEXT_PUBLIC_APP_URL || '*',
      methods: ['GET', 'POST'],
      credentials: true
    },
    transports: ['websocket', 'polling'],
    allowEIO3: true,
  })

  io.use(async (socket, next) => {
    try {
      const user = await socketUserFromHandshake(socket)
      if (user) {
        socket.data.userId = user.id
        socket.data.role = user.role
        socket.join(`user:${user.id}`)
        if (user.role === 'ADMIN') socket.join('admins')
      }
    } catch (error) {
      console.error('[Socket.IO] Session lookup failed:', error)
    }
    next()
  })

  // Socket.IO connection handler
  io.on('connection', (socket) => {
    console.log(`[Socket.IO] Client connected: ${socket.id}`)

    // Join ticket room only when the signed-in user can still read it.
    socket.on('join-ticket', (ticketId) => {
      userCanJoinTicket(
        socket.data.userId ? { id: socket.data.userId, role: socket.data.role } : null,
        ticketId
      )
        .then((allowed) => {
          if (!allowed) {
            console.log(`[Socket.IO] Denied ${socket.data.userId || 'anonymous'} join ticket:${ticketId}`)
            return
          }
          const room = `ticket:${ticketId}`
          socket.join(room)
          console.log(`[Socket.IO] Socket ${socket.id} joined ${room}`)
        })
        .catch((error) => {
          console.error('[Socket.IO] join-ticket failed:', error)
        })
    })

    // Leave ticket room
    socket.on('leave-ticket', (ticketId) => {
      const room = `ticket:${ticketId}`
      socket.leave(room)
      console.log(`[Socket.IO] Socket ${socket.id} left ${room}`)
    })

    // Handle disconnection
    socket.on('disconnect', (reason) => {
      console.log(`[Socket.IO] Client disconnected: ${socket.id} (${reason})`)
    })

    // Handle connection errors
    socket.on('error', (error) => {
      console.error(`[Socket.IO] Socket error for ${socket.id}:`, error)
    })
  })

  // Store Socket.IO instance globally for API routes
  global.io = io

  // Start server
  httpServer
    .once('error', (err) => {
      console.error('Server error:', err)
      process.exit(1)
    })
    .listen(port, () => {
      console.log(`
╔════════════════════════════════════════════════════════════╗
║                   🚀 Informejo Server                      ║
╠════════════════════════════════════════════════════════════╣
║  Environment: ${dev ? 'Development' : 'Production'.padEnd(43)} ║
║  HTTP Server: http://${hostname}:${port.toString().padEnd(37)} ║
║  Socket.IO:   Connected and ready                          ║
║  Status:      Ready to accept connections                  ║
╚════════════════════════════════════════════════════════════╝
      `)
      startScheduleRunner(port)
    })

  // Graceful shutdown
  const gracefulShutdown = (signal) => {
    console.log(`\n[${signal}] Shutting down gracefully...`)
    
    // Close Socket.IO connections
    io.close(() => {
      console.log('[Socket.IO] All connections closed')
    })

    // Close HTTP server
    httpServer.close(() => {
      console.log('[HTTP] Server closed')
      process.exit(0)
    })

    // Force close after 10 seconds
    setTimeout(() => {
      console.error('Forcing shutdown after timeout')
      process.exit(1)
    }, 10000)
  }

  process.on('SIGTERM', () => gracefulShutdown('SIGTERM'))
  process.on('SIGINT', () => gracefulShutdown('SIGINT'))
}).catch((err) => {
  console.error('Failed to start server:', err)
  process.exit(1)
})

function startScheduleRunner(listenPort) {
  const secret = process.env.SCHEDULE_INTERNAL_SECRET
  let running = false

  const run = async () => {
    if (running) return
    running = true
    try {
      const response = await fetch(`http://127.0.0.1:${listenPort}/api/internal/schedules/run`, {
        method: 'POST',
        headers: { 'x-schedule-secret': secret },
      })
      if (!response.ok) {
        console.error(`[scheduler] Tick failed (${response.status})`)
      }
    } catch (error) {
      console.error('[scheduler] Tick failed', error)
    } finally {
      running = false
    }
  }

  setTimeout(run, 5000)
  setInterval(run, 60 * 1000)
}

