import { createHash, randomBytes } from 'crypto'

export const API_KEY_PREFIX = 'inf_'
export const API_SCOPES = ['tickets:read', 'tickets:write'] as const
export type ApiScope = (typeof API_SCOPES)[number]

const PREFIX_LENGTH = 12

export function isApiScope(value: string): value is ApiScope {
  return (API_SCOPES as readonly string[]).includes(value)
}

export function hashApiKey(plaintext: string): string {
  return createHash('sha256').update(plaintext).digest('hex')
}

export function generateApiKey(): { plaintext: string; keyHash: string; prefix: string } {
  const secret = randomBytes(32).toString('base64url')
  const plaintext = `${API_KEY_PREFIX}${secret}`
  return {
    plaintext,
    keyHash: hashApiKey(plaintext),
    prefix: plaintext.slice(0, PREFIX_LENGTH),
  }
}

/** null means unrestricted (session auth, or a key stored with no scopes). */
export function normalizeStoredScopes(scopes: string[] | null | undefined): ApiScope[] | null {
  if (!scopes || scopes.length === 0) return null
  return scopes.filter(isApiScope)
}
