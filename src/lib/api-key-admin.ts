import { z } from 'zod'
import { prisma } from './prisma'
import { Principal, canManageApiKeys } from './api-auth'
import { API_SCOPES, generateApiKey, type ApiScope } from './api-keys'

type ApiResult = { status: number; body: unknown }

const createKeySchema = z.object({
  userId: z.string().min(1),
  name: z.string().min(1).max(80),
  scopes: z.array(z.enum(API_SCOPES)).optional(),
  expiresAt: z
    .string()
    .refine((value) => !Number.isNaN(Date.parse(value)), 'expiresAt must be a date')
    .nullable()
    .optional(),
})

function presentKey(key: {
  id: string
  name: string
  prefix: string
  scopes: string[]
  expiresAt: Date | null
  lastUsedAt: Date | null
  revokedAt: Date | null
  createdAt: Date
  user?: {
    id: string
    name: string
    email: string
    role: string
    isApiOnly: boolean
  } | null
}) {
  const active = !key.revokedAt && (!key.expiresAt || key.expiresAt.getTime() > Date.now())
  return {
    id: key.id,
    name: key.name,
    prefix: key.prefix,
    scopes: key.scopes,
    expiresAt: key.expiresAt,
    lastUsedAt: key.lastUsedAt,
    revokedAt: key.revokedAt,
    createdAt: key.createdAt,
    active,
    user: key.user
      ? {
          id: key.user.id,
          name: key.user.name,
          email: key.user.email,
          role: key.user.role,
          isApiOnly: key.user.isApiOnly,
        }
      : undefined,
  }
}

const keyInclude = {
  user: { select: { id: true, name: true, email: true, role: true, isApiOnly: true } },
} as const

export function assertKeyManager(principal: Principal): ApiResult | null {
  if (!canManageApiKeys(principal)) {
    return { status: 403, body: { error: 'Forbidden', message: 'Only admins can manage API keys' } }
  }
  return null
}

export async function listApiKeys(): Promise<ApiResult> {
  const keys = await prisma.apiKey.findMany({
    include: keyInclude,
    orderBy: { createdAt: 'desc' },
  })
  return { status: 200, body: { keys: keys.map(presentKey) } }
}

export async function createApiKeyRecord(raw: unknown): Promise<ApiResult> {
  const data = createKeySchema.parse(raw)
  const expiresAt = data.expiresAt ? new Date(data.expiresAt) : null
  if (expiresAt && expiresAt.getTime() <= Date.now()) {
    return { status: 400, body: { error: 'Invalid input', message: 'expiresAt must be in the future' } }
  }

  const user = await prisma.user.findFirst({
    where: { id: data.userId, isActive: true, isSystem: false },
    select: { id: true, name: true, email: true, role: true, isApiOnly: true },
  })
  if (!user) return { status: 400, body: { error: 'Invalid input', message: 'User was not found' } }

  const generated = generateApiKey()
  const scopes: ApiScope[] = data.scopes ?? []
  const key = await prisma.apiKey.create({
    data: {
      userId: user.id,
      name: data.name,
      keyHash: generated.keyHash,
      prefix: generated.prefix,
      scopes,
      expiresAt,
    },
    include: keyInclude,
  })

  return {
    status: 201,
    body: {
      apiKey: generated.plaintext,
      key: presentKey(key),
    },
  }
}

export async function revokeApiKey(id: string, permanent: boolean): Promise<ApiResult> {
  const existing = await prisma.apiKey.findUnique({ where: { id }, include: keyInclude })
  if (!existing) return { status: 404, body: { error: 'API key not found' } }

  if (permanent) {
    await prisma.apiKey.delete({ where: { id } })
    return { status: 200, body: { success: true, deleted: true, id } }
  }

  if (existing.revokedAt) {
    return { status: 200, body: presentKey(existing) }
  }

  const key = await prisma.apiKey.update({
    where: { id },
    data: { revokedAt: new Date() },
    include: keyInclude,
  })
  return { status: 200, body: presentKey(key) }
}
