import { Prisma, Role, TicketPriority, TicketStatus } from '@/generated/prisma/client'
import type { Principal } from './api-auth'

export const DEFAULT_PAGE_LIMIT = 100
export const MAX_PAGE_LIMIT = 1000

const ADMIN_UPDATE_FIELDS = ['status', 'priority', 'assignedToId', 'resolutionNote'] as const
const ADMIN_CREATE_FIELDS = ['assignedToId', 'status', 'resolutionNote', 'resolvedAt', 'resolvedById'] as const

export function forbiddenFieldsFor(
  role: Role,
  body: Record<string, unknown>,
  fields: readonly string[]
): string[] {
  if (role === Role.ADMIN) return []
  return fields.filter((field) => Object.prototype.hasOwnProperty.call(body, field))
}

export function forbiddenUpdateFields(role: Role, body: Record<string, unknown>): string[] {
  return forbiddenFieldsFor(role, body, ADMIN_UPDATE_FIELDS)
}

export function forbiddenCreateFields(role: Role, body: Record<string, unknown>): string[] {
  return forbiddenFieldsFor(role, body, ADMIN_CREATE_FIELDS)
}

export function canAccessTicket(
  principal: { id: string; role: Role },
  ticket: {
    createdById: string
    assignedToId?: string | null
    watchers?: { userId: string }[]
  }
): boolean {
  if (principal.role === Role.ADMIN) return true
  if (ticket.createdById === principal.id) return true
  if (ticket.assignedToId && ticket.assignedToId === principal.id) return true
  return Boolean(ticket.watchers?.some((watcher) => watcher.userId === principal.id))
}

export function canManageTicket(
  principal: { id: string; role: Role },
  ticket: { createdById: string }
): boolean {
  return principal.role === Role.ADMIN || ticket.createdById === principal.id
}

export function ticketChangeFlags(
  existing: {
    status: string
    priority: string
    title: string
    description: string
    resolutionNote?: string | null
    assignedToId?: string | null
  },
  data: {
    status?: string
    priority?: string
    title?: string
    description?: string
    resolutionNote?: string | null
    assignedToId?: string | null
  }
) {
  const statusChanged = data.status !== undefined && data.status !== existing.status
  const priorityChanged = data.priority !== undefined && data.priority !== existing.priority
  const titleChanged = data.title !== undefined && data.title !== existing.title
  const descriptionChanged = data.description !== undefined && data.description !== existing.description
  const resolutionChanged = data.resolutionNote !== undefined && data.resolutionNote !== existing.resolutionNote
  const assigneeChanged = data.assignedToId !== undefined && data.assignedToId !== existing.assignedToId
  const contentChanged = priorityChanged || titleChanged || descriptionChanged || resolutionChanged
  return {
    statusChanged,
    assigneeChanged,
    contentChanged,
    notifyWatchers: statusChanged || assigneeChanged || contentChanged,
  }
}

export function resolutionFields(
  ticket: { status: string; resolvedAt: Date | null; resolvedById: string | null },
  nextStatus: string | undefined,
  actorId: string,
  now: Date
): { resolvedAt?: Date | null; resolvedById?: string | null } {
  if (!nextStatus) return {}
  const resolving = nextStatus === TicketStatus.RESOLVED || nextStatus === TicketStatus.CLOSED
  if (resolving) {
    return {
      resolvedAt: ticket.resolvedAt ?? now,
      resolvedById: ticket.resolvedById ?? actorId,
    }
  }
  if (nextStatus !== ticket.status) {
    return { resolvedAt: null, resolvedById: null }
  }
  return {}
}

export type ParsedTicketList = {
  limit: number
  offset: number
  page: number
  status?: TicketStatus
  priority?: TicketPriority
  assigneeId?: string
  requesterId?: string
  watcherId?: string
  assigneeMe: boolean
  requesterMe: boolean
  watcherMe: boolean
  assigneeEmail?: string
  requesterEmail?: string
  watcherEmail?: string
  query?: string
  unassigned: boolean
  assigned: boolean
}

function readInt(value: string | null): number | null | typeof NaN {
  if (value == null || value.trim() === '') return null
  if (!/^\d+$/.test(value.trim())) return NaN
  return Number(value.trim())
}

function firstParam(searchParams: URLSearchParams, names: string[]): string | null {
  for (const name of names) {
    const value = searchParams.get(name)
    if (value != null && value.trim() !== '') return value.trim()
  }
  return null
}

