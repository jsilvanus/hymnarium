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

export function registerSessionReadTools(server, user) {
  server.tool(
    'songbook_list_sessions',
    {
      description: 'List sessions created by the authenticated user',
      annotations: { readOnlyHint: true },
    },
    {
      limit: z.number().int().min(1).max(200).optional().describe('Default 20'),
      offset: z.number().int().min(0).optional().describe('Default 0'),
    },
    async ({ limit = 20, offset = 0 }) => {
      const allRows = db
        .select()
        .from(sessions)
        .where(eq(sessions.createdBy, user.id))
        .all();

      const paginated = allRows.slice(offset, offset + limit);

      const result = paginated.map((s) => {
        const songCount = db
          .select()
          .from(sessionSongs)
          .where(eq(sessionSongs.sessionId, s.id))
          .all().length;
        return {
          id: s.id,
          name: s.name,
          createdAt: formatTs(s.createdAt),
          songCount,
        };
      });

      return {
        content: [{
          type: 'text',
          text: JSON.stringify({ sessions: result, total: allRows.length }),
        }],
      };
    }
  );

  server.tool(
    'songbook_get_session',
    {
      description: 'Get full session with ordered song list',
      annotations: { readOnlyHint: true },
    },
    {
      id: z.string().describe('Session UUID'),
    },
    async ({ id }) => {
      const session = db.select().from(sessions).where(eq(sessions.id, id)).get();
      if (!session) return err('Session not found', 'NOT_FOUND');
      if (session.createdBy !== user.id) return err('Access denied', 'FORBIDDEN');

      const songRows = db
        .select()
        .from(sessionSongs)
        .where(eq(sessionSongs.sessionId, id))
        .orderBy(asc(sessionSongs.position))
        .all();

      const songList = songRows.map((ss) => {
        const song = db.select().from(songs).where(eq(songs.id, ss.songId)).get();
        return {
          id: ss.id,
          position: ss.position,
          addedAt: formatTs(ss.addedAt),
          song: song
            ? {
                id: song.id,
                title: song.title,
                author: song.author ?? null,
                isPublic: song.isPublic === 1,
                copyrightStatus: song.copyrightStatus,
                copyrightText: song.copyrightText ?? null,
              }
            : null,
        };
      });

      return {
        content: [{
          type: 'text',
          text: JSON.stringify({
            id: session.id,
            name: session.name,
            createdAt: formatTs(session.createdAt),
            songs: songList,
          }),
        }],
      };
    }
  );

  server.tool(
    'songbook_get_session_report',
    {
      description: 'Get copyright-friendly usage report for a session, suitable for service bulletins',
      annotations: { readOnlyHint: true },
    },
    {
      id: z.string().describe('Session UUID'),
    },
    async ({ id }) => {
      const session = db.select().from(sessions).where(eq(sessions.id, id)).get();
      if (!session) return err('Session not found', 'NOT_FOUND');
      if (session.createdBy !== user.id) return err('Access denied', 'FORBIDDEN');

      const songRows = db
        .select()
        .from(sessionSongs)
        .where(eq(sessionSongs.sessionId, id))
        .orderBy(asc(sessionSongs.position))
        .all();

      const reportSongs = songRows.map((ss) => {
        const song = db.select().from(songs).where(eq(songs.id, ss.songId)).get();
        return {
          position: ss.position,
          title: song?.title ?? '(unknown)',
          author: song?.author ?? null,
          copyrightStatus: song?.copyrightStatus ?? null,
          copyrightText: song?.copyrightText ?? null,
        };
      });

      return {
        content: [{
          type: 'text',
          text: JSON.stringify({
            sessionId: session.id,
            sessionName: session.name,
            createdAt: formatTs(session.createdAt),
            songs: reportSongs,
          }),
        }],
      };
    }
  );
}
