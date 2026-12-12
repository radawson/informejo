import { NextRequest, NextResponse } from 'next/server'
import { authJson, authenticateAdmin, userDirectoryDenied } from '@/lib/api-auth'
import { prisma } from '@/lib/prisma'

// GET /api/users - Get all users (admins only)
export async function GET(req: NextRequest) {
  try {
    const auth = await authenticateAdmin(req)
    if (!auth.ok) return authJson(auth)
    const directory = userDirectoryDenied(auth.principal)
    if (directory) return authJson(directory)

    const { searchParams } = new URL(req.url)
    const role = searchParams.get('role')

    const where: any = { isSystem: false }
    if (role) {
      where.role = role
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
        createdAt: true,
      },
      orderBy: {
        name: 'asc',
      },
    })

    return NextResponse.json(users)
  } catch (error) {
    console.error('Error fetching users:', error)
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    )
  }
}

