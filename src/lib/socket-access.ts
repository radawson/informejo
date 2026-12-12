export type TicketAudience = {
  id: string
  createdById?: string | null
  assignedToId?: string | null
  watchers?: { userId: string }[]
}

/** Rooms that may receive a ticket event. Never the default namespace. */
export function ticketAudienceRooms(ticket: TicketAudience): string[] {
  const rooms = new Set<string>(['admins', `ticket:${ticket.id}`])
  if (ticket.createdById) rooms.add(`user:${ticket.createdById}`)
  if (ticket.assignedToId) rooms.add(`user:${ticket.assignedToId}`)
  for (const watcher of ticket.watchers ?? []) {
    if (watcher.userId) rooms.add(`user:${watcher.userId}`)
  }
  return [...rooms]
}

export function canWatchTicketRealtime(
  actor: { id: string; role: string },
  ticket: { createdById: string; assignedToId?: string | null; watcherIds?: string[] }
): boolean {
  if (actor.role === 'ADMIN') return true
  if (ticket.createdById === actor.id) return true
  if (ticket.assignedToId && ticket.assignedToId === actor.id) return true
  return (ticket.watcherIds ?? []).includes(actor.id)
}
