'use client'

import { useState } from 'react'
import { Eye, X } from 'lucide-react'
import toast from 'react-hot-toast'

export type Watcher = {
  id: string
  name: string
  email: string
  role?: string
  isApiOnly?: boolean
}

export function TicketWatchers({
  ticketId,
  watchers,
  canManage,
  currentUserId,
  onChange,
}: {
  ticketId: string
  watchers: Watcher[]
  canManage: boolean
  currentUserId?: string
  onChange: () => void
}) {
  const [email, setEmail] = useState('')
  const [isSaving, setIsSaving] = useState(false)

  const addWatcher = async (event: React.FormEvent) => {
    event.preventDefault()
    const next = email.trim()
    if (!next) return
    setIsSaving(true)
    try {
      const res = await fetch(`/api/tickets/${ticketId}/watchers`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: next }),
      })
      const data = await res.json()
      if (!res.ok) {
        toast.error(data.message || data.error || 'Could not add watcher')
        return
      }
      setEmail('')
      toast.success('Watcher added')
      onChange()
    } catch {
      toast.error('Could not add watcher')
    } finally {
      setIsSaving(false)
    }
  }

  const removeWatcher = async (userId: string) => {
    setIsSaving(true)
    try {
      const res = await fetch(`/api/tickets/${ticketId}/watchers/${userId}`, { method: 'DELETE' })
      const data = await res.json()
      if (!res.ok) {
        toast.error(data.message || data.error || 'Could not remove watcher')
        return
      }
      toast.success('Watcher removed')
      onChange()
    } catch {
      toast.error('Could not remove watcher')
    } finally {
      setIsSaving(false)
    }
  }

  return (
    <div className="card">
      <h2 className="text-xl font-bold text-gray-900 mb-4 flex items-center gap-2">
        <Eye size={20} />
        Watchers ({watchers.length})
      </h2>
      {watchers.length === 0 ? (
        <p className="text-sm text-gray-500 mb-4">No additional watchers.</p>
      ) : (
        <ul className="space-y-2 mb-4">
          {watchers.map((watcher) => {
            const canRemove = canManage || watcher.id === currentUserId
            return (
              <li key={watcher.id} className="flex items-center justify-between gap-3 rounded-lg bg-gray-50 px-3 py-2">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-gray-900 truncate">
                    {watcher.name}
                    {watcher.isApiOnly && (
                      <span className="ml-2 px-2 py-0.5 text-xs font-medium rounded-full bg-teal-100 text-teal-900">
                        API-only
                      </span>
                    )}
                  </p>
                  <p className="text-xs text-gray-500 truncate">{watcher.email}</p>
                </div>
                {canRemove && (
                  <button
                    type="button"
                    onClick={() => removeWatcher(watcher.id)}
                    disabled={isSaving}
                    className="text-gray-400 hover:text-red-600"
                    title="Remove watcher"
                    aria-label={`Remove ${watcher.name}`}
                  >
                    <X size={16} />
                  </button>
                )}
              </li>
            )
          })}
        </ul>
      )}
      {canManage && (
        <form onSubmit={addWatcher} className="flex gap-2">
          <input
            type="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            placeholder="user@example.com"
            className="input"
            aria-label="Watcher email"
          />
          <button type="submit" className="btn btn-secondary shrink-0" disabled={isSaving || !email.trim()}>
            Add
          </button>
        </form>
      )}
    </div>
  )
}

export function ResolutionDetails({
  resolutionNote,
  resolvedAt,
  resolvedBy,
}: {
  resolutionNote?: string | null
  resolvedAt?: string | Date | null
  resolvedBy?: { name: string } | null
}) {
  if (!resolutionNote && !resolvedAt && !resolvedBy) return null
  return (
    <div className="card">
      <h2 className="text-xl font-bold text-gray-900 mb-3">Resolution</h2>
      {resolvedBy && <p className="text-sm text-gray-600 mb-1">Resolved by {resolvedBy.name}</p>}
      {resolvedAt && (
        <p className="text-sm text-gray-600 mb-3">
          {new Date(resolvedAt).toLocaleString()}
        </p>
      )}
      {resolutionNote && <p className="text-gray-700 whitespace-pre-wrap">{resolutionNote}</p>}
    </div>
  )
}
