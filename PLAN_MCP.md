# songbook-mcp — PLAN_MCP.md

## Overview

An MCP (Model Context Protocol) server exposing the songbook database as tools usable by Claude (Claude Desktop, Claude.ai, or any MCP-compatible client). Lives as a subfolder inside the `songbook-api` project and shares the same SQLite database and Drizzle schema directly — no HTTP calls between the two.

---

## Relationship to songbook-api

```
songbook-api/
├── src/               # REST API (Fastify)
├── mcp/               # ← This project
│   ├── package.json
│   └── src/
│       ├── index.js
│       ├── auth.js
│       └── tools/
├── db/                # Shared — both projects import from here
│   ├── client.js
│   └── schema.js
├── migrations/
└── songbook.db        # Shared SQLite file
```

Both the REST API and the MCP server import `../db/client.js` and `../db/schema.js` directly. They share the same SQLite file path from the root `.env`. SQLite concurrent write safety: both servers should use `better-sqlite3` synchronous writes which SQLite handles safely at low concurrency. If write contention becomes an issue in the future, migrate to Postgres (Drizzle schema is nearly identical).

---

## Stack

- **Runtime**: Node.js 20+ ESM (`"type": "module"`)
- **MCP SDK**: `@modelcontextprotocol/sdk` (TypeScript SDK, used from JS with JSDoc types)
- **Transport**: **HTTP + SSE** (Server-Sent Events) — suitable for Claude.ai remote MCP and Claude Desktop
- **Database**: Shared `better-sqlite3` + Drizzle ORM from parent project
- **Auth**: API key via `SONGBOOK_API_KEY` environment variable
- **Validation**: Zod

---

## Authentication

### API Key Table (added to shared schema)

A new table `api_keys` is added to `db/schema.js` (shared with REST API):

| column      | type    | constraints                        |
|-------------|---------|------------------------------------|
| id          | TEXT    | PK (UUID)                          |
| user_id     | TEXT    | FK → users.id, NOT NULL            |
| key_hash    | TEXT    | NOT NULL — bcrypt hash of the key  |
| label       | TEXT    | NOT NULL — e.g. "Claude Desktop"   |
| created_at  | INTEGER | NOT NULL (epoch ms)                |
| last_used_at| INTEGER | nullable (epoch ms)                |
| revoked_at  | INTEGER | nullable — non-null means revoked  |

The raw key is shown to the user **once** at creation time (via REST API), then only the hash is stored. Format: `sbk_<random 32 bytes as hex>`.

### REST API additions (add to PLAN.md implementation)

Add these routes to `songbook-api/src/routes/apikeys.js`:

| Method | Path            | Auth | Description                        |
|--------|-----------------|------|------------------------------------|
| GET    | `/apikeys`      | JWT  | List own API keys (no raw keys)    |
| POST   | `/apikeys`      | JWT  | Generate new key — returns raw key ONCE |
| DELETE | `/apikeys/:id`  | JWT  | Revoke a key                       |

### MCP Authentication flow

1. Client sets `SONGBOOK_API_KEY=sbk_...` as environment variable
2. Every MCP request includes the key in the `Authorization: Bearer <key>` header (or as configured by the MCP client)
3. MCP server looks up matching non-revoked key hash, identifies the user
4. All tool calls operate under that user's identity and permissions
5. `last_used_at` is updated on each successful auth

---

## Project Structure

```
songbook-api/mcp/
├── package.json
├── .env.example
└── src/
    ├── index.js          # MCP server init, HTTP+SSE transport
    ├── auth.js           # API key verification against shared db
    └── tools/
        ├── index.js      # Registers all tool groups
        ├── songs.js      # Read tools for songs
        ├── songs_write.js# Write tools for songs
        ├── sessions.js   # Read tools for sessions
        └── sessions_write.js # Write tools for sessions
```

---

## Environment Variables

```
SONGBOOK_API_KEY=sbk_...        # Set by MCP client (Claude Desktop etc.)
DATABASE_PATH=../songbook.db    # Path to shared SQLite file
PORT=3001                       # MCP server port (REST API uses 3000)
```

---

## MCP Tools

Tools are grouped into **read** and **write** groups. Tool names use the prefix `songbook_`.

---

### 🔍 Read Tools — Songs

#### `songbook_list_songs`
List songs accessible to the authenticated user (all public songs + own private songs).

**Annotations**: `readOnlyHint: true`

