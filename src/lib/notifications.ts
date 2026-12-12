const NON_DELIVERABLE_DOMAIN =
  /(^localhost$|\.local$|\.invalid$|\.localhost$|^example\.(com|org|net)$)/i

export type NotifyUser = {
  id: string
  email?: string | null
  name?: string | null
  role?: string | null
  isApiOnly?: boolean | null
  notifyByEmail?: boolean | null
}

export function shouldEmailUser(user: {
  email?: string | null
  isApiOnly?: boolean | null
  notifyByEmail?: boolean | null
}): boolean {
  if (!user.email || !user.email.includes('@')) return false
  const domain = user.email.split('@')[1]?.trim().toLowerCase() ?? ''
  if (!domain || NON_DELIVERABLE_DOMAIN.test(domain)) return false
  if (user.isApiOnly && user.notifyByEmail !== true) return false
  if (user.notifyByEmail === false) return false
  return true
}

function dedupe(candidates: Array<NotifyUser | null | undefined>, excludeIds: string[]): NotifyUser[] {
  const seen = new Set(excludeIds)
  const recipients: NotifyUser[] = []
  for (const candidate of candidates) {
    if (!candidate || seen.has(candidate.id)) continue
    seen.add(candidate.id)
    if (!shouldEmailUser(candidate)) continue
    recipients.push(candidate)
  }
  return recipients
}

export function collectCommentRecipients(input: {
  actorId: string
  isInternal: boolean
  createdBy: NotifyUser | null
  assignedTo: NotifyUser | null
  watchers: NotifyUser[]
}): NotifyUser[] {
  const recipients = dedupe(
    [input.createdBy, input.assignedTo, ...input.watchers],
    [input.actorId]
  )
  if (!input.isInternal) return recipients
  return recipients.filter((recipient) => recipient.role === 'ADMIN')
}

export function collectWatcherUpdateRecipients(input: {
  actorId: string
  createdById?: string | null
  assignedToId?: string | null
  watchers: NotifyUser[]
}): NotifyUser[] {
  const exclude = [input.actorId]
  if (input.createdById) exclude.push(input.createdById)
  if (input.assignedToId) exclude.push(input.assignedToId)
  return dedupe(input.watchers, exclude)
}

export function collectCreateWatcherRecipients(input: {
  creatorId: string
  admins: NotifyUser[]
  watchers: NotifyUser[]
}): NotifyUser[] {
  const emailedAdminIds = input.admins.filter(shouldEmailUser).map((admin) => admin.id)
  return dedupe(input.watchers, [input.creatorId, ...emailedAdminIds])
}
