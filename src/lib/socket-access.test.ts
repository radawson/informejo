import { canWatchTicketRealtime, ticketAudienceRooms } from './socket-access'

it('limits realtime rooms to admins and people on the ticket', () => {
  expect(
    ticketAudienceRooms({
      id: 'ticket-1',
      createdById: 'owner',
      assignedToId: 'agent',
      watchers: [{ userId: 'ops' }, { userId: 'owner' }],
    }).sort()
  ).toEqual(['admins', 'ticket:ticket-1', 'user:agent', 'user:ops', 'user:owner'].sort())
})

it('drops a watcher once they are no longer owner, assignee, or watcher', () => {
  const ticket = { createdById: 'owner', assignedToId: 'agent', watcherIds: ['ops'] }
  expect(canWatchTicketRealtime({ id: 'ops', role: 'USER' }, ticket)).toBe(true)
  expect(canWatchTicketRealtime({ id: 'ops', role: 'USER' }, { ...ticket, watcherIds: [] })).toBe(false)
  expect(canWatchTicketRealtime({ id: 'owner', role: 'USER' }, { ...ticket, watcherIds: [] })).toBe(true)
  expect(canWatchTicketRealtime({ id: 'ops', role: 'ADMIN' }, { ...ticket, watcherIds: [] })).toBe(true)
})
