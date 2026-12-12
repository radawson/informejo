jest.mock('@/lib/prisma', () => ({
  prisma: {
    user: { findMany: jest.fn(), findFirst: jest.fn() },
    ticket: {
      create: jest.fn(),
      findUnique: jest.fn(),
      findMany: jest.fn(),
      count: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
    },
    comment: { create: jest.fn() },
    ticketWatcher: { createMany: jest.fn(), deleteMany: jest.fn() },
  },
}))

jest.mock('@/lib/email', () => ({
  sendTicketCreatedEmail: jest.fn(),
  sendNewTicketNotificationToAdmins: jest.fn(),
  sendTicketAssignedEmail: jest.fn(),
  sendTicketStatusUpdateEmail: jest.fn(),
  sendTicketUpdatedEmail: jest.fn(),
  sendWatcherAddedEmail: jest.fn(),
  sendNewCommentEmail: jest.fn(),
}))

jest.mock('@/lib/socketio-server', () => ({
  emitToAll: jest.fn(),
  emitToTicket: jest.fn(),
  emitToTicketAudience: jest.fn(),
  revokeTicketSocket: jest.fn(),
  SocketEvents: {
    TICKET_CREATED: 'ticket:created',
    TICKET_UPDATED: 'ticket:updated',
    TICKET_DELETED: 'ticket:deleted',
    COMMENT_ADDED: 'comment:added',
  },
}))

import { Role } from '@/generated/prisma/client'
import { prisma } from './prisma'
import { sendNewCommentEmail, sendTicketStatusUpdateEmail, sendTicketUpdatedEmail, sendWatcherAddedEmail } from './email'
import { emitToTicket, emitToTicketAudience } from './socketio-server'
import type { Principal } from './api-auth'
import { addComment, createTicket, getTicket, updateTicket } from './tickets-api'

const findMany = prisma.user.findMany as jest.Mock
const create = prisma.ticket.create as jest.Mock
const findUnique = prisma.ticket.findUnique as jest.Mock
const update = prisma.ticket.update as jest.Mock
const createComment = prisma.comment.create as jest.Mock

type Person = {
  id: string
  email: string
  name: string
  role: Role
  department: null
  isApiOnly: boolean
  notifyByEmail: boolean
}

const creator: Person = {
  id: 'user-1',
  email: 'requester@techopsgroup.com',
  name: 'Requester',
  role: Role.USER,
  department: null,
  isApiOnly: false,
  notifyByEmail: true,
}
const watcher: Person = {
  id: 'ops-1',
  email: 'ops@techopsgroup.com',
  name: 'Ops',
  role: Role.USER,
  department: null,
  isApiOnly: false,
  notifyByEmail: true,
}
const apiOnlyWatcher: Person = {
  id: 'bot-2',
  email: 'bot@informejo.local',
  name: 'Bot',
  role: Role.ADMIN,
  department: null,
  isApiOnly: true,
  notifyByEmail: false,
}
const people: Record<string, Person> = {
  [creator.id]: creator,
  [watcher.id]: watcher,
  [apiOnlyWatcher.id]: apiOnlyWatcher,
}

function principal(user: Person, role = user.role): Principal {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    role,
    department: null,
    isKeycloakUser: false,
    isApiOnly: user.isApiOnly,
    isActive: true,
    scopes: null,
    authMethod: 'api-key',
  }
}

