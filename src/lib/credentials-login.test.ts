import { API_ONLY_LOGIN_ERROR } from './interactive-login'

jest.mock('bcryptjs', () => ({
  compare: jest.fn(async (password: string) => password === 'correct'),
}))

jest.mock('@/lib/prisma', () => ({
  prisma: { user: { findUnique: jest.fn() } },
}))

import { authorizeCredentials } from './credentials-login'
import { prisma } from './prisma'

const findUnique = prisma.user.findUnique as jest.Mock

it('rejects an API-only user on interactive credential login', async () => {
  findUnique.mockResolvedValue({
    id: 'bot',
    email: 'bot@techopsgroup.com',
    name: 'Bot',
    password: 'hashed',
    role: 'ADMIN',
    isKeycloakUser: false,
    isSystem: false,
    isApiOnly: true,
    department: null,
  })

  await expect(authorizeCredentials({ email: 'bot@techopsgroup.com', password: 'correct' })).rejects.toThrow(
    API_ONLY_LOGIN_ERROR
  )
})

it('still accepts a normal user password', async () => {
  findUnique.mockResolvedValue({
    id: 'user',
    email: 'user@techopsgroup.com',
    name: 'User',
    password: 'hashed',
    role: 'USER',
    isKeycloakUser: false,
    isSystem: false,
    isApiOnly: false,
    department: 'IT',
  })

  await expect(authorizeCredentials({ email: 'user@techopsgroup.com', password: 'correct' })).resolves.toMatchObject({
    id: 'user',
    role: 'USER',
  })
})
