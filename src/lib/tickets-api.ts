import { z } from 'zod'
import { Prisma, Role, TicketCategory, TicketPriority, TicketStatus } from '@/generated/prisma/client'
import { prisma } from './prisma'
import type { Principal } from './api-auth'
import {
  buildTicketWhere,
  canAccessTicket,
  canManageTicket,
  forbiddenCreateFields,
  forbiddenUpdateFields,
  parseTicketListParams,
  resolutionFields,
  ticketChangeFlags,
} from './ticket-access'
import {
  collectCommentRecipients,
  collectCreateWatcherRecipients,
  collectWatcherUpdateRecipients,
} from './notifications'
import {
  sendNewCommentEmail,
  sendNewTicketNotificationToAdmins,
  sendTicketAssignedEmail,
  sendTicketCreatedEmail,
  sendTicketStatusUpdateEmail,
  sendTicketUpdatedEmail,
  sendWatcherAddedEmail,
} from './email'
import { emitToTicket, emitToTicketAudience, revokeTicketSocket, SocketEvents } from './socketio-server'
import { canWatchTicketRealtime } from './socket-access'

export type ApiResult = { status: number; body: unknown }

const userSelect = {
  id: true,
  name: true,
  email: true,
  role: true,
  department: true,
  isApiOnly: true,
  notifyByEmail: true,
} as const

const listInclude = {
  createdBy: { select: userSelect },
  assignedTo: { select: userSelect },
  resolvedBy: { select: userSelect },
  watchers: {
    include: { user: { select: userSelect } },
    orderBy: { createdAt: 'asc' as const },
  },
  _count: { select: { comments: true, attachments: true, watchers: true } },
}

const detailInclude = {
  ...listInclude,
  comments: {
    include: { user: { select: userSelect } },
    orderBy: { createdAt: 'asc' as const },
  },
  attachments: {
    include: {
      uploadedBy: {
        select: { id: true, name: true, email: true, role: true, isApiOnly: true },
      },
    },
    orderBy: { createdAt: 'desc' as const },
  },
  scheduleRun: {
    select: {
      id: true,
      scheduleId: true,
      scheduledFor: true,
      schedule: { select: { id: true, title: true } },
    },
  },
}

const createTicketSchema = z.object({
  title: z.string().min(5).max(200),
  description: z.string().min(10),
  category: z.nativeEnum(TicketCategory).optional(),
  priority: z.nativeEnum(TicketPriority).optional(),
  assignedToId: z.string().min(1).nullable().optional(),
  watcherIds: z.array(z.string().min(1)).max(50).optional(),
  watcherEmails: z.array(z.string().email()).max(50).optional(),
  source: z.string().max(120).optional(),
  externalRef: z.string().max(200).optional(),
  metadata: z.record(z.string(), z.unknown()).optional(),
})

const updateTicketSchema = z.object({
  title: z.string().min(5).max(200).optional(),
  description: z.string().min(10).optional(),
  status: z.nativeEnum(TicketStatus).optional(),
  priority: z.nativeEnum(TicketPriority).optional(),
  assignedToId: z.string().min(1).nullable().optional(),
  resolutionNote: z.string().max(10000).nullable().optional(),
  source: z.string().max(120).nullable().optional(),
  externalRef: z.string().max(200).nullable().optional(),
  metadata: z.record(z.string(), z.unknown()).nullable().optional(),
})

const commentSchema = z.object({
  content: z.string().min(1),
  isInternal: z.boolean().optional(),
})

const watcherSchema = z
  .object({
    userId: z.string().min(1).optional(),
    email: z.string().email().optional(),
    userIds: z.array(z.string().min(1)).max(50).optional(),
    emails: z.array(z.string().email()).max(50).optional(),
  })
  .refine(
    (value) =>
      Boolean(value.userId || value.email || value.userIds?.length || value.emails?.length),
    { message: 'Provide userId, email, userIds, or emails' }
  )

type PublicUser = {
  id: string
  name: string
  email: string
  role: Role
  department: string | null
  isApiOnly: boolean
}

