import {
  collectCommentRecipients,
  collectCreateWatcherRecipients,
  collectWatcherUpdateRecipients,
  shouldEmailUser,
} from './notifications'

const human = {
  id: 'human',
  email: 'ops@techopsgroup.com',
  name: 'Ops',
  role: 'USER',
  isApiOnly: false,
  notifyByEmail: true,
}
const apiOnly = {
  id: 'bot',
  email: 'bot@techopsgroup.com',
  name: 'Bot',
  role: 'ADMIN',
  isApiOnly: true,
  notifyByEmail: false,
}
const optedInBot = {
  ...apiOnly,
  id: 'opted',
  email: 'alerts@techopsgroup.com',
  notifyByEmail: true,
}
const localBot = {
  ...optedInBot,
  id: 'local',
  email: 'bot@informejo.local',
}

it('skips API-only users unless they opt in with a deliverable email', () => {
  expect(shouldEmailUser(human)).toBe(true)
  expect(shouldEmailUser(apiOnly)).toBe(false)
  expect(shouldEmailUser(optedInBot)).toBe(true)
  expect(shouldEmailUser(localBot)).toBe(false)
  expect(shouldEmailUser({ ...human, notifyByEmail: false })).toBe(false)
})

it('dedupes comment recipients and drops the author, API-only users, and non-admins for internal notes', () => {
  const recipients = collectCommentRecipients({
    actorId: 'human',
    isInternal: false,
    createdBy: human,
    assignedTo: apiOnly,
    watchers: [human, apiOnly, optedInBot],
  })
  expect(recipients.map((user) => user.id)).toEqual(['opted'])

  const internal = collectCommentRecipients({
    actorId: 'admin',
    isInternal: true,
    createdBy: human,
    assignedTo: null,
    watchers: [optedInBot, { ...human, id: 'other', role: 'USER' }],
  })
  expect(internal.map((user) => user.id)).toEqual(['opted'])
})

it('does not notify the requester or assignee a second time as a watcher', () => {
  const recipients = collectWatcherUpdateRecipients({
    actorId: 'admin',
    createdById: human.id,
    assignedToId: 'assignee',
    watchers: [human, { ...human, id: 'assignee' }, optedInBot, apiOnly],
  })
  expect(recipients.map((user) => user.id)).toEqual(['opted'])
})

it('does not send a watcher email to people who already receive the admin create notice', () => {
  const recipients = collectCreateWatcherRecipients({
    creatorId: 'creator',
    admins: [optedInBot, apiOnly],
    watchers: [optedInBot, apiOnly, human],
  })
  expect(recipients.map((user) => user.id)).toEqual(['human'])
})
