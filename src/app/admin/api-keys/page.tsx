'use client'

import { useEffect, useState } from 'react'
import Navbar from '@/components/Navbar'
import toast from 'react-hot-toast'
import { format } from 'date-fns'
import { Copy, KeyRound } from 'lucide-react'

type KeyUser = {
  id: string
  name: string
  email: string
  role: string
  isApiOnly: boolean
}

type ApiKeyRecord = {
  id: string
  name: string
  prefix: string
  scopes: string[]
  expiresAt: string | null
  lastUsedAt: string | null
  revokedAt: string | null
  createdAt: string
  active: boolean
  user?: KeyUser
}

type DirectoryUser = {
  id: string
  name: string
  email: string
  role: string
  isApiOnly?: boolean
  isActive: boolean
}

export default function AdminApiKeysPage() {
  const [keys, setKeys] = useState<ApiKeyRecord[]>([])
  const [users, setUsers] = useState<DirectoryUser[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [name, setName] = useState('')
  const [userId, setUserId] = useState('')
  const [expiresAt, setExpiresAt] = useState('')
  const [readScope, setReadScope] = useState(true)
  const [writeScope, setWriteScope] = useState(true)
  const [fullAccess, setFullAccess] = useState(true)
  const [createdSecret, setCreatedSecret] = useState<string | null>(null)
  const [isSaving, setIsSaving] = useState(false)

  const load = async () => {
    try {
      const [keysRes, usersRes] = await Promise.all([
        fetch('/api/admin/api-keys'),
        fetch('/api/admin/users'),
      ])
      if (keysRes.ok) {
        const data = await keysRes.json()
        setKeys(data.keys ?? [])
      } else {
        toast.error('Failed to load API keys')
      }
      if (usersRes.ok) {
        const data = await usersRes.json()
        const active = (data as DirectoryUser[]).filter((user) => user.isActive)
        setUsers(active)
        setUserId((current) => current || active.find((user) => user.isApiOnly)?.id || active[0]?.id || '')
      }
    } catch {
      toast.error('Failed to load API keys')
    } finally {
      setIsLoading(false)
    }
  }

  useEffect(() => {
    let cancelled = false
    Promise.all([fetch('/api/admin/api-keys'), fetch('/api/admin/users')])
      .then(async ([keysRes, usersRes]) => {
        if (cancelled) return
        if (keysRes.ok) {
          const data = await keysRes.json()
          setKeys(data.keys ?? [])
        } else {
          toast.error('Failed to load API keys')
        }
        if (usersRes.ok) {
          const data = await usersRes.json()
          const active = (data as DirectoryUser[]).filter((user) => user.isActive)
          setUsers(active)
          setUserId((current) => current || active.find((user) => user.isApiOnly)?.id || active[0]?.id || '')
        }
      })
      .catch(() => {
        if (!cancelled) toast.error('Failed to load API keys')
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [])

  const createKey = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!userId) {
      toast.error('Choose a user')
      return
    }
    setIsSaving(true)
    try {
      const scopes = fullAccess ? [] : [
        ...(readScope ? ['tickets:read'] : []),
        ...(writeScope ? ['tickets:write'] : []),
      ]
      if (!fullAccess && scopes.length === 0) {
        toast.error('Select at least one scope, or choose full access')
        setIsSaving(false)
        return
      }
      const res = await fetch('/api/admin/api-keys', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userId,
          name,
          scopes,
          expiresAt: expiresAt ? new Date(expiresAt).toISOString() : null,
        }),
      })
      const data = await res.json()
      if (!res.ok) {
        toast.error(data.message || data.error || 'Failed to create key')
        return
      }
      setCreatedSecret(data.apiKey)
      setName('')
      setExpiresAt('')
      toast.success('API key created')
      load()
    } catch {
      toast.error('Failed to create key')
    } finally {
      setIsSaving(false)
    }
  }

  const revoke = async (id: string, permanent = false) => {
    const res = await fetch(`/api/admin/api-keys/${id}${permanent ? '?permanent=true' : ''}`, {
      method: 'DELETE',
    })
    const data = await res.json()
    if (!res.ok) {
      toast.error(data.message || data.error || 'Failed to update key')
      return
    }
    toast.success(permanent ? 'API key deleted' : 'API key revoked')
    load()
  }

  const copySecret = async () => {
    if (!createdSecret) return
    try {
      await navigator.clipboard.writeText(createdSecret)
      toast.success('API key copied')
    } catch {
      toast.error('Could not copy')
    }
  }

  return (
    <div className="min-h-screen bg-gray-50 theme-surface">
      <Navbar />
      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        <div className="flex items-center gap-3 mb-6">
          <KeyRound className="text-primary-600" />
          <h1 className="text-3xl font-bold text-gray-900">API Keys</h1>
        </div>
        <p className="text-sm text-gray-600 mb-6 max-w-3xl">
          Keys are shown once at creation and stored only as a hash. They inherit the user&apos;s role.
          Leave scopes on full access, or limit a key to <code>tickets:read</code> and <code>tickets:write</code>.
        </p>

        {createdSecret && (
          <div className="card mb-6 border-amber-300 bg-amber-50">
            <p className="font-medium text-gray-900 mb-2">Copy this key now. It will not be shown again.</p>
            <div className="flex flex-col sm:flex-row gap-2">
              <code className="flex-1 break-all rounded bg-white px-3 py-2 text-sm text-gray-900">{createdSecret}</code>
              <button type="button" className="btn btn-primary" onClick={copySecret}>
                <Copy size={16} className="inline mr-1" />
                Copy
              </button>
            </div>
          </div>
        )}

        <form onSubmit={createKey} className="card mb-6 space-y-4">
          <h2 className="text-lg font-semibold text-gray-900">Create key</h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1" htmlFor="key-name">Name</label>
              <input id="key-name" className="input" value={name} onChange={(event) => setName(event.target.value)} required placeholder="TOG Network Bot" />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1" htmlFor="key-user">User</label>
              <select id="key-user" className="input" value={userId} onChange={(event) => setUserId(event.target.value)} required>
                {users.map((user) => (
                  <option key={user.id} value={user.id}>
                    {user.name} ({user.email}){user.isApiOnly ? ' · API-only' : ''} · {user.role}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1" htmlFor="key-expiry">Expires (optional)</label>
              <input id="key-expiry" className="input" type="datetime-local" value={expiresAt} onChange={(event) => setExpiresAt(event.target.value)} />
            </div>
            <div className="text-sm text-gray-700 space-y-2 pt-6">
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={fullAccess} onChange={(event) => setFullAccess(event.target.checked)} />
                Full access for this user&apos;s role
              </label>
              {!fullAccess && (
                <>
                  <label className="flex items-center gap-2">
                    <input type="checkbox" checked={readScope} onChange={(event) => setReadScope(event.target.checked)} />
                    tickets:read
                  </label>
                  <label className="flex items-center gap-2">
                    <input type="checkbox" checked={writeScope} onChange={(event) => setWriteScope(event.target.checked)} />
                    tickets:write
                  </label>
                </>
              )}
            </div>
          </div>
          <button type="submit" className="btn btn-primary" disabled={isSaving}>
            {isSaving ? 'Creating...' : 'Create API key'}
          </button>
        </form>

        <div className="card overflow-hidden">
          {isLoading ? (
            <p className="text-gray-500">Loading keys...</p>
          ) : keys.length === 0 ? (
            <p className="text-gray-500">No API keys yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-gray-200">
                <thead className="bg-gray-50">
                  <tr>
                    {['Name', 'Prefix', 'User', 'Scopes', 'Last used', 'Status', ''].map((heading) => (
                      <th key={heading} className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                        {heading}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="bg-white divide-y divide-gray-200">
                  {keys.map((key) => (
                    <tr key={key.id}>
                      <td className="px-4 py-3 text-sm text-gray-900">{key.name}</td>
                      <td className="px-4 py-3 text-sm font-mono text-gray-700">{key.prefix}…</td>
                      <td className="px-4 py-3 text-sm text-gray-700">
                        {key.user?.name}
                        {key.user?.isApiOnly && (
                          <span className="ml-2 px-2 py-0.5 text-xs font-medium rounded-full bg-teal-100 text-teal-900">
                            API-only
                          </span>
                        )}
                        <div className="text-xs text-gray-500">{key.user?.role}</div>
                      </td>
                      <td className="px-4 py-3 text-sm text-gray-700">
                        {key.scopes.length ? key.scopes.join(', ') : 'Full access'}
                      </td>
                      <td className="px-4 py-3 text-sm text-gray-500">
                        {key.lastUsedAt ? format(new Date(key.lastUsedAt), 'MMM d, yyyy p') : 'Never'}
                      </td>
                      <td className="px-4 py-3 text-sm">
                        {key.active ? (
                          <span className="px-2 py-1 text-xs font-medium rounded-full bg-green-100 text-green-800">Active</span>
                        ) : (
                          <span className="px-2 py-1 text-xs font-medium rounded-full bg-red-100 text-red-800">
                            {key.revokedAt ? 'Revoked' : 'Expired'}
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right text-sm">
                        {key.active ? (
                          <button type="button" className="text-red-600 hover:text-red-800" onClick={() => revoke(key.id)}>
                            Revoke
                          </button>
                        ) : (
                          <button type="button" className="text-gray-600 hover:text-gray-900" onClick={() => revoke(key.id, true)}>
                            Delete
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </main>
    </div>
  )
}
