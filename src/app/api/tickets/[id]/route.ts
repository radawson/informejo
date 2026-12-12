import { NextRequest, NextResponse } from 'next/server'
import { authJson, authenticateAdmin, authenticateRequest, requireScope } from '@/lib/api-auth'
import { deleteTicket, getTicket, updateTicket } from '@/lib/tickets-api'

type RouteContext = { params: Promise<{ id: string }> }

// GET /api/tickets/[id] - Get single ticket
export async function GET(req: NextRequest, { params }: RouteContext) {
  try {
    const auth = await authenticateRequest(req)
    if (!auth.ok) return authJson(auth)
    const scope = requireScope(auth.principal, 'tickets:read')
    if (scope) return authJson(scope)

    const { id } = await params
    const result = await getTicket(auth.principal, id)
    return NextResponse.json(result.body, { status: result.status })
  } catch (error) {
    console.error('Error fetching ticket:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

// PATCH /api/tickets/[id] - Update ticket
export async function PATCH(req: NextRequest, { params }: RouteContext) {
  try {
    const auth = await authenticateRequest(req)
    if (!auth.ok) return authJson(auth)
    const scope = requireScope(auth.principal, 'tickets:write')
    if (scope) return authJson(scope)

    const { id } = await params
    const body = await readJson(req)
    const result = await updateTicket(auth.principal, id, body)
    return NextResponse.json(result.body, { status: result.status })
  } catch (error) {
    console.error('Error updating ticket:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

// DELETE /api/tickets/[id] - Delete ticket (admin only)
export async function DELETE(req: NextRequest, { params }: RouteContext) {
  try {
    const auth = await authenticateAdmin(req)
    if (!auth.ok) return authJson(auth)
    const scope = requireScope(auth.principal, 'tickets:write')
    if (scope) return authJson(scope)

    const { id } = await params
    const result = await deleteTicket(id)
    return NextResponse.json(result.body, { status: result.status })
  } catch (error) {
    console.error('Error deleting ticket:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

async function readJson(req: NextRequest) {
  try {
    return await req.json()
  } catch {
    return null
  }
}
