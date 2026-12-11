import { NextRequest, NextResponse } from 'next/server'
import { authJson, authenticateAdmin } from '@/lib/api-auth'
import { assertKeyManager, revokeApiKey } from '@/lib/api-key-admin'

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
    const permanent = req.nextUrl.searchParams.get('permanent') === 'true'
    const result = await revokeApiKey(id, permanent)
    return NextResponse.json(result.body, { status: result.status })
  } catch (error) {
    console.error('Error revoking API key:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
