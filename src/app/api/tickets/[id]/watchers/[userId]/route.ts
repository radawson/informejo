import { NextRequest, NextResponse } from 'next/server'
import { authJson, authenticateRequest, requireScope } from '@/lib/api-auth'
import { removeWatcher } from '@/lib/tickets-api'

export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string; userId: string }> }
) {
  try {
    const auth = await authenticateRequest(req)
    if (!auth.ok) return authJson(auth)
    const scope = requireScope(auth.principal, 'tickets:write')
    if (scope) return authJson(scope)

    const { id, userId } = await params
    const result = await removeWatcher(auth.principal, id, userId)
    return NextResponse.json(result.body, { status: result.status })
  } catch (error) {
    console.error('Error removing watcher:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
