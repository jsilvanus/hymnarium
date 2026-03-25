# CLAUDE.md — Hymnarium Codebase Guide

## Project Overview

**Hymnarium** is a hymn/song lyrics management system for parish use (Evangelical Lutheran Church of Finland context). It consists of two components sharing a single SQLite database:

1. **REST API** (`songbook-api/`) — Fastify-based HTTP API for managing songs, lyrics, notes, sessions, and copyright reporting.
2. **MCP Server** (`songbook-api/mcp/`) — Model Context Protocol server exposing the same data to AI assistants via HTTP+SSE transport.

---

## Repository Structure

```
hymnarium/
├── PLAN.md                  # Full REST API specification & design rationale
├── PLAN_MCP.md              # MCP server specification & tool definitions
├── README.md                # Minimal project header
└── songbook-api/            # Main project root
    ├── package.json         # REST API dependencies & scripts
    ├── .env.example         # REST API environment template
    ├── drizzle.config.js    # Drizzle ORM configuration
    ├── db/
    │   ├── client.js        # SQLite + Drizzle instance (WAL mode, FK enabled)
    │   └── schema.js        # All table definitions (8 tables)
    ├── src/
    │   ├── index.js         # Fastify app setup & global error handler
    │   ├── plugins/
    │   │   └── auth.js      # JWT authentication plugin
    │   ├── lib/
    │   │   └── errors.js    # Error helper functions (404, 401, 403, 409, 400)
    │   └── routes/
    │       ├── auth.js      # POST /auth/register, POST /auth/login
    │       ├── songs.js     # CRUD for songs
    │       ├── lyrics.js    # Lyrics versions on songs
    │       ├── notes.js     # Notes/annotations on songs
    │       ├── sessions.js  # Service sessions + copyright reports
    │       └── apikeys.js   # API key management
    ├── migrations/          # Drizzle-generated SQL migration files
    └── mcp/
        ├── package.json     # MCP server dependencies & scripts
        ├── .env.example     # MCP environment template
        └── src/
            ├── index.js     # HTTP+SSE server, session management
            ├── auth.js      # API key verification against shared db
            └── tools/
                ├── index.js          # Tool registration dispatcher
                ├── songs.js          # Read tools: list, get, get_lyrics
                ├── songs_write.js    # Write tools: create_song, update_song, add_lyrics, add_note
                ├── sessions.js       # Read tools: list, get, get_report
                └── sessions_write.js # Write tools: create, add_song, remove_song
```

---

## Development Commands

### REST API (`songbook-api/`)

```bash
npm start           # Run production server (default port 3000)
npm run dev         # Run with --watch for auto-reload
npm run db:generate # Generate new migration files from schema changes
npm run db:push     # Apply pending migrations to SQLite database
npm run db:studio   # Open Drizzle Studio for database inspection
```

### MCP Server (`songbook-api/mcp/`)

```bash
npm start           # Run MCP server (default port 3001)
npm run dev         # Run with --watch for development
```

**No test or lint scripts are configured.**

---

## Environment Variables

### REST API — `songbook-api/.env`

| Variable        | Required | Default          | Description                     |
|-----------------|----------|------------------|---------------------------------|
| `JWT_SECRET`    | Yes      | —                | Secret for JWT signing          |
| `DATABASE_PATH` | No       | `./songbook.db`  | Path to SQLite file             |
| `PORT`          | No       | `3000`           | Server port                     |

### MCP Server — `songbook-api/mcp/.env`

| Variable        | Required | Default            | Description                    |
|-----------------|----------|--------------------|--------------------------------|
| `DATABASE_PATH` | No       | `../songbook.db`   | Path to shared SQLite file     |
| `PORT`          | No       | `3001`             | MCP server port                |

**MCP clients** (e.g., Claude Desktop) must supply: `SONGBOOK_API_KEY=sbk_...` (generated via `POST /apikeys`).

---

## Database Schema

All tables defined in `songbook-api/db/schema.js` using Drizzle ORM.

| Table            | Purpose                                       |
|------------------|-----------------------------------------------|
| `users`          | User accounts (UUID id, username, passwordHash, createdAt) |
| `songs`          | Song metadata (title, author, isPublic, copyrightStatus, createdBy) |
| `lyrics`         | Versioned lyrics (songId, versionLabel, language, stanzas JSON, stanzaHeadings JSON) |
| `notes`          | Versioned notes/annotations (songId, versionLabel, content) |
| `sessions`       | Service sessions (name, createdBy)            |
| `session_songs`  | Ordered song list within a session (sessionId, songId, position) |
| `api_keys`       | MCP API keys (userId, keyHash, label, revokedAt) |

**Key conventions:**
- DB columns: `snake_case` (e.g., `created_at`, `song_id`)
- API fields: `camelCase` (e.g., `createdAt`, `songId`)
- Timestamps: stored as epoch milliseconds (INTEGER), returned as ISO 8601 strings
- JSON fields (`stanzas`, `stanzaHeadings`): stored as JSON strings, parsed before returning
- All IDs: UUID v4 via `crypto.randomUUID()`
- Booleans: stored as INTEGER 0/1 in SQLite

---

## API Routes

All routes require JWT authentication except `/auth/register` and `/auth/login`.

