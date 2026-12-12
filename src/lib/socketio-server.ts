/**
 * Socket.IO Server Helper
 * 
 * Provides utilities for emitting Socket.IO events from API routes
 */

import { Server as SocketIOServer } from 'socket.io'
import { ticketAudienceRooms, type TicketAudience } from './socket-access'

/**
 * Get the global Socket.IO instance
 * @returns Socket.IO server instance or null if not initialized
 */
export function getSocketIO(): SocketIOServer | null {
  if (typeof global !== 'undefined' && (global as any).io) {
    return (global as any).io as SocketIOServer
  }
  
  console.warn('[Socket.IO] Server not initialized yet')
  return null
}

/**
 * Emit an event to a specific ticket room
 * @param ticketId - The ticket ID
 * @param event - The event name
 * @param data - The data to emit
 */
export function emitToTicket(ticketId: string, event: string, data: any): void {
  const io = getSocketIO()
  if (io) {
    const room = `ticket:${ticketId}`
    io.to(room).emit(event, data)
    console.log(`[Socket.IO] Emitted '${event}' to ${room}`)
  }
}

/**
 * Emit an event to all connected clients
 * @param event - The event name
 * @param data - The data to emit
 */
export function emitToTicketAudience(ticket: TicketAudience, event: string, data: any): void {
  const io = getSocketIO()
  if (!io) return
  const rooms = ticketAudienceRooms(ticket)
  io.to(rooms).emit(event, data)
  console.log(`[Socket.IO] Emitted '${event}' to ${rooms.join(', ')}`)
}

/** Drop a user from a ticket room after their last access relationship is removed. */
export function revokeTicketSocket(userId: string, ticketId: string): void {
  const io = getSocketIO()
  if (!io) return
  const room = `ticket:${ticketId}`
  const members = io.sockets.adapter.rooms.get(`user:${userId}`)
  if (members) {
    for (const socketId of members) {
      io.sockets.sockets.get(socketId)?.leave(room)
    }
  }
  io.to(`user:${userId}`).emit('ticket:access-revoked', { id: ticketId })
  console.log(`[Socket.IO] Revoked ${userId} from ${room}`)
}

export function emitToAll(event: string, data: any): void {
  const io = getSocketIO()
  if (io) {
    io.emit(event, data)
    console.log(`[Socket.IO] Emitted '${event}' to all clients`)
  }
}

/**
 * Emit an event to all admin clients
 * Note: This requires clients to join an 'admins' room when authenticated
 * @param event - The event name
 * @param data - The data to emit
 */
export function emitToAdmins(event: string, data: any): void {
  const io = getSocketIO()
  if (io) {
    io.to('admins').emit(event, data)
    console.log(`[Socket.IO] Emitted '${event}' to admins room`)
  }
}

/**
 * Check if Socket.IO server is available
 * @returns true if Socket.IO is initialized
 */
export function isSocketIOAvailable(): boolean {
  return getSocketIO() !== null
}

// Export event types for consistency
export const SocketEvents = {
  TICKET_CREATED: 'ticket:created',
  TICKET_UPDATED: 'ticket:updated',
  TICKET_DELETED: 'ticket:deleted',
  TICKET_ASSIGNED: 'ticket:assigned',
  TICKET_STATUS_CHANGED: 'ticket:status-changed',
  COMMENT_ADDED: 'comment:added',
  ATTACHMENT_ADDED: 'attachment:added',
} as const

export type SocketEventType = typeof SocketEvents[keyof typeof SocketEvents]