function ticketFrom(data: Record<string, unknown>, extra: Record<string, unknown> = {}) {
  const watcherCreates = ((data.watchers as { create?: { userId: string }[] } | undefined)?.create) ?? []
  return {
    id: 'ticket-1',
    title: data.title,
    description: data.description,
    status: data.status ?? 'OPEN',
    priority: data.priority ?? 'MEDIUM',
    category: data.category ?? 'OTHER',
    source: data.source ?? null,
    externalRef: data.externalRef ?? null,
    metadata: data.metadata ?? null,
    resolutionNote: data.resolutionNote ?? null,
    createdAt: new Date('2026-12-11T00:00:00Z'),
    updatedAt: new Date('2026-12-11T00:00:00Z'),
    resolvedAt: data.resolvedAt ?? null,
    createdById: data.createdById,
    assignedToId: data.assignedToId ?? null,
    resolvedById: data.resolvedById ?? null,
    createdBy: creator,
    assignedTo: null,
    resolvedBy: data.resolvedById ? people[String(data.resolvedById)] : null,
    watchers: watcherCreates.map((item) => ({ userId: item.userId, user: people[item.userId] })),
    comments: [],
    attachments: [],
    scheduleRun: null,
    _count: { comments: 0, attachments: 0, watchers: watcherCreates.length },
    ...extra,
  }
}

let stored: ReturnType<typeof ticketFrom> | null = null

beforeEach(() => {
  stored = null
  jest.clearAllMocks()
  findMany.mockImplementation(async ({ where }: { where: { role?: string; OR?: unknown[] } }) => {
    if (where?.role === 'ADMIN') return [apiOnlyWatcher]
    if (where?.OR) return [watcher, apiOnlyWatcher]
    return []
  })
  create.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => {
    stored = ticketFrom(data)
    return stored
  })
  findUnique.mockImplementation(async () => stored)
  update.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => {
    const previousComments = stored?.comments ?? []
    stored = ticketFrom({ ...stored, ...data, watchers: undefined }, {
      watchers: stored?.watchers ?? [],
      comments: previousComments,
      resolvedBy: data.resolvedById ? people[String(data.resolvedById)] ?? null : stored?.resolvedBy ?? null,
      _count: stored?._count,
    })
    return stored
  })
  createComment.mockImplementation(async ({ data }: { data: { content: string; isInternal: boolean } }) => ({
    id: 'comment-1',
    ...data,
    ticketId: 'ticket-1',
    userId: data && 'userId' in data ? (data as { userId: string }).userId : 'admin-1',
    createdAt: new Date(),
    user: { id: 'admin-1', name: 'Admin', email: 'admin@techopsgroup.com', role: Role.ADMIN, isApiOnly: true },
  }))
})

it('creates, comments, and resolves a ticket while notifying only deliverable watchers', async () => {
  const admin = principal(
    { ...creator, id: 'admin-1', email: 'admin@techopsgroup.com', name: 'Admin', isApiOnly: true, role: Role.ADMIN },
    Role.ADMIN
  )

  const created = await createTicket(admin, {
    title: 'VPN is down',
    description: 'The office VPN stopped accepting connections.',
    priority: 'HIGH',
    category: 'NETWORK',
    watcherIds: [watcher.id, apiOnlyWatcher.id],
    externalRef: 'TOG-42',
    source: 'tog-network-bot',
  })
  expect(created.status).toBe(201)
  const createdBody = created.body as { watchers: { id: string }[]; externalRef: string }
  expect(createdBody.externalRef).toBe('TOG-42')
  expect(createdBody.watchers.map((item) => item.id).sort()).toEqual([apiOnlyWatcher.id, watcher.id].sort())
  expect(sendWatcherAddedEmail).toHaveBeenCalledTimes(1)
  expect(sendWatcherAddedEmail).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ id: watcher.id }))

  const hidden = await getTicket(principal({ ...creator, id: 'stranger', email: 's@techopsgroup.com' }), 'ticket-1')
  expect(hidden.status).toBe(403)
  const visible = await getTicket(principal(watcher), 'ticket-1')
  expect(visible.status).toBe(200)

  const forbidden = await updateTicket(principal(watcher), 'ticket-1', { status: 'RESOLVED' })
  expect(forbidden.status).toBe(403)

  const comment = await addComment(admin, 'ticket-1', { content: 'Looking now', isInternal: false })
  expect(comment.status).toBe(201)
  const commentRecipients = (sendNewCommentEmail as jest.Mock).mock.calls.map((call) => call[2].id)
  expect(commentRecipients).toEqual(expect.arrayContaining([creator.id, watcher.id]))
  expect(commentRecipients).not.toContain(apiOnlyWatcher.id)
  expect(commentRecipients).not.toContain(admin.id)

  const resolved = await updateTicket(admin, 'ticket-1', {
    status: 'RESOLVED',
    resolutionNote: 'Restarted the VPN gateway.',
  })
  expect(resolved.status).toBe(200)
  const body = resolved.body as { status: string; resolutionNote: string; resolvedAt: string; resolvedById: string }
  expect(body.status).toBe('RESOLVED')
  expect(body.resolutionNote).toBe('Restarted the VPN gateway.')
  expect(body.resolvedById).toBe(admin.id)
  expect(body.resolvedAt).toBeTruthy()
  const statusRecipients = (sendTicketStatusUpdateEmail as jest.Mock).mock.calls.map((call) => call[1].id)
  expect(statusRecipients).toEqual(expect.arrayContaining([creator.id, watcher.id]))
  expect(statusRecipients).not.toContain(apiOnlyWatcher.id)
  expect(statusRecipients.filter((id) => id === creator.id)).toHaveLength(1)
})

