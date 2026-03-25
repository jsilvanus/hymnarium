import { z } from 'zod';
import { db } from '../../db/client.js';
import { songs, notes, users } from '../../db/schema.js';
import { eq } from 'drizzle-orm';
import { notFound, forbidden, validationError } from '../lib/errors.js';

const copyrightStatusEnum = z.enum(['public_domain', 'copyright']);

const createSchema = z.object({
  versionLabel: z.string().min(1),
  content: z.string().min(1),
  copyrightStatus: copyrightStatusEnum,
  copyrightText: z.string().optional(),
});

const patchSchema = z.object({
  versionLabel: z.string().min(1).optional(),
  content: z.string().min(1).optional(),
  copyrightStatus: copyrightStatusEnum.optional(),
  copyrightText: z.string().nullable().optional(),
});

function formatTs(ms) {
  return ms ? new Date(ms).toISOString() : null;
}

export default async function notesRoutes(fastify) {
  // POST /songs/:id/notes
  fastify.post('/songs/:id/notes', { onRequest: [fastify.authenticate] }, async (request, reply) => {
    const userId = request.user.sub;
    const song = db.select().from(songs).where(eq(songs.id, request.params.id)).get();

    if (!song) return notFound(reply, 'Song not found');
    if (!song.isPublic && song.createdBy !== userId) return forbidden(reply, 'Access denied');

    const parsed = createSchema.safeParse(request.body);
    if (!parsed.success) {
      return validationError(reply, parsed.error.issues[0]?.message ?? 'Validation error');
    }
    const data = parsed.data;

    const id = crypto.randomUUID();
    const now = Date.now();

    db.insert(notes).values({
      id,
      songId: request.params.id,
      versionLabel: data.versionLabel,
      content: data.content,
      copyrightStatus: data.copyrightStatus,
      copyrightText: data.copyrightText ?? null,
      createdBy: userId,
      createdAt: now,
    }).run();

    const createdByUser = db.select().from(users).where(eq(users.id, userId)).get();

    return reply.code(201).send({
      id,
      versionLabel: data.versionLabel,
      content: data.content,
      copyrightStatus: data.copyrightStatus,
      copyrightText: data.copyrightText ?? null,
      createdBy: { id: userId, username: createdByUser.username },
      createdAt: formatTs(now),
    });
  });

  // PATCH /songs/:id/notes/:nid
  fastify.patch('/songs/:id/notes/:nid', { onRequest: [fastify.authenticate] }, async (request, reply) => {
    const userId = request.user.sub;
    const song = db.select().from(songs).where(eq(songs.id, request.params.id)).get();
    if (!song) return notFound(reply, 'Song not found');

    const note = db.select().from(notes).where(eq(notes.id, request.params.nid)).get();
    if (!note || note.songId !== request.params.id) return notFound(reply, 'Note not found');
    if (note.createdBy !== userId) return forbidden(reply, 'Only the owner can update this note');

    const parsed = patchSchema.safeParse(request.body);
    if (!parsed.success) {
      return validationError(reply, parsed.error.issues[0]?.message ?? 'Validation error');
    }
    const data = parsed.data;

    const updates = {};
    if (data.versionLabel !== undefined) updates.versionLabel = data.versionLabel;
    if (data.content !== undefined) updates.content = data.content;
    if (data.copyrightStatus !== undefined) updates.copyrightStatus = data.copyrightStatus;
    if (data.copyrightText !== undefined) updates.copyrightText = data.copyrightText;

    db.update(notes).set(updates).where(eq(notes.id, request.params.nid)).run();

    const updated = db.select().from(notes).where(eq(notes.id, request.params.nid)).get();
    const createdByUser = db.select().from(users).where(eq(users.id, updated.createdBy)).get();

    return {
      id: updated.id,
      versionLabel: updated.versionLabel,
      content: updated.content,
      copyrightStatus: updated.copyrightStatus,
      copyrightText: updated.copyrightText ?? null,
      createdBy: { id: createdByUser.id, username: createdByUser.username },
      createdAt: formatTs(updated.createdAt),
    };
  });

  // DELETE /songs/:id/notes/:nid
  fastify.delete('/songs/:id/notes/:nid', { onRequest: [fastify.authenticate] }, async (request, reply) => {
    const userId = request.user.sub;
    const note = db.select().from(notes).where(eq(notes.id, request.params.nid)).get();

    if (!note || note.songId !== request.params.id) return notFound(reply, 'Note not found');
    if (note.createdBy !== userId) return forbidden(reply, 'Only the owner can delete this note');

    db.delete(notes).where(eq(notes.id, request.params.nid)).run();
    return reply.code(204).send();
  });
}
