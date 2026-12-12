'use client'

import { useEffect, useState, Suspense } from 'react'
import { useSearchParams } from 'next/navigation'
import Navbar from '@/components/Navbar'
import TicketCard from '@/components/TicketCard'
import { Ticket, TicketStatus, TicketPriority } from '@/types'
import { Filter, Search } from 'lucide-react'
import toast from 'react-hot-toast'
import { useSocket } from '@/components/SocketProvider'
import { ticketListQuery, ticketsFromResponse } from '@/lib/ticket-response'

const PAGE_SIZE = 50

function TicketsContent() {
  const searchParams = useSearchParams()
  const { socket } = useSocket()
  const urlFilter = searchParams.get('filter')
  const [tickets, setTickets] = useState<Ticket[]>([])
  const [total, setTotal] = useState(0)
  const [isLoading, setIsLoading] = useState(true)
  const [isLoadingMore, setIsLoadingMore] = useState(false)
  const [hasLoaded, setHasLoaded] = useState(false)
  const [searchTerm, setSearchTerm] = useState('')
  const [debouncedSearch, setDebouncedSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState<TicketStatus | 'ALL'>('ALL')
  const [priorityFilter, setPriorityFilter] = useState<TicketPriority | 'ALL'>('ALL')
  const [assignmentChoice, setAssignmentChoice] = useState<'ALL' | 'ASSIGNED' | 'UNASSIGNED' | null>(null)
  const assignmentFilter =
    assignmentChoice ?? (urlFilter === 'unassigned' ? 'UNASSIGNED' : 'ALL')
  const assignedToMe = assignmentChoice == null && urlFilter === 'assigned-to-me'

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(searchTerm.trim()), 300)
    return () => clearTimeout(timer)
  }, [searchTerm])

  useEffect(() => {
    let cancelled = false

    const fetchTickets = async () => {
      try {
        const res = await fetch(
          ticketListQuery({
            limit: PAGE_SIZE,
            status: statusFilter,
            priority: priorityFilter,
            query: debouncedSearch,
            assignment: assignmentFilter,
            assignedToMe,
          })
        )
        if (!res.ok) {
          if (!cancelled) toast.error('Failed to load tickets')
          return
        }
        const body = await res.json()
        if (cancelled) return
        setTickets(ticketsFromResponse<Ticket>(body))
        setTotal(body?.pagination?.total ?? 0)
      } catch (error) {
        if (!cancelled) toast.error('Failed to load tickets')
      } finally {
        if (!cancelled) {
          setIsLoading(false)
          setHasLoaded(true)
        }
      }
    }

    setIsLoading(true)
    fetchTickets()

    if (!socket) {
      return () => {
        cancelled = true
      }
    }

    const refresh = () => {
      fetchTickets()
    }
    socket.on('ticket:created', refresh)
    socket.on('ticket:updated', refresh)
    socket.on('ticket:deleted', refresh)

    return () => {
      cancelled = true
      socket.off('ticket:created', refresh)
      socket.off('ticket:updated', refresh)
      socket.off('ticket:deleted', refresh)
    }
  }, [socket, debouncedSearch, statusFilter, priorityFilter, assignmentFilter, assignedToMe])

  const loadMore = async () => {
    setIsLoadingMore(true)
    try {
      const res = await fetch(
        ticketListQuery({
          limit: PAGE_SIZE,
          offset: tickets.length,
          status: statusFilter,
          priority: priorityFilter,
          query: debouncedSearch,
          assignment: assignmentFilter,
          assignedToMe,
        })
      )
      if (!res.ok) {
        toast.error('Failed to load tickets')
        return
      }
      const body = await res.json()
      const page = ticketsFromResponse<Ticket>(body)
      setTotal(body?.pagination?.total ?? 0)
      setTickets((prev) => {
        const seen = new Set(prev.map((ticket) => ticket.id))
        return [...prev, ...page.filter((ticket) => !seen.has(ticket.id))]
      })
    } catch (error) {
      toast.error('Failed to load tickets')
    } finally {
      setIsLoadingMore(false)
    }
  }

  if (!hasLoaded && isLoading) {
    return (
      <div className="min-h-screen bg-gray-50">
        <Navbar />
        <div className="flex items-center justify-center h-96">
          <div className="text-center">
            <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-primary-600 mx-auto"></div>
            <p className="mt-4 text-gray-600">Loading tickets...</p>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-gray-50">
      <Navbar />
      
      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        <h1 className="text-3xl font-bold text-gray-900 mb-8">All Tickets</h1>

        {/* Filters */}
        <div className="card mb-6">
          <div className="space-y-4">
            <div className="flex flex-col md:flex-row gap-4">
              <div className="flex-1">
                <div className="relative">
                  <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 text-gray-400" size={20} />
                  <input
                    type="text"
                    placeholder="Search tickets or users..."
                    className="input pl-10"
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                  />
                </div>
              </div>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <select
                className="input"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as any)}
              >
                <option value="ALL">All Status</option>
                <option value="OPEN">Open</option>
                <option value="IN_PROGRESS">In Progress</option>
                <option value="WAITING">Waiting</option>
                <option value="RESOLVED">Resolved</option>
                <option value="CLOSED">Closed</option>
              </select>
              <select
                className="input"
                value={priorityFilter}
                onChange={(e) => setPriorityFilter(e.target.value as any)}
              >
                <option value="ALL">All Priority</option>
                <option value="LOW">Low</option>
                <option value="MEDIUM">Medium</option>
                <option value="HIGH">High</option>
                <option value="CRITICAL">Critical</option>
              </select>
              <select
                className="input"
                value={assignmentFilter}
                onChange={(e) => setAssignmentChoice(e.target.value as 'ALL' | 'ASSIGNED' | 'UNASSIGNED')}
              >
                <option value="ALL">All Tickets</option>
                <option value="UNASSIGNED">Unassigned</option>
                <option value="ASSIGNED">Assigned</option>
              </select>
            </div>
          </div>
        </div>

        {/* Results Summary */}
        <div className="mb-4">
          <p className="text-sm text-gray-600">
            Showing <span className="font-medium">{tickets.length}</span> of{' '}
            <span className="font-medium">{total}</span> tickets
          </p>
        </div>

        {/* Tickets List */}
        {tickets.length === 0 ? (
          <div className="card text-center py-12">
            <Filter className="mx-auto h-12 w-12 text-gray-400" />
            <h3 className="mt-2 text-sm font-medium text-gray-900">No tickets found</h3>
            <p className="mt-1 text-sm text-gray-500">Try adjusting your filters</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4">
            {tickets.map((ticket) => (
              <TicketCard key={ticket.id} ticket={ticket} isAdmin />
            ))}
          </div>
        )}
        {tickets.length < total && (
          <div className="mt-6 text-center">
            <button type="button" className="btn btn-secondary" onClick={loadMore} disabled={isLoadingMore}>
              {isLoadingMore ? 'Loading…' : 'Load more'}
            </button>
          </div>
        )}
      </main>
    </div>
  )
}

export default function AdminTicketsPage() {
  return (
    <Suspense fallback={
      <div className="min-h-screen bg-gray-50">
        <Navbar />
        <div className="flex items-center justify-center h-96">
          <div className="text-center">
            <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-primary-600 mx-auto"></div>
            <p className="mt-4 text-gray-600">Loading...</p>
          </div>
        </div>
      </div>
    }>
      <TicketsContent />
    </Suspense>
  )
}

