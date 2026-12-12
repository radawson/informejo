import { Role } from '@/generated/prisma/client'
import type { Principal } from './api-auth'
import {
  buildTicketWhere,
  canAccessTicket,
  forbiddenUpdateFields,
  parseTicketListParams,
  resolutionFields,
  ticketChangeFlags,
} from './ticket-access'
import { mergeTicketUpdate, ticketListQuery } from './ticket-response'

function principal(role: Role, id = 'user-1'): Principal {
  return {
    id,
    email: `${id}@example.com`,
    name: id,
    role,
    department: null,
    isKeycloakUser: false,
    isApiOnly: false,
    isActive: true,
    scopes: null,
    authMethod: 'session',
  }
}

it('lets a user read owned, assigned, and watched tickets only', () => {
  const user = { id: 'user-1', role: Role.USER }
  expect(canAccessTicket(user, { createdById: 'user-1', watchers: [] })).toBe(true)
  expect(canAccessTicket(user, { createdById: 'other', assignedToId: 'user-1', watchers: [] })).toBe(true)
  expect(canAccessTicket(user, { createdById: 'other', watchers: [{ userId: 'user-1' }] })).toBe(true)
  expect(canAccessTicket(user, { createdById: 'other', watchers: [] })).toBe(false)
  expect(canAccessTicket({ id: 'admin', role: Role.ADMIN }, { createdById: 'other', watchers: [] })).toBe(true)
})

it('scopes non-admin ticket queries to owned, assigned, and watched tickets', () => {
  const params = parseTicketListParams(new URLSearchParams('status=OPEN&q=vpn&watcher=me&limit=25&page=2'))
  expect(params.ok).toBe(true)
  if (!params.ok) return
  expect(params.value.offset).toBe(25)
  const where = buildTicketWhere(principal(Role.USER), params.value, {})
  expect(where.status).toBe('OPEN')
  expect(where.AND).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        OR: expect.arrayContaining([
          { createdById: 'user-1' },
          { watchers: { some: { userId: 'user-1' } } },
        ]),
      }),
      { watchers: { some: { userId: 'user-1' } } },
      expect.objectContaining({
        OR: expect.arrayContaining([
          { title: { contains: 'vpn', mode: 'insensitive' } },
        ]),
      }),
    ])
  )
})

it('rejects invalid pagination and records resolution once', () => {
  expect(parseTicketListParams(new URLSearchParams('limit=0')).ok).toBe(false)
  const now = new Date('2026-12-11T12:00:00Z')
  const first = resolutionFields(
    { status: 'OPEN', resolvedAt: null, resolvedById: null },
    'RESOLVED',
    'admin-1',
    now
  )
  expect(first).toEqual({ resolvedAt: now, resolvedById: 'admin-1' })
  const again = resolutionFields(
    { status: 'RESOLVED', resolvedAt: now, resolvedById: 'admin-1' },
    'RESOLVED',
    'admin-2',
    new Date('2026-12-12T12:00:00Z')
  )
  expect(again.resolvedAt).toBe(now)
  expect(again.resolvedById).toBe('admin-1')
  expect(forbiddenUpdateFields(Role.USER, { title: 'x', status: 'CLOSED' })).toEqual(['status'])
  expect(forbiddenUpdateFields(Role.ADMIN, { status: 'CLOSED' })).toEqual([])
})

it('notifies only when a visible ticket field changes and keeps internal notes on merge', () => {
  const existing = {
    status: 'OPEN',
    priority: 'MEDIUM',
    title: 'VPN is down',
    description: 'The office VPN stopped accepting connections.',
    resolutionNote: null,
    assignedToId: null,
  }
  expect(ticketChangeFlags(existing, {}).notifyWatchers).toBe(false)
  expect(ticketChangeFlags(existing, { title: existing.title }).notifyWatchers).toBe(false)
  expect(ticketChangeFlags(existing, { status: 'RESOLVED' })).toMatchObject({
    statusChanged: true,
    notifyWatchers: true,
  })
  expect(ticketChangeFlags(existing, { assignedToId: 'admin-1' }).assigneeChanged).toBe(true)

  const merged = mergeTicketUpdate(
    {
      id: 'ticket-1',
      comments: [
        { id: 'public', content: 'hello', isInternal: false, createdAt: '2026-12-11T00:00:00Z' },
        { id: 'secret', content: 'private', isInternal: true, createdAt: '2026-12-11T00:01:00Z' },
      ],
    },
    {
      id: 'ticket-1',
      comments: [
        { id: 'public', content: 'hello', isInternal: false, createdAt: '2026-12-11T00:00:00Z' },
        { id: 'leaked', content: 'should drop', isInternal: true, createdAt: '2026-12-11T00:02:00Z' },
        { id: 'later', content: 'update', isInternal: false, createdAt: '2026-12-11T00:03:00Z' },
      ],
    }
  )
  expect(merged.comments.map((comment) => comment.id)).toEqual(['public', 'secret', 'later'])
})

it('filters unassigned tickets in the database query', () => {
  const params = parseTicketListParams(new URLSearchParams('unassigned=true&status=OPEN&limit=5'))
  expect(params.ok).toBe(true)
  if (!params.ok) return
  const where = buildTicketWhere(principal(Role.ADMIN), params.value, {})
  expect(where.status).toBe('OPEN')
  expect(where.assignedToId).toBeNull()
  expect(ticketListQuery({ assignment: 'UNASSIGNED', status: 'OPEN', limit: 5 })).toBe(
    '/api/tickets?limit=5&status=OPEN&unassigned=true'
  )
})
