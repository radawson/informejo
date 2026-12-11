import { NextRequest, NextResponse } from 'next/server'
import { authJson, authenticateRequest, requireScope } from '@/lib/api-auth'
import { createTicket, listTickets } from '@/lib/tickets-api'

// GET /api/tickets - List tickets (filtered by user role)
export async function GET(req: NextRequest) {
  try {
    const auth = await authenticateRequest(req)
    if (!auth.ok) return authJson(auth)
    const scope = requireScope(auth.principal, 'tickets:read')
    if (scope) return authJson(scope)

    const result = await listTickets(auth.principal, req.nextUrl.searchParams)
    return NextResponse.json(result.body, { status: result.status })
  } catch (error) {
    console.error('Error fetching tickets:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

// POST /api/tickets - Create a new ticket
export async function POST(req: NextRequest) {
  try {
    const auth = await authenticateRequest(req)
    if (!auth.ok) return authJson(auth)
    const scope = requireScope(auth.principal, 'tickets:write')
    if (scope) return authJson(scope)

    const body = await readJson(req)
    const result = await createTicket(auth.principal, body)
    return NextResponse.json(result.body, { status: result.status })
  } catch (error) {
    console.error('Error creating ticket:', error)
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
