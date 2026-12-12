import { NextRequest, NextResponse } from 'next/server'
import { authJson, authenticateRequest, requireScope } from '@/lib/api-auth'
import { assertTicketAttachmentAccess } from '@/lib/tickets-api'
import { prisma } from '@/lib/prisma'
import { writeFile, mkdir } from 'fs/promises'
import path from 'path'
import { existsSync } from 'fs'
import { emitToTicket, SocketEvents } from '@/lib/socketio-server'

const MAX_FILE_SIZE = parseInt(process.env.MAX_FILE_SIZE || '10485760') // 10MB

// POST /api/tickets/[id]/attachments - Upload attachment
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
    const access = await assertTicketAttachmentAccess(auth.principal, id)
    if (access) return NextResponse.json(access.body, { status: access.status })

    const formData = await req.formData()
    const file = formData.get('file') as File

    if (!file) {
      return NextResponse.json({ error: 'No file provided' }, { status: 400 })
    }

    if (file.size > MAX_FILE_SIZE) {
      return NextResponse.json(
        { error: `File size exceeds ${MAX_FILE_SIZE / 1024 / 1024}MB limit` },
        { status: 400 }
      )
    }

    // Create upload directory if it doesn't exist
    const ticketDir = path.join(process.cwd(), 'uploads', id)
    if (!existsSync(ticketDir)) {
      await mkdir(ticketDir, { recursive: true })
    }

    // Generate unique filename
    const timestamp = Date.now()
    const sanitizedFileName = file.name.replace(/[^a-zA-Z0-9.-]/g, '_')
    const fileName = `${timestamp}-${sanitizedFileName}`
    const filePath = path.join(ticketDir, fileName)

    // Save file
    const bytes = await file.arrayBuffer()
    const buffer = Buffer.from(bytes)
    await writeFile(filePath, buffer)

    // Create attachment record
    const attachment = await prisma.attachment.create({
      data: {
        fileName: file.name,
        filePath: `/uploads/${id}/${fileName}`,
        fileSize: file.size,
        mimeType: file.type,
        ticketId: id,
        uploadedById: auth.principal.id,
      },
      include: {
        uploadedBy: {
          select: {
            id: true,
            name: true,
            email: true,
          },
        },
      },
    })

    // Emit socket event
    emitToTicket(id, SocketEvents.ATTACHMENT_ADDED, attachment)

    return NextResponse.json(attachment, { status: 201 })
  } catch (error) {
    console.error('Error uploading attachment:', error)
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    )
  }
}

