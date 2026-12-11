import { API_KEY_PREFIX, generateApiKey, hashApiKey, normalizeStoredScopes } from './api-keys'

it('generates a prefixed high-entropy key and stores only its hash', () => {
  const first = generateApiKey()
  const second = generateApiKey()

  expect(first.plaintext.startsWith(API_KEY_PREFIX)).toBe(true)
  expect(first.plaintext.length).toBeGreaterThan(40)
  expect(first.plaintext).not.toBe(second.plaintext)
  expect(first.keyHash).toBe(hashApiKey(first.plaintext))
  expect(first.keyHash).not.toContain(first.plaintext)
  expect(first.prefix).toBe(first.plaintext.slice(0, 12))
  expect(first.prefix).not.toBe(first.plaintext)
})

it('treats an empty scope list as unrestricted and keeps explicit scopes', () => {
  expect(normalizeStoredScopes([])).toBeNull()
  expect(normalizeStoredScopes(undefined)).toBeNull()
  expect(normalizeStoredScopes(['tickets:read', 'nope'])).toEqual(['tickets:read'])
})
