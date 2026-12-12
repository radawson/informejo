# Informejo HTTP API

Ticket routes accept either a NextAuth session cookie or an API key:

```http
Authorization: Bearer inf_...
```

Keys are created in **Admin → API Keys**. The full secret is shown once. Informejo stores only a SHA-256 hash, a short prefix, a label, optional scopes, optional expiry, and revocation time.

An empty scope list means the key can do everything the user's role allows. Otherwise set `tickets:read` and/or `tickets:write`.

`USER` keys only see tickets they created, are assigned, or watch. They cannot read internal comments or change status, priority, assignment, or resolution. `ADMIN` keys can triage every ticket. `GET /api/users` and `GET /api/admin/users` require an admin session or an unrestricted admin key. A key limited to `tickets:read` or `tickets:write` receives `403`. Invalid, revoked, and expired keys return `401`.

## API-only users

Admins can create a service account with no password:

```bash
curl -s -X POST "$BASE/api/admin/users" \
  -H "Authorization: Bearer $ADMIN_KEY" \
  -H "Content-Type: application/json" \
  -d '{"name":"TOG Network Bot","email":"tog-bot@techopsgroup.com","role":"ADMIN","isApiOnly":true}'
```

API-only users cannot sign in through the email/password form or Keycloak. Turn `isApiOnly` off in User Management to allow interactive login again. Email is skipped for API-only users unless **Send email notifications** is enabled and the address is deliverable (not `.local`, `.invalid`, `localhost`, or `example.com`).

Create a key for that user (unrestricted admin keys, or an admin session):

```bash
curl -s -X POST "$BASE/api/admin/api-keys" \
  -H "Authorization: Bearer $ADMIN_KEY" \
  -H "Content-Type: application/json" \
  -d '{"userId":"USER_ID","name":"TOG Network Bot"}'
```

The response includes `apiKey` once. Later `GET /api/admin/api-keys` returns only `prefix` and metadata.

## Tickets

```bash
BASE=https://ticket.techopsgroup.com
```

List and filter. `limit` defaults to 100 and caps at 1000. Also accepts `offset` or `page`, `status`, `priority`, `assignee` / `assignedToId` / `assigneeEmail`, `unassigned=true`, `assigned=true`, `requester` / `createdById` / `requesterEmail`, `watcher` / `watcherId` / `watcherEmail`, and `q` / `query` / `search`. Use `me` for the caller. Filters run in the database before pagination. API-only accounts cannot submit or open anonymous magic links.

```bash
curl -s "$BASE/api/tickets?status=OPEN&priority=HIGH&q=vpn&limit=50" \
  -H "Authorization: Bearer $API_KEY"
```

```json
{ "tickets": [], "pagination": { "total": 0, "limit": 50, "offset": 0, "page": 1 } }
```

Create, including watchers and an external reference:

```bash
curl -s -X POST "$BASE/api/tickets" \
  -H "Authorization: Bearer $API_KEY" \
  -H "Content-Type: application/json" \
  -d '{
    "title": "VPN is down",
    "description": "The office VPN stopped accepting connections.",
    "category": "NETWORK",
    "priority": "HIGH",
    "assignedToId": "ADMIN_USER_ID",
    "watcherIds": ["USER_ID"],
    "watcherEmails": ["ops@techopsgroup.com"],
    "source": "tog-network-bot",
    "externalRef": "TOG-42"
  }'
```

`assignedToId` is admin-only. The response is the ticket, including `watchers`, `createdBy`, `assignedTo`, and timestamps.

Fetch one ticket (comments, attachments, watchers, resolution):

```bash
curl -s "$BASE/api/tickets/TICKET_ID" -H "Authorization: Bearer $API_KEY"
```

Comment. `isInternal: true` is kept only for admins.

```bash
curl -s -X POST "$BASE/api/tickets/TICKET_ID/comments" \
  -H "Authorization: Bearer $API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"content":"Restarted the gateway.","isInternal":false}'
```

Resolve or close in one call. The first resolve/close sets `resolvedAt` and `resolvedBy` when they are empty. Watcher, requester, and assignee mail goes out only when status, priority, title, description, assignee, or the resolution note actually changes. A metadata-only or empty update stays quiet. Internal comments are returned to admins on the HTTP response and are omitted from the shared `ticket:updated` and `comment:added` socket events.

```bash
curl -s -X PATCH "$BASE/api/tickets/TICKET_ID" \
  -H "Authorization: Bearer $API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"status":"RESOLVED","priority":"HIGH","resolutionNote":"Restarted the VPN gateway."}'
```

Watchers can read the ticket. The requester and admins can add or remove watchers; a watcher can remove themselves.

```bash
curl -s -X POST "$BASE/api/tickets/TICKET_ID/watchers" \
  -H "Authorization: Bearer $API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"email":"ops@techopsgroup.com"}'

curl -s -X DELETE "$BASE/api/tickets/TICKET_ID/watchers/USER_ID" \
  -H "Authorization: Bearer $API_KEY"
```

Other authenticated routes:

```bash
curl -s "$BASE/api/stats" -H "Authorization: Bearer $API_KEY"
curl -s "$BASE/api/users" -H "Authorization: Bearer $ADMIN_KEY"
curl -s -X POST "$BASE/api/tickets/TICKET_ID/attachments" \
  -H "Authorization: Bearer $API_KEY" \
  -F "file=@/path/to/log.txt"
```

Validation errors are `400` with `{ "error": "Invalid input", "details": [] }`. Missing access is `403`. Missing or rejected credentials are `401` (`403` on admin-only routes when the browser session is simply absent, matching the previous cookie behavior).