function publicUser(user: {
  id: string
  name: string
  email: string
  role: Role
  department?: string | null
  isApiOnly?: boolean
} | null | undefined): PublicUser | null {
  if (!user) return null
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    department: user.department ?? null,
    isApiOnly: Boolean(user.isApiOnly),
  }
}

function serializeTicket(ticket: any, principal: Principal, includeThread: boolean, showInternal = principal.role === Role.ADMIN) {
  const watchers = (ticket.watchers ?? [])
    .map((watcher: { user: Parameters<typeof publicUser>[0] }) => publicUser(watcher.user))
    .filter(Boolean)

  const body: Record<string, unknown> = {
    id: ticket.id,
    title: ticket.title,
    description: ticket.description,
    status: ticket.status,
    priority: ticket.priority,
    category: ticket.category,
    source: ticket.source ?? null,
    externalRef: ticket.externalRef ?? null,
    metadata: ticket.metadata ?? null,
    resolutionNote: ticket.resolutionNote ?? null,
    createdAt: ticket.createdAt,
    updatedAt: ticket.updatedAt,
    resolvedAt: ticket.resolvedAt ?? null,
    createdById: ticket.createdById,
    assignedToId: ticket.assignedToId ?? null,
    resolvedById: ticket.resolvedById ?? null,
    createdBy: publicUser(ticket.createdBy),
    assignedTo: publicUser(ticket.assignedTo),
    resolvedBy: publicUser(ticket.resolvedBy),
    watchers,
  }

  if (ticket._count) body._count = ticket._count
  if (includeThread) {
    const comments = (ticket.comments ?? []).filter(
      (comment: { isInternal: boolean }) => showInternal || !comment.isInternal
    )
    body.comments = comments.map((comment: any) => ({
      id: comment.id,
      content: comment.content,
      isInternal: comment.isInternal,
      ticketId: comment.ticketId,
      userId: comment.userId,
      createdAt: comment.createdAt,
      user: publicUser(comment.user),
    }))
    body.attachments = (ticket.attachments ?? []).map((attachment: any) => ({
      id: attachment.id,
      fileName: attachment.fileName,
      filePath: attachment.filePath,
      fileSize: attachment.fileSize,
      mimeType: attachment.mimeType,
      ticketId: attachment.ticketId,
      uploadedById: attachment.uploadedById,
      createdAt: attachment.createdAt,
      uploadedBy: publicUser(attachment.uploadedBy),
    }))
    body.scheduleRun = ticket.scheduleRun ?? null
  }

  return body
}

function invalid(error: unknown): ApiResult | null {
  if (error instanceof z.ZodError) {
    return { status: 400, body: { error: 'Invalid input', details: error.issues } }
  }
  return null
}

async function findUserByEmail(email: string) {
  return prisma.user.findFirst({
    where: {
      email: { equals: email, mode: 'insensitive' },
      isActive: true,
      isSystem: false,
    },
    select: { id: true },
  })
}

async function resolvePeople(ids: string[], emails: string[]) {
  const uniqueIds = [...new Set(ids)]
  const uniqueEmails = [...new Set(emails.map((email) => email.trim().toLowerCase()))]
  if (!uniqueIds.length && !uniqueEmails.length) {
    return { users: [] as { id: string; email: string }[], missingIds: [] as string[], missingEmails: [] as string[] }
  }

  const or: Prisma.UserWhereInput[] = [
    ...uniqueIds.map((id) => ({ id })),
    ...uniqueEmails.map((email) => ({ email: { equals: email, mode: 'insensitive' as const } })),
  ]
  const users = await prisma.user.findMany({
    where: { isActive: true, isSystem: false, OR: or },
    select: { id: true, email: true, name: true, role: true, isApiOnly: true, notifyByEmail: true },
  })

  const foundIds = new Set(users.map((user) => user.id))
  const foundEmails = new Set(users.map((user) => user.email.toLowerCase()))
  return {
    users,
    missingIds: uniqueIds.filter((id) => !foundIds.has(id)),
    missingEmails: uniqueEmails.filter((email) => !foundEmails.has(email)),
  }
}

