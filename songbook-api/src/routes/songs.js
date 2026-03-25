import { z } from 'zod';
import { db } from '../../db/client.js';
import { songs, users, lyrics, notes, sessionSongs } from '../../db/schema.js';
import { eq, and, or, like, sql } from 'drizzle-orm';
import { notFound, forbidden, conflict, validationError } from '../lib/errors.js';

const copyrightStatusEnum = z.enum(['public_domain', 'copyright']);

const createSchema = z.object({
  title: z.string().min(1),
  author: z.string().optional(),
  isPublic: z.boolean().default(false),
  copyrightStatus: copyrightStatusEnum,
  copyrightText: z.string().optional(),
});

const patchSchema = z.object({
  title: z.string().min(1).optional(),
  author: z.string().nullable().optional(),
  isPublic: z.boolean().optional(),
  copyrightStatus: copyrightStatusEnum.optional(),
  copyrightText: z.string().nullable().optional(),
});

function formatTs(ms) {
  return ms ? new Date(ms).toISOString() : null;
}

function formatSong(song, createdByUser, updatedByUser, lyricsRows, notesRows) {
  return {
    id: song.id,
    title: song.title,
    author: song.author ?? null,
    isPublic: song.isPublic === 1,
    copyrightStatus: song.copyrightStatus,
    copyrightText: song.copyrightText ?? null,
    createdBy: createdByUser ? { id: createdByUser.id, username: createdByUser.username } : null,
    createdAt: formatTs(song.createdAt),
    updatedBy: updatedByUser ? { id: updatedByUser.id, username: updatedByUser.username } : null,
    updatedAt: formatTs(song.updatedAt),
    lyrics: lyricsRows ?? [],
    notes: notesRows ?? [],
  };
}

function formatLyricRow(row, createdByUser) {
  return {
    id: row.id,
    versionLabel: row.versionLabel,
    language: row.language,
    stanzas: JSON.parse(row.stanzas),
    stanzaHeadings: row.stanzaHeadings ? JSON.parse(row.stanzaHeadings) : null,
    copyrightStatus: row.copyrightStatus,
    copyrightText: row.copyrightText ?? null,
    createdBy: createdByUser ? { id: createdByUser.id, username: createdByUser.username } : null,
    createdAt: formatTs(row.createdAt),
  };
}

function formatNoteRow(row, createdByUser) {
  return {
    id: row.id,
    versionLabel: row.versionLabel,
    content: row.content,
    copyrightStatus: row.copyrightStatus,
    copyrightText: row.copyrightText ?? null,
    createdBy: createdByUser ? { id: createdByUser.id, username: createdByUser.username } : null,
    createdAt: formatTs(row.createdAt),
  };
}

async function getSongWithDetails(songId, userId) {
  const song = db.select().from(songs).where(eq(songs.id, songId)).get();
  if (!song) return null;

  if (!song.isPublic && song.createdBy !== userId) return 'forbidden';

  const createdByUser = db.select().from(users).where(eq(users.id, song.createdBy)).get();
  const updatedByUser = song.updatedBy
    ? db.select().from(users).where(eq(users.id, song.updatedBy)).get()
    : null;

  const lyricsRows = db.select().from(lyrics).where(eq(lyrics.songId, songId)).all();
  const notesRows = db.select().from(notes).where(eq(notes.songId, songId)).all();

  const lyricsFormatted = lyricsRows.map((l) => {
    const u = db.select().from(users).where(eq(users.id, l.createdBy)).get();
    return formatLyricRow(l, u);
  });
  const notesFormatted = notesRows.map((n) => {
    const u = db.select().from(users).where(eq(users.id, n.createdBy)).get();
    return formatNoteRow(n, u);
  });

  return formatSong(song, createdByUser, updatedByUser, lyricsFormatted, notesFormatted);
}

