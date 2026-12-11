import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { authJson, authenticateAdmin } from '@/lib/api-auth'
import { assertKeyManager, createApiKeyRecord, listApiKeys } from '@/lib/api-key-admin'

export async function GET(req: NextRequest) {
  try {
    const auth = await authenticateAdmin(req)
    if (!auth.ok) return authJson(auth)
    const denied = assertKeyManager(auth.principal)
    if (denied) return NextResponse.json(denied.body, { status: denied.status })

    const result = await listApiKeys()
    return NextResponse.json(result.body, { status: result.status })
  } catch (error) {
    console.error('Error listing API keys:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = await authenticateAdmin(req)
    if (!auth.ok) return authJson(auth)
    const denied = assertKeyManager(auth.principal)
    if (denied) return NextResponse.json(denied.body, { status: denied.status })

    let body: unknown
    try {
      body = await req.json()
    } catch {
      return NextResponse.json({ error: 'Invalid input', message: 'Request body must be JSON' }, { status: 400 })
    }

    const result = await createApiKeyRecord(body)
    return NextResponse.json(result.body, { status: result.status })
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: 'Invalid input', details: error.issues }, { status: 400 })
    }
    console.error('Error creating API key:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