export async function listTickets(principal: Principal, searchParams: URLSearchParams): Promise<ApiResult> {
  const parsed = parseTicketListParams(searchParams)
  if (!parsed.ok) return { status: 400, body: { error: 'Invalid input', message: parsed.error } }

  const list = parsed.value
  if (list.assigneeEmail) {
    const user = await findUserByEmail(list.assigneeEmail)
    if (!user) return emptyPage(list)
    list.assigneeId = user.id
  }
  if (list.requesterEmail) {
    const user = await findUserByEmail(list.requesterEmail)
    if (!user) return emptyPage(list)
    list.requesterId = user.id
  }
  if (list.watcherEmail) {
    const user = await findUserByEmail(list.watcherEmail)
    if (!user) return emptyPage(list)
    list.watcherId = user.id
  }

  const where = buildTicketWhere(principal, list, {
    assigneeId: list.assigneeId,
    requesterId: list.requesterId,
    watcherId: list.watcherId,
  })

  const [tickets, total] = await Promise.all([
    prisma.ticket.findMany({
      where,
      include: listInclude,
      orderBy: { createdAt: 'desc' },
      skip: list.offset,
      take: list.limit,
    }),
    prisma.ticket.count({ where }),
  ])

  return {
    status: 200,
    body: {
      tickets: tickets.map((ticket) => serializeTicket(ticket, principal, false)),
      pagination: { total, limit: list.limit, offset: list.offset, page: list.page },
    },
  }
}

function emptyPage(list: { limit: number; offset: number; page: number }): ApiResult {
  return {
    status: 200,
    body: {
      tickets: [],
      pagination: { total: 0, limit: list.limit, offset: list.offset, page: list.page },
    },
  }
}

export async function createTicket(principal: Principal, raw: unknown): Promise<ApiResult> {
  try {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      return { status: 400, body: { error: 'Invalid input', message: 'Request body must be a JSON object' } }
    }
    const forbidden = forbiddenCreateFields(principal.role, raw as Record<string, unknown>)
    if (forbidden.length) {
      return {
        status: 403,
        body: { error: 'Forbidden', message: `Only admins can set ${forbidden.join(', ')}` },
      }
    }

    const data = createTicketSchema.parse(raw)
    let assignedToId: string | null = null
    if (principal.role === Role.ADMIN && data.assignedToId) {
      const assignee = await prisma.user.findFirst({
        where: { id: data.assignedToId, isActive: true, isSystem: false },
        select: { id: true },
      })
      if (!assignee) return { status: 400, body: { error: 'Invalid input', message: 'Assignee was not found' } }
      assignedToId = assignee.id
    }

    const resolved = await resolvePeople(data.watcherIds ?? [], data.watcherEmails ?? [])
    if (resolved.missingIds.length || resolved.missingEmails.length) {
      return {
        status: 400,
        body: {
          error: 'Invalid input',
          message: 'One or more watchers were not found',
          missingIds: resolved.missingIds,
          missingEmails: resolved.missingEmails,
        },
      }
    }

    const ticket = await prisma.ticket.create({
      data: {
        title: data.title,
        description: data.description,
        category: data.category ?? TicketCategory.OTHER,
        priority: data.priority ?? TicketPriority.MEDIUM,
        status: TicketStatus.OPEN,
        createdById: principal.id,
        assignedToId,
        source: data.source,
        externalRef: data.externalRef,
        metadata: data.metadata as Prisma.InputJsonValue | undefined,
        watchers: resolved.users.length
          ? { create: resolved.users.map((user) => ({ userId: user.id })) }
          : undefined,
      },
      include: detailInclude,
    })

    const serialized = serializeTicket(ticket, principal, true)
    const creator = ticket.createdBy
    await sendTicketCreatedEmail(serialized as any, creator as any)
    const admins = await prisma.user.findMany({
      where: { role: Role.ADMIN, isActive: true, isSystem: false },
    })
    await sendNewTicketNotificationToAdmins(serialized as any, creator as any, admins as any)
    if (assignedToId && ticket.assignedTo) {
      await sendTicketAssignedEmail(serialized as any, ticket.assignedTo as any)
    }
    const watcherRecipients = collectCreateWatcherRecipients({
      creatorId: principal.id,
      admins,
      watchers: ticket.watchers.map((watcher) => watcher.user),
    })
    for (const watcher of watcherRecipients) {
      await sendWatcherAddedEmail(serialized as any, watcher as any)
    }

    emitToTicketAudience(ticket, SocketEvents.TICKET_CREATED, serializeTicket(ticket, principal, true, false))
    return { status: 201, body: serialized }
  } catch (error) {
    const parsed = invalid(error)
    if (parsed) return parsed
    throw error
  }
}

