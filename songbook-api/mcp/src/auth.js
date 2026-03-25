import bcrypt from 'bcrypt';
import { db } from '../../db/client.js';
import { apiKeys, users } from '../../db/schema.js';
import { eq, isNull } from 'drizzle-orm';

/**
 * Verify the Authorization: Bearer <key> header against stored API key hashes.
 * Returns the matching user row, or null if the key is missing/invalid/revoked.
 */
export async function verifyApiKey(req) {
  const authHeader = req.headers['authorization'];
  if (!authHeader?.startsWith('Bearer ')) return null;

  const rawKey = authHeader.slice(7).trim();
  if (!rawKey.startsWith('sbk_')) return null;

  const activeKeys = db
    .select()
    .from(apiKeys)
    .where(isNull(apiKeys.revokedAt))
    .all();

  for (const key of activeKeys) {
    const match = await bcrypt.compare(rawKey, key.keyHash);
    if (match) {
      db.update(apiKeys)
        .set({ lastUsedAt: Date.now() })
        .where(eq(apiKeys.id, key.id))
        .run();

      const user = db.select().from(users).where(eq(users.id, key.userId)).get();
      return user ?? null;
    }
  }

  return null;
}
