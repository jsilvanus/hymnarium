import { z } from 'zod';
import { db } from '../../db/client.js';
import { sessions, sessionSongs, songs } from '../../db/schema.js';
import { eq, asc } from 'drizzle-orm';
import { notFound, forbidden, validationError } from '../lib/errors.js';

function formatTs(ms) {
  return ms ? new Date(ms).toISOString() : null;
}

const createSessionSchema = z.object({
  name: z.string().min(1),
});

const addSongSchema = z.object({
  songId: z.string().uuid(),
  position: z.number().int().min(1),
});

export default async function sessionsRoutes(fastify) {
  // GET /sessions
  fastify.get('/sessions', { onRequest: [fastify.authenticate] }, async (request, reply) => {
    const userId = request.user.sub;
    const rows = db.select().from(sessions).where(eq(sessions.createdBy, userId)).all();
    return rows.map((s) => ({
      id: s.id,
      name: s.name,
      createdAt: formatTs(s.createdAt),
    }));
  });

  // POST /sessions
  fastify.post('/sessions', { onRequest: [fastify.authenticate] }, async (request, reply) => {
    const userId = request.user.sub;
    const parsed = createSessionSchema.safeParse(request.body);
    if (!parsed.success) {
      return validationError(reply, parsed.error.issues[0]?.message ?? 'Validation error');
    }

    const id = crypto.randomUUID();
    const now = Date.now();

    db.insert(sessions).values({
      id,
      name: parsed.data.name,
      createdBy: userId,
      createdAt: now,
    }).run();

    return reply.code(201).send({
      id,
      name: parsed.data.name,
      createdAt: formatTs(now),
    });
  });

  // GET /sessions/:id
  fastify.get('/sessions/:id', { onRequest: [fastify.authenticate] }, async (request, reply) => {
    const userId = request.user.sub;
    const session = db.select().from(sessions).where(eq(sessions.id, request.params.id)).get();

    if (!session) return notFound(reply, 'Session not found');
    if (session.createdBy !== userId) return forbidden(reply, 'Access denied');

    const songRows = db
      .select()
      .from(sessionSongs)
      .where(eq(sessionSongs.sessionId, request.params.id))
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
      id: session.id,
      name: session.name,
      createdAt: formatTs(session.createdAt),
      songs: songList,
    };
  });

  // POST /sessions/:id/songs
  fastify.post('/sessions/:id/songs', { onRequest: [fastify.authenticate] }, async (request, reply) => {
    const userId = request.user.sub;
    const session = db.select().from(sessions).where(eq(sessions.id, request.params.id)).get();

    if (!session) return notFound(reply, 'Session not found');
    if (session.createdBy !== userId) return forbidden(reply, 'Access denied');

    const parsed = addSongSchema.safeParse(request.body);
    if (!parsed.success) {
      return validationError(reply, parsed.error.issues[0]?.message ?? 'Validation error');
    }

    const song = db.select().from(songs).where(eq(songs.id, parsed.data.songId)).get();
    if (!song) return notFound(reply, 'Song not found');

    const id = crypto.randomUUID();
    const now = Date.now();

    db.insert(sessionSongs).values({
      id,
      sessionId: request.params.id,
      songId: parsed.data.songId,
      position: parsed.data.position,
      addedAt: now,
    }).run();

    return reply.code(201).send({
      id,
      sessionId: request.params.id,
      songId: parsed.data.songId,
      position: parsed.data.position,
      addedAt: formatTs(now),
    });
  });

  // DELETE /sessions/:id/songs/:ssid
  fastify.delete('/sessions/:id/songs/:ssid', { onRequest: [fastify.authenticate] }, async (request, reply) => {
    const userId = request.user.sub;
    const session = db.select().from(sessions).where(eq(sessions.id, request.params.id)).get();

    if (!session) return notFound(reply, 'Session not found');
    if (session.createdBy !== userId) return forbidden(reply, 'Access denied');

    const ss = db.select().from(sessionSongs).where(eq(sessionSongs.id, request.params.ssid)).get();
    if (!ss || ss.sessionId !== request.params.id) return notFound(reply, 'Session song not found');

    db.delete(sessionSongs).where(eq(sessionSongs.id, request.params.ssid)).run();
    return reply.code(204).send();
  });

  // GET /sessions/:id/report
  fastify.get('/sessions/:id/report', { onRequest: [fastify.authenticate] }, async (request, reply) => {
    const userId = request.user.sub;
    const session = db.select().from(sessions).where(eq(sessions.id, request.params.id)).get();

    if (!session) return notFound(reply, 'Session not found');
    if (session.createdBy !== userId) return forbidden(reply, 'Access denied');

    const songRows = db
      .select()
      .from(sessionSongs)
      .where(eq(sessionSongs.sessionId, request.params.id))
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
      sessionId: session.id,
      sessionName: session.name,
      createdAt: formatTs(session.createdAt),
      songs: reportSongs,
    };
  });
}