async function loadTicket(id: string) {
  return prisma.ticket.findUnique({ where: { id }, include: detailInclude })
}

export async function getTicket(principal: Principal, id: string): Promise<ApiResult> {
  const ticket = await loadTicket(id)
  if (!ticket) return { status: 404, body: { error: 'Ticket not found' } }
  if (!canAccessTicket(principal, ticket)) return { status: 403, body: { error: 'Forbidden' } }
  return { status: 200, body: serializeTicket(ticket, principal, true) }
}

export async function updateTicket(principal: Principal, id: string, raw: unknown): Promise<ApiResult> {
  try {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      return { status: 400, body: { error: 'Invalid input', message: 'Request body must be a JSON object' } }
    }
    const forbidden = forbiddenUpdateFields(principal.role, raw as Record<string, unknown>)
    if (forbidden.length) {
      return {
        status: 403,
        body: { error: 'Forbidden', message: `Only admins can set ${forbidden.join(', ')}` },
      }
    }

    const existing = await loadTicket(id)
    if (!existing) return { status: 404, body: { error: 'Ticket not found' } }
    if (!canManageTicket(principal, existing)) return { status: 403, body: { error: 'Forbidden' } }

    const data = updateTicketSchema.parse(raw)
    if (data.assignedToId) {
      const assignee = await prisma.user.findFirst({
        where: { id: data.assignedToId, isActive: true, isSystem: false },
        select: { id: true },
      })
      if (!assignee) return { status: 400, body: { error: 'Invalid input', message: 'Assignee was not found' } }
    }

    const resolution = resolutionFields(existing, data.status, principal.id, new Date())
    const updated = await prisma.ticket.update({
      where: { id },
      data: {
        ...(data.title !== undefined ? { title: data.title } : {}),
        ...(data.description !== undefined ? { description: data.description } : {}),
        ...(data.status !== undefined ? { status: data.status } : {}),
        ...(data.priority !== undefined ? { priority: data.priority } : {}),
        ...(data.assignedToId !== undefined ? { assignedToId: data.assignedToId } : {}),
        ...(data.resolutionNote !== undefined ? { resolutionNote: data.resolutionNote } : {}),
        ...(data.source !== undefined ? { source: data.source } : {}),
        ...(data.externalRef !== undefined ? { externalRef: data.externalRef } : {}),
        ...(data.metadata !== undefined
          ? { metadata: data.metadata === null ? Prisma.JsonNull : (data.metadata as Prisma.InputJsonValue) }
          : {}),
        ...resolution,
      },
      include: detailInclude,
    })

    const serialized = serializeTicket(updated, principal, true)
    const broadcast = serializeTicket(updated, principal, true, false)
    const changes = ticketChangeFlags(existing, data)
    if (changes.statusChanged && data.status) {
      await sendTicketStatusUpdateEmail(serialized as any, updated.createdBy as any, existing.status, data.status)
      if (updated.assignedTo && updated.assignedTo.id !== updated.createdBy.id) {
        await sendTicketStatusUpdateEmail(serialized as any, updated.assignedTo as any, existing.status, data.status)
      }
    } else if (changes.contentChanged) {
      await sendTicketUpdatedEmail(serialized as any, updated.createdBy as any, principal.name)
      if (updated.assignedTo && updated.assignedTo.id !== updated.createdBy.id) {
        await sendTicketUpdatedEmail(serialized as any, updated.assignedTo as any, principal.name)
      }
    }

    if (changes.assigneeChanged && updated.assignedTo) {
      await sendTicketAssignedEmail(serialized as any, updated.assignedTo as any)
    }

    if (
      existing.assignedToId &&
      existing.assignedToId !== updated.assignedToId &&
      !canWatchTicketRealtime(
        { id: existing.assignedToId, role: existing.assignedTo?.role ?? 'USER' },
        {
          createdById: updated.createdById,
          assignedToId: updated.assignedToId,
          watcherIds: updated.watchers.map((watcher) => watcher.userId),
        }
      )
    ) {
      revokeTicketSocket(existing.assignedToId, id)
    }

    if (changes.notifyWatchers) {
      const watcherRecipients = collectWatcherUpdateRecipients({
        actorId: principal.id,
        createdById: updated.createdById,
        assignedToId: updated.assignedToId,
        watchers: updated.watchers.map((watcher) => watcher.user),
      })
      for (const watcher of watcherRecipients) {
        if (changes.statusChanged && data.status) {
          await sendTicketStatusUpdateEmail(serialized as any, watcher as any, existing.status, data.status)
        } else {
          await sendTicketUpdatedEmail(serialized as any, watcher as any, principal.name)
        }
      }
    }

    emitToTicketAudience(updated, SocketEvents.TICKET_UPDATED, broadcast)
    return { status: 200, body: serialized }
  } catch (error) {
    const parsed = invalid(error)
    if (parsed) return parsed
    throw error
  }
}

