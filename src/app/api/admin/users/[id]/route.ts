import { NextRequest, NextResponse } from 'next/server'
import { authJson, authenticateAdmin } from '@/lib/api-auth'
import { assertKeyManager } from '@/lib/api-key-admin'
import { prisma } from '@/lib/prisma'
import { z } from 'zod'
import { Role } from '@/generated/prisma/client'

const updateUserSchema = z.object({
  role: z.nativeEnum(Role).optional(),
  isActive: z.boolean().optional(),
  isApiOnly: z.boolean().optional(),
  notifyByEmail: z.boolean().optional(),
  name: z.string().optional(),
  department: z.string().nullable().optional(),
})

/**
 * PATCH /api/admin/users/[id]
 * Update user (admin only)
 */
export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await authenticateAdmin(req)
    if (!auth.ok) return authJson(auth)
    const denied = assertKeyManager(auth.principal)
    if (denied) return NextResponse.json(denied.body, { status: denied.status })

    const { id } = await params
    const body = await req.json()
    const data = updateUserSchema.parse(body)

    // Prevent deactivating yourself
    if (id === auth.principal.id && data.isActive === false) {
      return NextResponse.json(
        { error: 'Cannot deactivate your own account' },
        { status: 400 }
      )
    }

    // Prevent demoting yourself if you're the only admin
    if (id === auth.principal.id && data.isApiOnly === true) {
      return NextResponse.json(
        { error: 'Cannot mark your own account as API-only' },
        { status: 400 }
      )
    }

    if (id === auth.principal.id && data.role && data.role !== 'ADMIN') {
      const adminCount = await prisma.user.count({
        where: { role: 'ADMIN', isActive: true },
      })

      if (adminCount <= 1) {
        return NextResponse.json(
          { error: 'Cannot demote the last admin. Promote another user to admin first.' },
          { status: 400 }
        )
      }
    }

    const user = await prisma.user.update({
      where: { id },
      data,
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
        createdAt: true,
      },
    })

    console.log(`User ${user.email} updated by ${auth.principal.email}`)

    return NextResponse.json(user)
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { error: 'Invalid input', details: error.issues },
        { status: 400 }
      )
    }
    console.error('Error updating user:', error)
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    )
  }
}

/**
 * DELETE /api/admin/users/[id]
 * Delete user (admin only) - soft delete by deactivating
 */
export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await authenticateAdmin(req)
    if (!auth.ok) return authJson(auth)
    const denied = assertKeyManager(auth.principal)
    if (denied) return NextResponse.json(denied.body, { status: denied.status })

    const { id } = await params
    // Prevent deleting yourself
    if (id === auth.principal.id) {
      return NextResponse.json(
        { error: 'Cannot delete your own account' },
        { status: 400 }
      )
    }

    // Soft delete by deactivating
    await prisma.user.update({
      where: { id },
      data: { isActive: false },
    })

    return NextResponse.json({ success: true })
  } catch (error) {
    console.error('Error deleting user:', error)
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    )
  }
}

