import { z } from 'zod';
import { db } from '../../../db/client.js';
import { sessions, sessionSongs, songs } from '../../../db/schema.js';
import { eq, asc } from 'drizzle-orm';

function formatTs(ms) {
  return ms ? new Date(ms).toISOString() : null;
}

function err(message, code) {
  return {
    isError: true,
    content: [{ type: 'text', text: JSON.stringify({ error: message, code }) }],
  };
}

export function registerSessionWriteTools(server, user) {
  server.tool(
    'songbook_create_session',
    {
      description: 'Create a new session',
      annotations: { readOnlyHint: false, destructiveHint: false },
    },
    {
      name: z.string().min(1).describe('Session name e.g. "Palmusunnuntai 2025-04-13"'),
    },
    async ({ name }) => {
      const id = crypto.randomUUID();
      const now = Date.now();

      db.insert(sessions).values({
        id,
        name,
        createdBy: user.id,
        createdAt: now,
      }).run();

      return {
        content: [{
          type: 'text',
          text: JSON.stringify({ id, name, createdAt: formatTs(now) }),
        }],
      };
    }
  );

  server.tool(
    'songbook_add_song_to_session',
    {
      description: 'Add a song to a session at a given position',
      annotations: { readOnlyHint: false, destructiveHint: false },
    },
    {
      session_id: z.string().describe('Session UUID'),
      song_id: z.string().describe('Song UUID'),
      position: z.number().int().min(1).describe('Order position in session (1-based)'),
    },
    async ({ session_id, song_id, position }) => {
      const session = db.select().from(sessions).where(eq(sessions.id, session_id)).get();
      if (!session) return err('Session not found', 'NOT_FOUND');
      if (session.createdBy !== user.id) return err('Access denied', 'FORBIDDEN');

      const song = db.select().from(songs).where(eq(songs.id, song_id)).get();
      if (!song) return err('Song not found', 'NOT_FOUND');

      const id = crypto.randomUUID();
      const now = Date.now();

      db.insert(sessionSongs).values({
        id,
        sessionId: session_id,
        songId: song_id,
        position,
        addedAt: now,
      }).run();

      // Return updated song list
      const songRows = db
        .select()
        .from(sessionSongs)
        .where(eq(sessionSongs.sessionId, session_id))
        .orderBy(asc(sessionSongs.position))
        .all();

      const songList = songRows.map((ss) => {
        const s = db.select().from(songs).where(eq(songs.id, ss.songId)).get();
        return {
          id: ss.id,
          position: ss.position,
          song: s ? { id: s.id, title: s.title, author: s.author ?? null } : null,
        };
      });

      return {
        content: [{
          type: 'text',
          text: JSON.stringify({ sessionId: session_id, songs: songList }),
        }],
      };
    }
  );

  server.tool(
    'songbook_remove_song_from_session',
    {
      description: 'Remove a song from a session',
      annotations: { readOnlyHint: false, destructiveHint: true },
    },
    {
      session_id: z.string().describe('Session UUID'),
      session_song_id: z.string().describe('session_songs row UUID'),
    },
    async ({ session_id, session_song_id }) => {
      const session = db.select().from(sessions).where(eq(sessions.id, session_id)).get();
      if (!session) return err('Session not found', 'NOT_FOUND');
      if (session.createdBy !== user.id) return err('Access denied', 'FORBIDDEN');

      const ss = db.select().from(sessionSongs).where(eq(sessionSongs.id, session_song_id)).get();
      if (!ss || ss.sessionId !== session_id) return err('Session song not found', 'NOT_FOUND');

      db.delete(sessionSongs).where(eq(sessionSongs.id, session_song_id)).run();

      return {
        content: [{ type: 'text', text: JSON.stringify({ success: true }) }],
      };
    }
  );
}