export async function deleteTicket(id: string): Promise<ApiResult> {
  const ticket = await prisma.ticket.findUnique({
    where: { id },
    include: { watchers: { select: { userId: true } } },
  })
  if (!ticket) return { status: 404, body: { error: 'Ticket not found' } }

  await prisma.ticket.delete({ where: { id } })
  emitToTicketAudience(ticket, SocketEvents.TICKET_DELETED, { id })
  return { status: 200, body: { success: true } }
}

export async function addComment(principal: Principal, id: string, raw: unknown): Promise<ApiResult> {
  try {
    const ticket = await loadTicket(id)
    if (!ticket) return { status: 404, body: { error: 'Ticket not found' } }
    if (!canAccessTicket(principal, ticket)) return { status: 403, body: { error: 'Forbidden' } }

    const data = commentSchema.parse(raw)
    const isInternal = principal.role === Role.ADMIN && Boolean(data.isInternal)
    const comment = await prisma.comment.create({
      data: { content: data.content, isInternal, ticketId: id, userId: principal.id },
      include: { user: { select: userSelect } },
    })

    const recipients = collectCommentRecipients({
      actorId: principal.id,
      isInternal,
      createdBy: ticket.createdBy,
      assignedTo: ticket.assignedTo,
      watchers: ticket.watchers.map((watcher) => watcher.user),
    })
    const serializedTicket = serializeTicket(ticket, principal, false)
    for (const recipient of recipients) {
      await sendNewCommentEmail(serializedTicket as any, comment as any, recipient as any, principal as any)
    }

    const payload = {
      id: comment.id,
      content: comment.content,
      isInternal: comment.isInternal,
      ticketId: comment.ticketId,
      userId: comment.userId,
      createdAt: comment.createdAt,
      user: publicUser(comment.user),
    }
    emitToTicket(
      id,
      SocketEvents.COMMENT_ADDED,
      isInternal ? { ticketId: id, isInternal: true } : payload
    )
    return { status: 201, body: payload }
  } catch (error) {
    const parsed = invalid(error)
    if (parsed) return parsed
    throw error
  }
}

export async function listWatchers(principal: Principal, id: string): Promise<ApiResult> {
  const ticket = await getTicket(principal, id)
  if (ticket.status !== 200) return ticket
  return { status: 200, body: { watchers: (ticket.body as { watchers: unknown }).watchers } }
}