export default async function songsRoutes(fastify) {
  const auth = { onRequest: [fastify.authenticate] };

  // GET /songs
  fastify.get('/songs', { onRequest: [fastify.authenticate] }, async (request, reply) => {
    const userId = request.user.sub;
    const { public: publicOnly, q } = request.query;

    let query = db.select().from(songs);

    const conditions = [];

    if (publicOnly === 'true') {
      conditions.push(eq(songs.isPublic, 1));
    } else {
      // All public + own private
      conditions.push(
        or(eq(songs.isPublic, 1), eq(songs.createdBy, userId))
      );
    }

    if (q) {
      conditions.push(like(songs.title, `%${q}%`));
    }

    const rows = conditions.length
      ? query.where(and(...conditions)).all()
      : query.all();

    return rows.map((song) => ({
      id: song.id,
      title: song.title,
      author: song.author ?? null,
      isPublic: song.isPublic === 1,
      copyrightStatus: song.copyrightStatus,
      copyrightText: song.copyrightText ?? null,
      createdAt: formatTs(song.createdAt),
      updatedAt: formatTs(song.updatedAt),
    }));
  });

  // GET /songs/:id
  fastify.get('/songs/:id', { onRequest: [fastify.authenticate] }, async (request, reply) => {
    const userId = request.user.sub;
    const result = await getSongWithDetails(request.params.id, userId);

    if (result === null) return notFound(reply, 'Song not found');
    if (result === 'forbidden') return forbidden(reply, 'Access denied');

    return result;
  });

  // POST /songs
  fastify.post('/songs', { onRequest: [fastify.authenticate] }, async (request, reply) => {
    const parsed = createSchema.safeParse(request.body);
    if (!parsed.success) {
      return validationError(reply, parsed.error.issues[0]?.message ?? 'Validation error');
    }
    const data = parsed.data;
    const userId = request.user.sub;

    const id = crypto.randomUUID();
    const now = Date.now();

    db.insert(songs).values({
      id,
      title: data.title,
      author: data.author ?? null,
      isPublic: data.isPublic ? 1 : 0,
      copyrightStatus: data.copyrightStatus,
      copyrightText: data.copyrightText ?? null,
      createdBy: userId,
      createdAt: now,
    }).run();

    const result = await getSongWithDetails(id, userId);
    return reply.code(201).send(result);
  });

  // PATCH /songs/:id
  fastify.patch('/songs/:id', { onRequest: [fastify.authenticate] }, async (request, reply) => {
    const userId = request.user.sub;
    const song = db.select().from(songs).where(eq(songs.id, request.params.id)).get();

    if (!song) return notFound(reply, 'Song not found');
    if (song.createdBy !== userId) return forbidden(reply, 'Only the owner can update this song');

    const parsed = patchSchema.safeParse(request.body);
    if (!parsed.success) {
      return validationError(reply, parsed.error.issues[0]?.message ?? 'Validation error');
    }
    const data = parsed.data;
    const updates = { updatedBy: userId, updatedAt: Date.now() };

    if (data.title !== undefined) updates.title = data.title;
    if (data.author !== undefined) updates.author = data.author;
    if (data.isPublic !== undefined) updates.isPublic = data.isPublic ? 1 : 0;
    if (data.copyrightStatus !== undefined) updates.copyrightStatus = data.copyrightStatus;
    if (data.copyrightText !== undefined) updates.copyrightText = data.copyrightText;

    db.update(songs).set(updates).where(eq(songs.id, request.params.id)).run();

    const result = await getSongWithDetails(request.params.id, userId);
    return result;
  });

  // DELETE /songs/:id
  fastify.delete('/songs/:id', { onRequest: [fastify.authenticate] }, async (request, reply) => {
    const userId = request.user.sub;
    const song = db.select().from(songs).where(eq(songs.id, request.params.id)).get();

    if (!song) return notFound(reply, 'Song not found');
    if (song.createdBy !== userId) return forbidden(reply, 'Only the owner can delete this song');

    const inSession = db.select().from(sessionSongs).where(eq(sessionSongs.songId, request.params.id)).get();
    if (inSession) {
      return conflict(reply, 'Song is referenced in one or more sessions and cannot be deleted');
    }

    db.delete(lyrics).where(eq(lyrics.songId, request.params.id)).run();
    db.delete(notes).where(eq(notes.songId, request.params.id)).run();
    db.delete(songs).where(eq(songs.id, request.params.id)).run();

    return reply.code(204).send();
  });
}
