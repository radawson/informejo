import bcrypt from 'bcryptjs'
import { prisma } from './prisma'
import { isReservedSystemEmail } from './system-user'
import { API_ONLY_LOGIN_ERROR, interactiveLoginDenial } from './interactive-login'

export async function authorizeCredentials(
  credentials: { email?: string; password?: string } | undefined
) {
  if (!credentials?.email || !credentials?.password) {
    throw new Error('Invalid credentials')
  }

  const user = await prisma.user.findUnique({
    where: { email: credentials.email },
  })

  if (!user || user.isSystem || isReservedSystemEmail(user.email)) {
    throw new Error('Invalid credentials')
  }

  const denial = interactiveLoginDenial(user)
  if (denial) {
    throw new Error(denial === API_ONLY_LOGIN_ERROR ? API_ONLY_LOGIN_ERROR : denial)
  }

  if (!user.password || user.isKeycloakUser) {
    throw new Error('Invalid credentials')
  }

  const isPasswordValid = await bcrypt.compare(credentials.password, user.password)
  if (!isPasswordValid) {
    throw new Error('Invalid credentials')
  }

  return {
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
    department: user.department,
    isKeycloakUser: user.isKeycloakUser,
  }
}
