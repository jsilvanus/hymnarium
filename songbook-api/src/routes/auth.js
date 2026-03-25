import { z } from 'zod';
import bcrypt from 'bcrypt';
import { db } from '../../db/client.js';
import { users } from '../../db/schema.js';
import { eq } from 'drizzle-orm';
import { conflict, unauthorized, validationError } from '../lib/errors.js';

const bodySchema = z.object({
  username: z.string().min(1).max(64),
  password: z.string().min(1),
});

export default async function authRoutes(fastify) {
  fastify.post('/auth/register', async (request, reply) => {
    const parsed = bodySchema.safeParse(request.body);
    if (!parsed.success) {
      return validationError(reply, parsed.error.issues[0]?.message ?? 'Validation error');
    }
    const { username, password } = parsed.data;

    const existing = db.select().from(users).where(eq(users.username, username)).get();
    if (existing) {
      return conflict(reply, 'Username already taken');
    }

    const passwordHash = await bcrypt.hash(password, 12);
    const id = crypto.randomUUID();
    const createdAt = Date.now();

    db.insert(users).values({ id, username, passwordHash, createdAt }).run();

    return reply.code(201).send({ id, username });
  });

  fastify.post('/auth/login', async (request, reply) => {
    const parsed = bodySchema.safeParse(request.body);
    if (!parsed.success) {
      return validationError(reply, parsed.error.issues[0]?.message ?? 'Validation error');
    }
    const { username, password } = parsed.data;

    const user = db.select().from(users).where(eq(users.username, username)).get();
    if (!user) {
      return unauthorized(reply, 'Invalid username or password');
    }

    const valid = await bcrypt.compare(password, user.passwordHash);
    if (!valid) {
      return unauthorized(reply, 'Invalid username or password');
    }

    const token = fastify.jwt.sign({ sub: user.id, username: user.username });
    return reply.send({ token });
  });
}
