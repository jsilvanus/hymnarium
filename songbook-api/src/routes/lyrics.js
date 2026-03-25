import { z } from 'zod';
import { db } from '../../db/client.js';
import { songs, lyrics, users } from '../../db/schema.js';
import { eq } from 'drizzle-orm';
import { notFound, forbidden, validationError } from '../lib/errors.js';

const copyrightStatusEnum = z.enum(['public_domain', 'copyright']);

const createSchema = z.object({
  versionLabel: z.string().min(1),
  language: z.string().min(1),
  stanzas: z.array(z.string()).min(1),
  stanzaHeadings: z.array(z.string().nullable()).optional(),
  copyrightStatus: copyrightStatusEnum,
  copyrightText: z.string().optional(),
});

const patchSchema = z.object({
  versionLabel: z.string().min(1).optional(),
  language: z.string().min(1).optional(),
  stanzas: z.array(z.string()).min(1).optional(),
  stanzaHeadings: z.array(z.string().nullable()).nullable().optional(),
  copyrightStatus: copyrightStatusEnum.optional(),
  copyrightText: z.string().nullable().optional(),
});

function formatTs(ms) {
  return ms ? new Date(ms).toISOString() : null;
}

export default async function lyricsRoutes(fastify) {
  // POST /songs/:id/lyrics
  fastify.post('/songs/:id/lyrics', { onRequest: [fastify.authenticate] }, async (request, reply) => {
    const userId = request.user.sub;
    const song = db.select().from(songs).where(eq(songs.id, request.params.id)).get();

    if (!song) return notFound(reply, 'Song not found');
    if (!song.isPublic && song.createdBy !== userId) return forbidden(reply, 'Access denied');

    const parsed = createSchema.safeParse(request.body);
    if (!parsed.success) {
      return validationError(reply, parsed.error.issues[0]?.message ?? 'Validation error');
    }
    const data = parsed.data;

    if (data.stanzaHeadings !== undefined && data.stanzaHeadings.length !== data.stanzas.length) {
      return validationError(reply, 'stanzaHeadings must be the same length as stanzas');
    }

    const id = crypto.randomUUID();
    const now = Date.now();

    db.insert(lyrics).values({
      id,
      songId: request.params.id,
      versionLabel: data.versionLabel,
      language: data.language,
      stanzas: JSON.stringify(data.stanzas),
      stanzaHeadings: data.stanzaHeadings ? JSON.stringify(data.stanzaHeadings) : null,
      copyrightStatus: data.copyrightStatus,
      copyrightText: data.copyrightText ?? null,
      createdBy: userId,
      createdAt: now,
    }).run();

    const createdByUser = db.select().from(users).where(eq(users.id, userId)).get();

    return reply.code(201).send({
      id,
      versionLabel: data.versionLabel,
      language: data.language,
      stanzas: data.stanzas,
      stanzaHeadings: data.stanzaHeadings ?? null,
      copyrightStatus: data.copyrightStatus,
      copyrightText: data.copyrightText ?? null,
      createdBy: { id: userId, username: createdByUser.username },
      createdAt: formatTs(now),
    });
  });

  // PATCH /songs/:id/lyrics/:lid
  fastify.patch('/songs/:id/lyrics/:lid', { onRequest: [fastify.authenticate] }, async (request, reply) => {
    const userId = request.user.sub;
    const song = db.select().from(songs).where(eq(songs.id, request.params.id)).get();
    if (!song) return notFound(reply, 'Song not found');

    const lyric = db.select().from(lyrics).where(eq(lyrics.id, request.params.lid)).get();
    if (!lyric || lyric.songId !== request.params.id) return notFound(reply, 'Lyrics not found');
    if (lyric.createdBy !== userId) return forbidden(reply, 'Only the owner can update this lyrics version');

    const parsed = patchSchema.safeParse(request.body);
    if (!parsed.success) {
      return validationError(reply, parsed.error.issues[0]?.message ?? 'Validation error');
    }
    const data = parsed.data;

    const currentStanzas = data.stanzas ?? JSON.parse(lyric.stanzas);
    if (data.stanzaHeadings !== undefined && data.stanzaHeadings !== null &&
        data.stanzaHeadings.length !== currentStanzas.length) {
      return validationError(reply, 'stanzaHeadings must be the same length as stanzas');
    }

    const updates = {};
    if (data.versionLabel !== undefined) updates.versionLabel = data.versionLabel;
    if (data.language !== undefined) updates.language = data.language;
    if (data.stanzas !== undefined) updates.stanzas = JSON.stringify(data.stanzas);
    if (data.stanzaHeadings !== undefined) {
      updates.stanzaHeadings = data.stanzaHeadings ? JSON.stringify(data.stanzaHeadings) : null;
    }
    if (data.copyrightStatus !== undefined) updates.copyrightStatus = data.copyrightStatus;
    if (data.copyrightText !== undefined) updates.copyrightText = data.copyrightText;

    db.update(lyrics).set(updates).where(eq(lyrics.id, request.params.lid)).run();

    const updated = db.select().from(lyrics).where(eq(lyrics.id, request.params.lid)).get();
    const createdByUser = db.select().from(users).where(eq(users.id, updated.createdBy)).get();

    return {
      id: updated.id,
      versionLabel: updated.versionLabel,
      language: updated.language,
      stanzas: JSON.parse(updated.stanzas),
      stanzaHeadings: updated.stanzaHeadings ? JSON.parse(updated.stanzaHeadings) : null,
      copyrightStatus: updated.copyrightStatus,
      copyrightText: updated.copyrightText ?? null,
      createdBy: { id: createdByUser.id, username: createdByUser.username },
      createdAt: formatTs(updated.createdAt),
    };
  });

  // DELETE /songs/:id/lyrics/:lid
  fastify.delete('/songs/:id/lyrics/:lid', { onRequest: [fastify.authenticate] }, async (request, reply) => {
    const userId = request.user.sub;
    const lyric = db.select().from(lyrics).where(eq(lyrics.id, request.params.lid)).get();

    if (!lyric || lyric.songId !== request.params.id) return notFound(reply, 'Lyrics not found');
    if (lyric.createdBy !== userId) return forbidden(reply, 'Only the owner can delete this lyrics version');

    db.delete(lyrics).where(eq(lyrics.id, request.params.lid)).run();
    return reply.code(204).send();
  });
}
