export const API_ONLY_LOGIN_ERROR =
  'This account is API-only and cannot sign in interactively'

export function interactiveLoginDenial(
  user: { isApiOnly?: boolean } | null | undefined
): string | null {
  if (user?.isApiOnly) return API_ONLY_LOGIN_ERROR
  return null
}
