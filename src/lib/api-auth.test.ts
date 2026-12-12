/**
 * @jest-environment node
 */
jest.mock('next-auth', () => ({
  getServerSession: jest.fn(),
}))

jest.mock('@/lib/prisma', () => ({
  prisma: {
    apiKey: { findUnique: jest.fn(), update: jest.fn() },
    user: { findUnique: jest.fn() },
  },
}))

import { NextRequest } from 'next/server'
import { getServerSession } from 'next-auth'
import { prisma } from './prisma'
import { hashApiKey } from './api-keys'
import { authenticateRequest, userDirectoryDenied } from './api-auth'
import { GET } from '@/app/api/tickets/route'

const getSession = getServerSession as jest.Mock
const findKey = prisma.apiKey.findUnique as jest.Mock
const updateKey = prisma.apiKey.update as jest.Mock
const findUser = prisma.user.findUnique as jest.Mock

const activeUser = {
  id: 'user-1',
  email: 'user@techopsgroup.com',
  name: 'User',
  role: 'USER',
  department: null,
  isKeycloakUser: false,
  isApiOnly: false,
  isActive: true,
}

function keyRecord(overrides: Record<string, unknown> = {}) {
  return {
    id: 'key-1',
    keyHash: hashApiKey('inf_test'),
    revokedAt: null,
    expiresAt: null,
    scopes: [],
    user: activeUser,
    ...overrides,
  }
}

beforeEach(() => {
  jest.clearAllMocks()
  updateKey.mockResolvedValue({})
})

it('rejects a missing, revoked, expired, or unknown bearer token', async () => {
  getSession.mockResolvedValue({ user: { id: 'user-1' } })

  const missing = await authenticateRequest(new NextRequest('http://localhost/api/tickets'))
  expect(missing.ok).toBe(false)

  getSession.mockClear()
  findKey.mockResolvedValue(null)
  const unknown = await authenticateRequest(
    new NextRequest('http://localhost/api/tickets', { headers: { authorization: 'Bearer inf_missing' } })
  )
  expect(unknown).toMatchObject({ ok: false, status: 401 })
  expect(getSession).not.toHaveBeenCalled()

  findKey.mockResolvedValue(keyRecord({ revokedAt: new Date() }))
  const revoked = await authenticateRequest(
    new NextRequest('http://localhost/api/tickets', { headers: { authorization: 'Bearer inf_test' } })
  )
  expect(revoked).toMatchObject({ ok: false, status: 401 })

  findKey.mockResolvedValue(keyRecord({ expiresAt: new Date('2000-01-01') }))
  const expired = await authenticateRequest(
    new NextRequest('http://localhost/api/tickets', { headers: { authorization: 'Bearer inf_test' } })
  )
  expect(expired).toMatchObject({ ok: false, status: 401 })
  expect(updateKey).not.toHaveBeenCalled()
})

it('authenticates a valid key for an API-only user and ignores lastUsedAt failures', async () => {
  findKey.mockResolvedValue(keyRecord({ user: { ...activeUser, isApiOnly: true, role: 'ADMIN' }, scopes: ['tickets:read'] }))
  updateKey.mockRejectedValue(new Error('db down'))

  const result = await authenticateRequest(
    new NextRequest('http://localhost/api/tickets', { headers: { authorization: 'Bearer inf_test' } })
  )
  expect(result.ok).toBe(true)
  if (!result.ok) return
  expect(result.principal.isApiOnly).toBe(true)
  expect(result.principal.role).toBe('ADMIN')
  expect(result.principal.scopes).toEqual(['tickets:read'])
  expect(result.principal.authMethod).toBe('api-key')
})

it('keeps the NextAuth session path when no bearer token is sent', async () => {
  getSession.mockResolvedValue({
    user: { id: 'user-1', email: activeUser.email, name: 'User', role: 'USER' },
  })
  findUser.mockResolvedValue(activeUser)

  const result = await authenticateRequest(new NextRequest('http://localhost/api/tickets'))
  expect(result.ok).toBe(true)
  if (!result.ok) return
  expect(result.principal.authMethod).toBe('session')
  expect(result.principal.id).toBe('user-1')
  expect(findKey).not.toHaveBeenCalled()
})

it('blocks scoped admin keys from the user directory', () => {
  const scoped = {
    id: 'admin-1',
    email: 'admin@techopsgroup.com',
    name: 'Admin',
    role: 'ADMIN' as const,
    department: null,
    isKeycloakUser: false,
    isApiOnly: true,
    isActive: true,
    scopes: ['tickets:read' as const],
    authMethod: 'api-key' as const,
  }
  expect(userDirectoryDenied(scoped)?.status).toBe(403)
  expect(userDirectoryDenied({ ...scoped, scopes: null })).toBeNull()
  expect(userDirectoryDenied({ ...scoped, scopes: null, authMethod: 'session' })).toBeNull()
})

it('returns 401 from the ticket list when the caller is anonymous', async () => {
  getSession.mockResolvedValue(null)
  const response = await GET(new NextRequest('http://localhost/api/tickets'))
  expect(response.status).toBe(401)
  await expect(response.json()).resolves.toEqual({ error: 'Unauthorized' })
})