**Input**:
| param    | type    | required | description                              |
|----------|---------|----------|------------------------------------------|
| query    | string  | no       | Title search string                      |
| public   | boolean | no       | If true, return only public songs        |
| limit    | number  | no       | Max results, default 50                  |
| offset   | number  | no       | Pagination offset, default 0             |

**Output**:
```json
{
  "songs": [
    {
      "id": "uuid",
      "title": "Hoosianna",
      "author": "Tuntematon",
      "isPublic": true,
      "copyrightStatus": "public_domain",
      "copyrightText": "Public domain",
      "createdBy": { "id": "uuid", "username": "juha" },
      "createdAt": "2025-03-25T10:00:00.000Z",
      "updatedAt": "2025-03-25T11:00:00.000Z"
    }
  ],
  "total": 42,
  "limit": 50,
  "offset": 0
}
```

---

#### `songbook_get_song`
Get full song details including all lyrics versions and notes.

**Annotations**: `readOnlyHint: true`

**Input**:
| param | type   | required | description  |
|-------|--------|----------|--------------|
| id    | string | yes      | Song UUID    |

**Output**: Full song object (same shape as REST API `GET /songs/:id` — see PLAN.md)

---

#### `songbook_get_lyrics`
Get a specific lyrics version for a song.

**Annotations**: `readOnlyHint: true`

**Input**:
| param     | type   | required | description         |
|-----------|--------|----------|---------------------|
| song_id   | string | yes      | Song UUID           |
| lyrics_id | string | yes      | Lyrics version UUID |

**Output**: Single lyrics object with stanzas and stanzaHeadings.

---

### ✏️ Write Tools — Songs

#### `songbook_create_song`
Create a new song.

**Annotations**: `readOnlyHint: false`, `destructiveHint: false`, `idempotentHint: false`

**Input**:
| param           | type    | required | description                                    |
|-----------------|---------|----------|------------------------------------------------|
| title           | string  | yes      | Song title                                     |
| author          | string  | no       | Author name                                    |
| is_public       | boolean | no       | Default: false                                 |
| copyright_status| string  | yes      | `"public_domain"` or `"copyright"`             |
| copyright_text  | string  | no       | Human-readable copyright e.g. "© 2001 SLEY"   |

**Output**: Created song object (without lyrics/notes).

---

#### `songbook_add_lyrics`
Add a lyrics version to an existing song.

**Annotations**: `readOnlyHint: false`, `destructiveHint: false`

**Input**:
| param            | type     | required | description                                              |
|------------------|----------|----------|----------------------------------------------------------|
| song_id          | string   | yes      | Song UUID                                                |
| version_label    | string   | yes      | e.g. `"original"`, `"sv-translation"`                   |
| language         | string   | yes      | BCP-47 e.g. `"fi"`, `"sv"`, `"en"`                      |
| stanzas          | string[] | yes      | Array of strings, each stanza is lines joined by `\n`    |
| stanza_headings  | string[] | no       | Optional array same length as stanzas, nulls allowed     |
| copyright_status | string   | yes      | `"public_domain"` or `"copyright"`                       |
| copyright_text   | string   | no       | Human-readable copyright info                            |

**Output**: Created lyrics object.

---

#### `songbook_add_note`
Add a note version to an existing song.

**Annotations**: `readOnlyHint: false`, `destructiveHint: false`

**Input**:
| param            | type   | required | description                             |
|------------------|--------|----------|-----------------------------------------|
| song_id          | string | yes      | Song UUID                               |
| version_label    | string | yes      | e.g. `"liturgical"`, `"performance"`    |
| content          | string | yes      | Freeform note text                      |
| copyright_status | string | yes      | `"public_domain"` or `"copyright"`      |
| copyright_text   | string | no       | Human-readable copyright info           |

**Output**: Created note object.

---

#### `songbook_update_song`
Update song metadata. Only the song owner can update.

**Annotations**: `readOnlyHint: false`, `destructiveHint: false`, `idempotentHint: true`

**Input**:
| param            | type    | required | description                        |
|------------------|---------|----------|------------------------------------|
| id               | string  | yes      | Song UUID                          |
| title            | string  | no       | New title                          |
| author           | string  | no       | New author                         |
| is_public        | boolean | no       | Change visibility                  |
| copyright_status | string  | no       | `"public_domain"` or `"copyright"` |
| copyright_text   | string  | no       | New copyright text                 |

**Output**: Updated song object.

---

### 🔍 Read Tools — Sessions

#### `songbook_list_sessions`
List sessions created by the authenticated user.

