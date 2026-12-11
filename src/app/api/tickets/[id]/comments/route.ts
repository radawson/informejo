import { NextRequest, NextResponse } from 'next/server'
import { authJson, authenticateRequest, requireScope } from '@/lib/api-auth'
import { addComment } from '@/lib/tickets-api'

// POST /api/tickets/[id]/comments - Add comment to ticket
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await authenticateRequest(req)
    if (!auth.ok) return authJson(auth)
    const scope = requireScope(auth.principal, 'tickets:write')
    if (scope) return authJson(scope)

    const { id } = await params
    let body: unknown = null
    try {
      body = await req.json()
    } catch {
      body = null
    }
    const result = await addComment(auth.principal, id, body)
    return NextResponse.json(result.body, { status: result.status })
  } catch (error) {
    console.error('Error creating comment:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
