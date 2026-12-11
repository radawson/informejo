export function ticketsFromResponse<T>(data: unknown): T[] {
  if (Array.isArray(data)) return data as T[]
  if (data && typeof data === 'object' && 'tickets' in data) {
    const tickets = (data as { tickets?: unknown }).tickets
    if (Array.isArray(tickets)) return tickets as T[]
  }
  return []
}
