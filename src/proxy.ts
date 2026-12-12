import { withAuth } from 'next-auth/middleware'
import { NextResponse } from 'next/server'

export default withAuth(
  function middleware(req) {
    const token = req.nextauth.token
    const path = req.nextUrl.pathname

    // Protect admin routes
    if (path.startsWith('/admin') && token?.role !== 'ADMIN') {
      return NextResponse.redirect(new URL('/dashboard', req.url))
    }

    if (token?.isApiOnly && path !== '/login' && path !== '/register') {
      return NextResponse.redirect(new URL('/login?error=ApiOnly', req.url))
    }

    // Redirect authenticated users away from auth pages
    if ((path === '/login' || path === '/register') && token && !token.isApiOnly) {
      const redirectTo = token.role === 'ADMIN' ? '/admin/dashboard' : '/dashboard'
      return NextResponse.redirect(new URL(redirectTo, req.url))
    }

    return NextResponse.next()
  },
  {
    callbacks: {
      authorized: ({ token, req }) => {
        const path = req.nextUrl.pathname

        if (token?.isApiOnly) {
          return path === '/login' || path === '/register'
        }
        
        // Allow public routes
        const publicPaths = [
          '/',
          '/login',
          '/register',
          '/submit-ticket',
          '/api/auth',
          '/api/tickets/anonymous',
          '/api/tickets/magic',
          '/api/init',
        ]
        
        // Check if path starts with any public path
        if (publicPaths.some(publicPath => path.startsWith(publicPath))) {
          return true
        }
        
        // Allow magic link ticket viewing
        if (path.match(/^\/tickets\/view\/[^\/]+$/)) {
          return true
        }

        // Require authentication for all other routes
        return !!token
      },
    },
  }
)

export const config = {
  matcher: [
    '/dashboard/:path*',
    '/tickets/:path*',
    '/admin/:path*',
    '/login',
    '/register',
  ],
}

