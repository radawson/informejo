import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { authJson, authenticateAdmin, userDirectoryDenied } from '@/lib/api-auth'
import { assertKeyManager } from '@/lib/api-key-admin'
import { prisma } from '@/lib/prisma'
import { deriveAccountMetadata } from '@/lib/keycloak-user-link'
import { Role, Prisma } from '@/generated/prisma/client'
import { isReservedSystemEmail } from '@/lib/system-user'

const createApiUserSchema = z.object({
  name: z.string().min(1).max(120),
  email: z.string().email(),
  role: z.enum(['USER', 'ADMIN']),
  department: z.string().max(120).optional(),
  isApiOnly: z.literal(true),
  notifyByEmail: z.boolean().optional(),
})

/**
 * GET /api/admin/users
 * List all users (admin only)
 */
export async function GET(req: NextRequest) {
  try {
    const auth = await authenticateAdmin(req)
    if (!auth.ok) return authJson(auth)
    const directory = userDirectoryDenied(auth.principal)
    if (directory) return authJson(directory)

    const { searchParams } = new URL(req.url)
    const search = searchParams.get('search') || ''
    const role = searchParams.get('role') || ''
    const ssoLink = searchParams.get('ssoLink') || ''

    const where: Prisma.UserWhereInput = { isSystem: false }

    if (search) {
      where.OR = [
        { name: { contains: search, mode: 'insensitive' } },
        { email: { contains: search, mode: 'insensitive' } },
      ]
    }

    if (role && Object.values(Role).includes(role as Role)) {
      where.role = role as Role
    }

    const users = await prisma.user.findMany({
      where,
      select: {
        id: true,
        email: true,
        name: true,
        role: true,
        department: true,
        isKeycloakUser: true,
        isActive: true,
        isApiOnly: true,
        notifyByEmail: true,
        password: true,
        createdAt: true,
        _count: {
          select: {
            createdTickets: true,
            assignedTickets: true,
          },
        },
      },
      orderBy: {
        createdAt: 'desc',
      },
    })

    const enriched = users.map((user) => {
      const { password: _password, ...rest } = user
      const meta = deriveAccountMetadata(user)
      return {
        ...rest,
        accountSource: meta.accountSource,
        ssoLinkStatus: meta.ssoLinkStatus,
        userIdDisplay: user.id,
      }
    })

    const filtered =
      ssoLink === 'pending'
        ? enriched.filter((u) => u.ssoLinkStatus === 'pending')
        : enriched

    return NextResponse.json(filtered)
  } catch (error) {
    console.error('Error fetching users:', error)
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    )
  }
}

/**
 * POST /api/admin/users
 * Create an API-only service user (no password, no interactive login).
 */
export async function POST(req: NextRequest) {
  try {
    const auth = await authenticateAdmin(req)
    if (!auth.ok) return authJson(auth)
    const denied = assertKeyManager(auth.principal)
    if (denied) return NextResponse.json(denied.body, { status: denied.status })

    const body = await req.json()
    const data = createApiUserSchema.parse(body)
    const email = data.email.trim().toLowerCase()
    if (isReservedSystemEmail(email)) {
      return NextResponse.json({ error: 'This email address cannot be used' }, { status: 400 })
    }

    const existing = await prisma.user.findFirst({
      where: { email: { equals: email, mode: 'insensitive' } },
    })
    if (existing) {
      return NextResponse.json({ error: 'User already exists' }, { status: 400 })
    }

    const user = await prisma.user.create({
      data: {
        email,
        name: data.name,
        role: data.role,
        department: data.department,
        password: null,
        isKeycloakUser: false,
        isApiOnly: true,
        isActive: true,
        notifyByEmail: data.notifyByEmail ?? false,
      },
      select: {
        id: true,
        email: true,
        name: true,
        role: true,
        department: true,
        isApiOnly: true,
        notifyByEmail: true,
        isActive: true,
        createdAt: true,
      },
    })

    return NextResponse.json(user, { status: 201 })
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: 'Invalid input', details: error.issues }, { status: 400 })
    }
    console.error('Error creating API user:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
