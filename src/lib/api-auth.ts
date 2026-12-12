import { NextResponse } from 'next/server'
import { Role } from '@/generated/prisma/client'
import { prisma } from './prisma'
import { resolveSessionUser } from './admin-session'
import { ApiScope, hashApiKey, isApiScope, normalizeStoredScopes } from './api-keys'

export type Principal = {
  id: string
  email: string
  name: string
  role: Role
  department: string | null
  isKeycloakUser: boolean
  isApiOnly: boolean
  isActive: boolean
  /** null means every scope the role allows. An empty array means no scopes. */
  scopes: ApiScope[] | null
  authMethod: 'session' | 'api-key'
}

export type AuthSuccess = { ok: true; principal: Principal }
export type AuthFailure = { ok: false; status: 401 | 403; error: string; message?: string }
export type AuthResult = AuthSuccess | AuthFailure

type HeaderSource = { headers: { get(name: string): string | null } }

export function hasScope(principal: Principal, scope: ApiScope): boolean {
  if (principal.scopes === null) return true
  return principal.scopes.includes(scope)
}

/** Scoped keys cannot export the user directory. Sessions and unrestricted keys can. */
export function userDirectoryDenied(principal: Principal): AuthFailure | null {
  if (principal.role !== Role.ADMIN) {
    return { ok: false, status: 403, error: 'Forbidden' }
  }
  if (principal.scopes !== null) {
    return {
      ok: false,
      status: 403,
      error: 'Forbidden',
      message: 'Listing users requires an unrestricted admin credential',
    }
  }
  return null
}

export function canManageApiKeys(principal: Principal): boolean {
  if (principal.role !== Role.ADMIN) return false
  if (principal.authMethod === 'session') return true
  return principal.scopes === null
}

export function requireScope(principal: Principal, scope: ApiScope): AuthFailure | null {
  if (hasScope(principal, scope)) return null
  return {
    ok: false,
    status: 403,
    error: 'Forbidden',
    message: `Missing scope ${scope}`,
  }
}

function principalFromUser(
  user: {
    id: string
    email: string
    name: string
    role: Role
    department?: string | null
    isKeycloakUser: boolean
    isApiOnly: boolean
    isActive: boolean
  },
  scopes: ApiScope[] | null,
  authMethod: Principal['authMethod']
): Principal {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
    department: user.department ?? null,
    isKeycloakUser: user.isKeycloakUser,
    isApiOnly: user.isApiOnly,
    isActive: user.isActive,
    scopes,
    authMethod,
  }
}

export async function authenticateBearerHeader(header: string): Promise<AuthResult> {
  const match = /^Bearer\s+(\S+)\s*$/i.exec(header.trim())
  if (!match) {
    return { ok: false, status: 401, error: 'Unauthorized' }
  }

  const keyHash = hashApiKey(match[1])
  const record = await prisma.apiKey.findUnique({
    where: { keyHash },
    include: { user: true },
  })

  if (!record || record.revokedAt || !record.user?.isActive) {
    return { ok: false, status: 401, error: 'Unauthorized' }
  }

  if (record.expiresAt && record.expiresAt.getTime() <= Date.now()) {
    return { ok: false, status: 401, error: 'Unauthorized' }
  }

  try {
    await prisma.apiKey.update({
      where: { id: record.id },
      data: { lastUsedAt: new Date() },
    })
  } catch (error) {
    console.error('Failed to update API key lastUsedAt:', error)
  }

  const storedScopes = record.scopes.filter(isApiScope)
  const scopes = normalizeStoredScopes(record.scopes)
  const effectiveScopes =
    record.scopes.length > 0 && storedScopes.length === 0 ? [] : scopes

  return {
    ok: true,
    principal: principalFromUser(record.user, effectiveScopes, 'api-key'),
  }
}

export async function authenticateRequest(req: HeaderSource): Promise<AuthResult> {
  const header = req.headers.get('authorization')
  if (header) return authenticateBearerHeader(header)

  const session = await resolveSessionUser()
  if (!session?.user) {
    return { ok: false, status: 401, error: 'Unauthorized' }
  }

  return {
    ok: true,
    principal: principalFromUser(
      {
        id: session.user.id,
        email: session.user.email,
        name: session.user.name || 'User',
        role: session.user.role,
        department: session.user.department,
        isKeycloakUser: session.user.isKeycloakUser,
        isApiOnly: false,
        isActive: session.user.isActive,
      },
      null,
      'session'
    ),
  }
}

/**
 * Admin routes historically returned 403 when the cookie session was missing.
 * Invalid bearer tokens still return 401.
 */
export async function authenticateAdmin(req: HeaderSource): Promise<AuthResult> {
  const header = req.headers.get('authorization')
  if (header) {
    const auth = await authenticateBearerHeader(header)
    if (!auth.ok) return auth
    if (auth.principal.role !== Role.ADMIN) {
      return { ok: false, status: 403, error: 'Forbidden' }
    }
    return auth
  }

  const session = await resolveSessionUser()
  if (!session?.user || session.user.role !== Role.ADMIN) {
    return { ok: false, status: 403, error: 'Forbidden' }
  }

  return {
    ok: true,
    principal: principalFromUser(
      {
        id: session.user.id,
        email: session.user.email,
        name: session.user.name || 'User',
        role: session.user.role,
        department: session.user.department,
        isKeycloakUser: session.user.isKeycloakUser,
        isApiOnly: false,
        isActive: session.user.isActive,
      },
      null,
      'session'
    ),
  }
}

export function authJson(result: AuthFailure) {
  return NextResponse.json(
    { error: result.error, ...(result.message ? { message: result.message } : {}) },
    { status: result.status }
  )
}
