import { NextRequest, NextResponse } from 'next/server'
import { authJson, authenticateRequest, requireScope } from '@/lib/api-auth'
import { addWatchers, listWatchers, removeWatcher } from '@/lib/tickets-api'

type RouteContext = { params: Promise<{ id: string }> }

export async function GET(req: NextRequest, { params }: RouteContext) {
  try {
    const auth = await authenticateRequest(req)
    if (!auth.ok) return authJson(auth)
    const scope = requireScope(auth.principal, 'tickets:read')
    if (scope) return authJson(scope)

    const { id } = await params
    const result = await listWatchers(auth.principal, id)
    return NextResponse.json(result.body, { status: result.status })
  } catch (error) {
    console.error('Error listing watchers:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

export async function POST(req: NextRequest, { params }: RouteContext) {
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
    const result = await addWatchers(auth.principal, id, body)
    return NextResponse.json(result.body, { status: result.status })
  } catch (error) {
    console.error('Error adding watchers:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

export async function DELETE(req: NextRequest, { params }: RouteContext) {
  try {
    const auth = await authenticateRequest(req)
    if (!auth.ok) return authJson(auth)
    const scope = requireScope(auth.principal, 'tickets:write')
    if (scope) return authJson(scope)

    const { id } = await params
    const userId = req.nextUrl.searchParams.get('userId')
    if (!userId) {
      return NextResponse.json({ error: 'Invalid input', message: 'userId is required' }, { status: 400 })
    }
    const result = await removeWatcher(auth.principal, id, userId)
    return NextResponse.json(result.body, { status: result.status })
  } catch (error) {
    console.error('Error removing watcher:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
