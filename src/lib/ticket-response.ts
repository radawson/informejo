type MergeComment = { id: string; isInternal?: boolean; createdAt?: string | Date }

/** Keep private notes already on screen when a public ticket broadcast arrives. */
export function mergeTicketUpdate<T extends { comments?: MergeComment[] }>(previous: T | null, incoming: T): T {
  if (!incoming.comments) {
    if (!previous) return incoming
    return { ...previous, ...incoming, comments: previous.comments }
  }
  const incomingPublic = incoming.comments.filter((comment) => !comment.isInternal)
  const previousInternal = (previous?.comments ?? []).filter((comment) => comment.isInternal)
  const comments = [...incomingPublic, ...previousInternal].sort(
    (left, right) => new Date(left.createdAt ?? 0).getTime() - new Date(right.createdAt ?? 0).getTime()
  )
  return { ...incoming, comments: comments as T['comments'] }
}

export function ticketListQuery(input: {
  limit?: number
  offset?: number
  status?: string
  priority?: string
  query?: string
  assignment?: 'ALL' | 'ASSIGNED' | 'UNASSIGNED'
  assignedToMe?: boolean
} = {}): string {
  const params = new URLSearchParams()
  params.set('limit', String(input.limit ?? 50))
  if (input.offset) params.set('offset', String(input.offset))
  if (input.status && input.status !== 'ALL') params.set('status', input.status)
  if (input.priority && input.priority !== 'ALL') params.set('priority', input.priority)
  const query = input.query?.trim()
  if (query) params.set('q', query)
  if (input.assignment === 'UNASSIGNED') params.set('unassigned', 'true')
  if (input.assignment === 'ASSIGNED') params.set('assigned', 'true')
  if (input.assignedToMe) params.set('assignedToMe', 'true')
  return `/api/tickets?${params.toString()}`
}

export function ticketsFromResponse<T>(data: unknown): T[] {
  if (Array.isArray(data)) return data as T[]
  if (data && typeof data === 'object' && 'tickets' in data) {
    const tickets = (data as { tickets?: unknown }).tickets
    if (Array.isArray(tickets)) return tickets as T[]
  }
  return []
}