export async function addWatchers(principal: Principal, id: string, raw: unknown): Promise<ApiResult> {
  try {
    const ticket = await loadTicket(id)
    if (!ticket) return { status: 404, body: { error: 'Ticket not found' } }
    if (!canAccessTicket(principal, ticket)) return { status: 403, body: { error: 'Forbidden' } }
    if (!canManageTicket(principal, ticket)) return { status: 403, body: { error: 'Forbidden' } }

    const data = watcherSchema.parse(raw)
    const resolved = await resolvePeople(
      [...(data.userIds ?? []), ...(data.userId ? [data.userId] : [])],
      [...(data.emails ?? []), ...(data.email ? [data.email] : [])]
    )
    if (resolved.missingIds.length || resolved.missingEmails.length) {
      return {
        status: 400,
        body: {
          error: 'Invalid input',
          message: 'One or more watchers were not found',
          missingIds: resolved.missingIds,
          missingEmails: resolved.missingEmails,
        },
      }
    }

    const existing = new Set(ticket.watchers.map((watcher) => watcher.userId))
    const toAdd = resolved.users.filter((user) => !existing.has(user.id))
    if (toAdd.length) {
      await prisma.ticketWatcher.createMany({
        data: toAdd.map((user) => ({ ticketId: id, userId: user.id })),
        skipDuplicates: true,
      })
    }

    const fresh = await loadTicket(id)
    if (!fresh) return { status: 500, body: { error: 'Internal server error' } }
    const serialized = serializeTicket(fresh, principal, true)
    const addedIds = new Set(toAdd.map((user) => user.id))
    const recipients = collectCreateWatcherRecipients({
      creatorId: principal.id,
      admins: [],
      watchers: (fresh?.watchers ?? []).map((watcher) => watcher.user).filter((user) => addedIds.has(user.id)),
    })
    for (const watcher of recipients) {
      await sendWatcherAddedEmail(serialized as any, watcher as any)
    }
    emitToTicketAudience(fresh, SocketEvents.TICKET_UPDATED, serializeTicket(fresh, principal, true, false))
    return { status: 201, body: { watchers: serialized.watchers } }
  } catch (error) {
    const parsed = invalid(error)
    if (parsed) return parsed
    throw error
  }
}

export async function removeWatcher(principal: Principal, id: string, userId: string): Promise<ApiResult> {
  const ticket = await loadTicket(id)
  if (!ticket) return { status: 404, body: { error: 'Ticket not found' } }
  if (!canAccessTicket(principal, ticket)) return { status: 403, body: { error: 'Forbidden' } }
  const removingSelf = userId === principal.id
  if (!removingSelf && !canManageTicket(principal, ticket)) {
    return { status: 403, body: { error: 'Forbidden' } }
  }

  const removed = ticket.watchers.find((watcher) => watcher.userId === userId)
  await prisma.ticketWatcher.deleteMany({ where: { ticketId: id, userId } })
  const fresh = await loadTicket(id)
  if (!fresh) return { status: 500, body: { error: 'Internal server error' } }
  if (
    removed &&
    !canWatchTicketRealtime(
      { id: userId, role: removed.user.role },
      {
        createdById: fresh.createdById,
        assignedToId: fresh.assignedToId,
        watcherIds: fresh.watchers.map((watcher) => watcher.userId),
      }
    )
  ) {
    revokeTicketSocket(userId, id)
  }
  const serialized = serializeTicket(fresh, principal, true)
  emitToTicketAudience(fresh, SocketEvents.TICKET_UPDATED, serializeTicket(fresh, principal, true, false))
  return { status: 200, body: { watchers: serialized.watchers } }
}

export async function assertTicketAttachmentAccess(principal: Principal, id: string): Promise<ApiResult | null> {
  const ticket = await prisma.ticket.findUnique({
    where: { id },
    include: { watchers: { select: { userId: true } } },
  })
  if (!ticket) return { status: 404, body: { error: 'Ticket not found' } }
  if (!canAccessTicket(principal, ticket)) return { status: 403, body: { error: 'Forbidden' } }
  return null
}