export function parseTicketListParams(
  searchParams: URLSearchParams
): { ok: true; value: ParsedTicketList } | { ok: false; error: string } {
  const limitRaw = readInt(searchParams.get('limit'))
  if (Number.isNaN(limitRaw)) return { ok: false, error: 'limit must be a positive integer' }
  const limit = Math.min(limitRaw ?? DEFAULT_PAGE_LIMIT, MAX_PAGE_LIMIT)
  if (limit < 1) return { ok: false, error: 'limit must be a positive integer' }

  const pageRaw = readInt(searchParams.get('page'))
  if (Number.isNaN(pageRaw) || (pageRaw != null && pageRaw < 1)) {
    return { ok: false, error: 'page must be a positive integer' }
  }

  const offsetRaw = readInt(searchParams.get('offset'))
  if (Number.isNaN(offsetRaw)) return { ok: false, error: 'offset must be a non-negative integer' }

  const offset = pageRaw != null ? (pageRaw - 1) * limit : offsetRaw ?? 0
  const page = pageRaw ?? Math.floor(offset / limit) + 1

  const status = searchParams.get('status')
  if (status && !Object.values(TicketStatus).includes(status as TicketStatus)) {
    return { ok: false, error: 'Invalid status' }
  }
  const priority = searchParams.get('priority')
  if (priority && !Object.values(TicketPriority).includes(priority as TicketPriority)) {
    return { ok: false, error: 'Invalid priority' }
  }

  const assignee = firstParam(searchParams, ['assignee', 'assignedToId', 'assignedTo'])
  const requester = firstParam(searchParams, ['requester', 'requesterId', 'createdById'])
  const watcher = firstParam(searchParams, ['watcher', 'watcherId'])
  const query = firstParam(searchParams, ['q', 'query', 'search'])
  const assignedToMe = searchParams.get('assignedToMe') === 'true'
  const unassigned = searchParams.get('unassigned') === 'true'
  const assigned = searchParams.get('assigned') === 'true'

  return {
    ok: true,
    value: {
      limit,
      offset,
      page,
      status: (status as TicketStatus) || undefined,
      priority: (priority as TicketPriority) || undefined,
      assigneeMe: assignedToMe || assignee === 'me',
      requesterMe: requester === 'me',
      watcherMe: watcher === 'me',
      assigneeId: assignee && assignee !== 'me' ? assignee : undefined,
      requesterId: requester && requester !== 'me' ? requester : undefined,
      watcherId: watcher && watcher !== 'me' ? watcher : undefined,
      assigneeEmail: searchParams.get('assigneeEmail') || undefined,
      requesterEmail: searchParams.get('requesterEmail') || undefined,
      watcherEmail: searchParams.get('watcherEmail') || undefined,
      query: query || undefined,
      unassigned,
      assigned: assigned && !unassigned,
    },
  }
}

export function buildTicketWhere(
  principal: Principal,
  list: ParsedTicketList,
  resolved: { assigneeId?: string; requesterId?: string; watcherId?: string }
): Prisma.TicketWhereInput {
  const where: Prisma.TicketWhereInput = {}
  const and: Prisma.TicketWhereInput[] = []

  if (principal.role !== Role.ADMIN) {
    and.push({
      OR: [
        { createdById: principal.id },
        { assignedToId: principal.id },
        { watchers: { some: { userId: principal.id } } },
      ],
    })
  }

  if (list.status) where.status = list.status
  if (list.priority) where.priority = list.priority

  if (list.assigneeMe) where.assignedToId = principal.id
  else if (resolved.assigneeId || list.assigneeId) where.assignedToId = resolved.assigneeId || list.assigneeId
  else if (list.unassigned) where.assignedToId = null
  else if (list.assigned) where.assignedToId = { not: null }

  if (list.requesterMe) where.createdById = principal.id
  else if (resolved.requesterId || list.requesterId) where.createdById = resolved.requesterId || list.requesterId

  const watcherId = list.watcherMe ? principal.id : resolved.watcherId || list.watcherId
  if (watcherId) and.push({ watchers: { some: { userId: watcherId } } })

  if (list.query) {
    and.push({
      OR: [
        { title: { contains: list.query, mode: 'insensitive' } },
        { description: { contains: list.query, mode: 'insensitive' } },
        { externalRef: { contains: list.query, mode: 'insensitive' } },
        { source: { contains: list.query, mode: 'insensitive' } },
        { createdBy: { name: { contains: list.query, mode: 'insensitive' } } },
        { createdBy: { email: { contains: list.query, mode: 'insensitive' } } },
        { assignedTo: { name: { contains: list.query, mode: 'insensitive' } } },
      ],
    })
  }

  if (and.length) where.AND = and
  return where
}
