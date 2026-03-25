import { z } from 'zod';
import { db } from '../../../db/client.js';
import { songs, lyrics, notes, users } from '../../../db/schema.js';
import { eq, and, or, like } from 'drizzle-orm';

function formatTs(ms) {
  return ms ? new Date(ms).toISOString() : null;
}

function getUser(id) {
  if (!id) return null;
  const u = db.select().from(users).where(eq(users.id, id)).get();
  return u ? { id: u.id, username: u.username } : null;
}

function formatLyric(row) {
  return {
    id: row.id,
    versionLabel: row.versionLabel,
    language: row.language,
    stanzas: JSON.parse(row.stanzas),
    stanzaHeadings: row.stanzaHeadings ? JSON.parse(row.stanzaHeadings) : null,
    copyrightStatus: row.copyrightStatus,
    copyrightText: row.copyrightText ?? null,
    createdBy: getUser(row.createdBy),
    createdAt: formatTs(row.createdAt),
  };
}

function formatNote(row) {
  return {
    id: row.id,
    versionLabel: row.versionLabel,
    content: row.content,
    copyrightStatus: row.copyrightStatus,
    copyrightText: row.copyrightText ?? null,
    createdBy: getUser(row.createdBy),
    createdAt: formatTs(row.createdAt),
  };
}

function fullSong(song, userId) {
  if (!song) return null;
  if (!song.isPublic && song.createdBy !== userId) return 'forbidden';

  const lyricsRows = db.select().from(lyrics).where(eq(lyrics.songId, song.id)).all();
  const notesRows = db.select().from(notes).where(eq(notes.songId, song.id)).all();

  return {
    id: song.id,
    title: song.title,
    author: song.author ?? null,
    isPublic: song.isPublic === 1,
    copyrightStatus: song.copyrightStatus,
    copyrightText: song.copyrightText ?? null,
    createdBy: getUser(song.createdBy),
    createdAt: formatTs(song.createdAt),
    updatedBy: getUser(song.updatedBy),
    updatedAt: formatTs(song.updatedAt),
    lyrics: lyricsRows.map(formatLyric),
    notes: notesRows.map(formatNote),
  };
}

function err(message, code) {
  return {
    isError: true,
    content: [{ type: 'text', text: JSON.stringify({ error: message, code }) }],
  };
}

export function registerSongReadTools(server, user) {
  server.tool(
    'songbook_list_songs',
    {
      description: 'List songs accessible to the authenticated user (all public songs + own private songs)',
      annotations: { readOnlyHint: true },
    },
    {
      query: z.string().optional().describe('Title search string'),
      public: z.boolean().optional().describe('If true, return only public songs'),
      limit: z.number().int().min(1).max(200).optional().describe('Max results, default 50'),
      offset: z.number().int().min(0).optional().describe('Pagination offset, default 0'),
    },
    async ({ query, public: publicOnly, limit = 50, offset = 0 }) => {
      const conditions = [];

      if (publicOnly) {
        conditions.push(eq(songs.isPublic, 1));
      } else {
        conditions.push(or(eq(songs.isPublic, 1), eq(songs.createdBy, user.id)));
      }

      if (query) {
        conditions.push(like(songs.title, `%${query}%`));
      }

      const allRows = db
        .select()
        .from(songs)
        .where(and(...conditions))
        .all();

      const paginated = allRows.slice(offset, offset + limit);

      return {
        content: [{
          type: 'text',
          text: JSON.stringify({
            songs: paginated.map((s) => ({
              id: s.id,
              title: s.title,
              author: s.author ?? null,
              isPublic: s.isPublic === 1,
              copyrightStatus: s.copyrightStatus,
              copyrightText: s.copyrightText ?? null,
              createdBy: getUser(s.createdBy),
              createdAt: formatTs(s.createdAt),
              updatedAt: formatTs(s.updatedAt),
            })),
            total: allRows.length,
            limit,
            offset,
          }),
        }],
      };
    }
  );

  server.tool(
    'songbook_get_song',
    {
      description: 'Get full song details including all lyrics versions and notes',
      annotations: { readOnlyHint: true },
    },
    {
      id: z.string().describe('Song UUID'),
    },
    async ({ id }) => {
      const song = db.select().from(songs).where(eq(songs.id, id)).get();
      if (!song) return err('Song not found', 'NOT_FOUND');

      const result = fullSong(song, user.id);
      if (result === 'forbidden') return err('Access denied', 'FORBIDDEN');

      return { content: [{ type: 'text', text: JSON.stringify(result) }] };
    }
  );

  server.tool(
    'songbook_get_lyrics',
    {
      description: 'Get a specific lyrics version for a song',
      annotations: { readOnlyHint: true },
    },
    {
      song_id: z.string().describe('Song UUID'),
      lyrics_id: z.string().describe('Lyrics version UUID'),
    },
    async ({ song_id, lyrics_id }) => {
      const song = db.select().from(songs).where(eq(songs.id, song_id)).get();
      if (!song) return err('Song not found', 'NOT_FOUND');
      if (!song.isPublic && song.createdBy !== user.id) return err('Access denied', 'FORBIDDEN');

      const lyric = db.select().from(lyrics).where(eq(lyrics.id, lyrics_id)).get();
      if (!lyric || lyric.songId !== song_id) return err('Lyrics not found', 'NOT_FOUND');

      return { content: [{ type: 'text', text: JSON.stringify(formatLyric(lyric)) }] };
    }
  );
}