| Method | Path                              | Description                              |
|--------|-----------------------------------|------------------------------------------|
| POST   | `/auth/register`                  | Register user                            |
| POST   | `/auth/login`                     | Login, returns JWT (12h expiry)          |
| GET    | `/songs`                          | List songs (public + own). `?q=`, `?public=true` |
| POST   | `/songs`                          | Create song                              |
| GET    | `/songs/:id`                      | Full song with lyrics and notes          |
| PATCH  | `/songs/:id`                      | Update song metadata (owner only)        |
| DELETE | `/songs/:id`                      | Delete song (owner only, not in sessions)|
| POST   | `/songs/:id/lyrics`               | Add lyrics version                       |
| PATCH  | `/songs/:id/lyrics/:lid`          | Update lyrics (owner only)               |
| DELETE | `/songs/:id/lyrics/:lid`          | Delete lyrics (owner only)               |
| POST   | `/songs/:id/notes`                | Add note                                 |
| PATCH  | `/songs/:id/notes/:nid`           | Update note (owner only)                 |
| DELETE | `/songs/:id/notes/:nid`           | Delete note (owner only)                 |
| GET    | `/sessions`                       | List own sessions                        |
| POST   | `/sessions`                       | Create session                           |
| GET    | `/sessions/:id`                   | Get session with song list               |
| POST   | `/sessions/:id/songs`             | Add song to session                      |
| DELETE | `/sessions/:id/songs/:ssid`       | Remove song from session                 |
| GET    | `/sessions/:id/report`            | Copyright report (for service bulletins) |
| GET    | `/apikeys`                        | List own API keys (no raw keys)          |
| POST   | `/apikeys`                        | Generate API key (returned once: `sbk_<hex>`) |
| DELETE | `/apikeys/:id`                    | Revoke API key                           |

---

## Code Conventions

### General

- **All files use ESM** (`import`/`export`). Node.js 20+ required.
- **No TypeScript** — plain JavaScript throughout.
- **No build step** — source runs directly with `node`.

### Naming

- Files: lowercase with hyphens (`api-keys.js`) or lowercase (`songs.js`)
- Functions/variables: `camelCase`
- DB columns: `snake_case`
- Error codes: `SCREAMING_SNAKE_CASE` (e.g., `NOT_FOUND`, `UNAUTHORIZED`, `CONFLICT`)
- MCP tool names: `snake_case` with `songbook_` prefix (e.g., `songbook_list_songs`)

### Error Handling

Use helpers from `src/lib/errors.js`:
```js
import { notFound, unauthorized, forbidden, conflict, badRequest } from '../lib/errors.js'

// Returns Fastify error with { error: "message", code: "CODE" }
throw notFound('Song not found')
throw unauthorized('Invalid token')
throw forbidden('Not your song')
throw conflict('Username taken')
throw badRequest('Invalid input')
```

### Route Structure

```js
fastify.get('/songs/:id', { onRequest: [fastify.authenticate] }, async (req, reply) => {
  const { id } = req.params
  const userId = req.user.id
  // ... query db ...
  return reply.send(result)
})
```

### Database Access

Always use Drizzle ORM — never raw SQL:
```js
import { db } from '../../db/client.js'
import { songs, lyrics } from '../../db/schema.js'
import { eq, and } from 'drizzle-orm'

const song = db.select().from(songs).where(eq(songs.id, id)).get()
```

### Validation

Use Zod for all request body and query validation:
```js
import { z } from 'zod'

const BodySchema = z.object({
  title: z.string().min(1),
  isPublic: z.boolean().optional()
})
```

### Authentication

- REST API: JWT via `@fastify/jwt`, verified with `fastify.authenticate` hook
- MCP: API key with `sbk_` prefix, stored as bcrypt hash in `api_keys` table

---

## MCP Tools

The MCP server exposes 10 tools for AI assistants:

| Tool Name                              | Description                             |
|----------------------------------------|-----------------------------------------|
| `songbook_list_songs`                  | List all accessible songs               |
| `songbook_get_song`                    | Get full song with lyrics and notes     |
| `songbook_get_lyrics`                  | Get a specific lyrics version           |
| `songbook_create_song`                 | Create a new song                       |
| `songbook_update_song`                 | Update song metadata                    |
| `songbook_add_lyrics`                  | Add a lyrics version to a song          |
| `songbook_add_note`                    | Add a note to a song                    |
| `songbook_list_sessions`               | List all sessions                       |
| `songbook_get_session`                 | Get session with ordered song list      |
| `songbook_get_session_report`          | Get copyright report for a session      |
| `songbook_create_session`              | Create a new session                    |
| `songbook_add_song_to_session`         | Add a song to a session                 |
| `songbook_remove_song_from_session`    | Remove a song from a session            |

---

## Architecture Notes

- The REST API and MCP server **share the same SQLite database** at `DATABASE_PATH`. They must not run in conflicting paths.
- SQLite is configured with **WAL mode** (Write-Ahead Logging) and **foreign keys enabled** — always maintain referential integrity.
- Drizzle ORM is used synchronously (better-sqlite3 is synchronous by design).
- **No migrations have been run** — run `npm run db:push` in `songbook-api/` on first setup to initialize the schema.
- Songs cannot be deleted while referenced by any session (`session_songs`).
- API keys are only shown once at creation. They cannot be retrieved later — only revoked.

---

## What's Not Implemented

Based on `PLAN.md` and `PLAN_MCP.md`, the following are explicitly out of scope:
- Song versioning / history tracking
- Collaborative editing or change attribution
- Image/audio attachments
- Advanced search (full-text, by author)
- Email/password reset flows
- Rate limiting
- Automated tests or CI/CD pipeline
- Linting/formatting toolchain
