import { Role } from '@/generated/prisma/client'
import type { Principal } from './api-auth'
import {
  buildTicketWhere,
  canAccessTicket,
  forbiddenUpdateFields,
  parseTicketListParams,
  resolutionFields,
} from './ticket-access'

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