it('skips watcher mail for metadata-only updates and keeps internal notes off the socket', async () => {
  const admin = principal(
    { ...creator, id: 'admin-1', email: 'admin@techopsgroup.com', name: 'Admin', isApiOnly: true, role: Role.ADMIN },
    Role.ADMIN
  )
  await createTicket(admin, {
    title: 'VPN is down',
    description: 'The office VPN stopped accepting connections.',
    watcherIds: [watcher.id],
  })
  jest.clearAllMocks()

  const quiet = await updateTicket(admin, 'ticket-1', { metadata: { sync: true }, title: 'VPN is down' })
  expect(quiet.status).toBe(200)
  expect(sendTicketUpdatedEmail).not.toHaveBeenCalled()
  expect(sendTicketStatusUpdateEmail).not.toHaveBeenCalled()

  jest.clearAllMocks()
  ;(stored as { comments: unknown[] }).comments = [
    {
      id: 'c-public',
      content: 'public',
      isInternal: false,
      ticketId: 'ticket-1',
      userId: 'admin-1',
      createdAt: new Date('2026-12-11T01:00:00Z'),
      user: creator,
    },
    {
      id: 'c-secret',
      content: 'secret note',
      isInternal: true,
      ticketId: 'ticket-1',
      userId: 'admin-1',
      createdAt: new Date('2026-12-11T01:01:00Z'),
      user: creator,
    },
  ]
  const renamed = await updateTicket(admin, 'ticket-1', { title: 'VPN is still down' })
  expect(renamed.status).toBe(200)
  const httpComments = (renamed.body as { comments: { id: string }[] }).comments.map((comment) => comment.id)
  expect(httpComments).toEqual(expect.arrayContaining(['c-secret', 'c-public']))
  const broadcast = (emitToTicketAudience as jest.Mock).mock.calls.find((call) => call[1] === 'ticket:updated')?.[2]
  expect(broadcast.comments.map((comment: { id: string }) => comment.id)).toEqual(['c-public'])
  expect(JSON.stringify(broadcast)).not.toContain('secret note')
  expect(emitToTicketAudience).toHaveBeenCalledWith(
    expect.objectContaining({ id: 'ticket-1' }),
    'ticket:updated',
    broadcast
  )

  const internal = await addComment(admin, 'ticket-1', { content: 'secret note', isInternal: true })
  expect(internal.status).toBe(201)
  expect(internal.body).toEqual(expect.objectContaining({ content: 'secret note', isInternal: true }))
  expect(emitToTicket).toHaveBeenCalledWith('ticket-1', 'comment:added', { ticketId: 'ticket-1', isInternal: true })
})