**Annotations**: `readOnlyHint: true`

**Input**:
| param  | type   | required | description              |
|--------|--------|----------|--------------------------|
| limit  | number | no       | Default 20               |
| offset | number | no       | Default 0                |

**Output**:
```json
{
  "sessions": [
    {
      "id": "uuid",
      "name": "Palmusunnuntai 2025-04-13",
      "createdAt": "2025-03-25T10:00:00.000Z",
      "songCount": 5
    }
  ],
  "total": 12
}
```

---

#### `songbook_get_session`
Get full session with song list.

**Annotations**: `readOnlyHint: true`

**Input**:
| param | type   | required | description   |
|-------|--------|----------|---------------|
| id    | string | yes      | Session UUID  |

**Output**: Session object with ordered song list.

---

#### `songbook_get_session_report`
Get copyright-friendly usage report for a session. Suitable for service bulletins.

**Annotations**: `readOnlyHint: true`

**Input**:
| param | type   | required | description   |
|-------|--------|----------|---------------|
| id    | string | yes      | Session UUID  |

**Output**:
```json
{
  "sessionId": "uuid",
  "sessionName": "Palmusunnuntai 2025-04-13",
  "createdAt": "2025-03-25T10:00:00.000Z",
  "songs": [
    {
      "position": 1,
      "title": "Hoosianna",
      "author": "Tuntematon",
      "copyrightStatus": "public_domain",
      "copyrightText": "Public domain"
    }
  ]
}
```

---

### ✏️ Write Tools — Sessions

#### `songbook_create_session`
Create a new session.

**Annotations**: `readOnlyHint: false`, `destructiveHint: false`

**Input**:
| param | type   | required | description                          |
|-------|--------|----------|--------------------------------------|
| name  | string | yes      | Session name e.g. "Palmusunnuntai 2025-04-13" |

**Output**: Created session object.

---

#### `songbook_add_song_to_session`
Add a song to a session at a given position.

**Annotations**: `readOnlyHint: false`, `destructiveHint: false`

**Input**:
| param      | type   | required | description                        |
|------------|--------|----------|------------------------------------|
| session_id | string | yes      | Session UUID                       |
| song_id    | string | yes      | Song UUID                          |
| position   | number | yes      | Order position in session (1-based)|

**Output**: Updated session song list.

---

#### `songbook_remove_song_from_session`
Remove a song from a session.

**Annotations**: `readOnlyHint: false`, `destructiveHint: true`

**Input**:
| param          | type   | required | description            |
|----------------|--------|----------|------------------------|
| session_id     | string | yes      | Session UUID           |
| session_song_id| string | yes      | session_songs row UUID |

**Output**: `{ "success": true }`

---

## Error Handling

All tool errors return a structured MCP error response:
```json
{
  "error": "Human-readable message",
  "code": "MACHINE_CODE"
}
```

Codes: `UNAUTHORIZED`, `FORBIDDEN`, `NOT_FOUND`, `VALIDATION_ERROR`, `CONFLICT`

- `UNAUTHORIZED` — missing or invalid API key
- `FORBIDDEN` — valid key but user does not own the resource
- `NOT_FOUND` — song/session/lyrics not found or not visible to this user

---

## Claude Desktop Configuration Example

```json
{
  "mcpServers": {
    "songbook": {
      "url": "http://localhost:3001/sse",
      "headers": {
        "Authorization": "Bearer sbk_your_key_here"
      }
    }
  }
}
```

---

## Scripts (mcp/package.json)

```json
{
  "scripts": {
    "start": "node src/index.js",
    "dev": "node --watch src/index.js"
  }
}
```

---

## Dependencies (mcp/package.json)

```
@modelcontextprotocol/sdk
zod
bcrypt
dotenv
better-sqlite3
drizzle-orm
```

Note: `better-sqlite3` and `drizzle-orm` are re-listed here even though they are in the parent project. The mcp subfolder has its own `package.json` and resolves them independently, but imports db code via relative path (`../../db/client.js`).

---

## Changes Required in songbook-api (PLAN.md additions)

1. **Add `api_keys` table** to `db/schema.js`
2. **Add `/apikeys` routes** to `src/routes/apikeys.js` (GET list, POST create, DELETE revoke)
3. Register apikeys routes in `src/index.js`

---

## Out of Scope (for now)

- API key expiry dates
- Per-key permission scopes (read-only keys vs read-write keys)
- Key usage audit log
- MCP Resources or Prompts (tools only for now)
