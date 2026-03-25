import { randomBytes } from 'crypto';
import { z } from 'zod';
import bcrypt from 'bcrypt';
import { db } from '../../db/client.js';
import { apiKeys } from '../../db/schema.js';
import { eq, and, isNull } from 'drizzle-orm';
import { notFound, forbidden, validationError } from '../lib/errors.js';

function formatTs(ms) {
  return ms ? new Date(ms).toISOString() : null;
}

export default async function apiKeysRoutes(fastify) {
  // GET /apikeys — list own keys (no raw key values)
  fastify.get('/apikeys', { onRequest: [fastify.authenticate] }, async (request) => {
    const userId = request.user.sub;
    const rows = db.select().from(apiKeys).where(eq(apiKeys.userId, userId)).all();
    return rows.map((k) => ({
      id: k.id,
      label: k.label,
      createdAt: formatTs(k.createdAt),
      lastUsedAt: formatTs(k.lastUsedAt),
      revoked: k.revokedAt !== null,
    }));
  });

  // POST /apikeys — generate new key, return raw key ONCE
  fastify.post('/apikeys', { onRequest: [fastify.authenticate] }, async (request, reply) => {
    const parsed = z.object({ label: z.string().min(1).max(100) }).safeParse(request.body);
    if (!parsed.success) {
      return validationError(reply, parsed.error.issues[0]?.message ?? 'Validation error');
    }

    const userId = request.user.sub;
    const rawKey = `sbk_${randomBytes(32).toString('hex')}`;
    const keyHash = await bcrypt.hash(rawKey, 12);
    const id = crypto.randomUUID();
    const now = Date.now();

    db.insert(apiKeys).values({
      id,
      userId,
      keyHash,
      label: parsed.data.label,
      createdAt: now,
    }).run();

    return reply.code(201).send({
      id,
      label: parsed.data.label,
      key: rawKey,
      createdAt: formatTs(now),
    });
  });

  // DELETE /apikeys/:id — revoke a key
  fastify.delete('/apikeys/:id', { onRequest: [fastify.authenticate] }, async (request, reply) => {
    const userId = request.user.sub;
    const key = db.select().from(apiKeys).where(eq(apiKeys.id, request.params.id)).get();

    if (!key) return notFound(reply, 'API key not found');
    if (key.userId !== userId) return forbidden(reply, 'You do not own this API key');

    db.update(apiKeys).set({ revokedAt: Date.now() }).where(eq(apiKeys.id, request.params.id)).run();
    return reply.code(204).send();
  });
}
