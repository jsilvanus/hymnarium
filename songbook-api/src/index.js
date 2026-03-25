import 'dotenv/config';
import Fastify from 'fastify';
import { serializerCompiler, validatorCompiler } from 'fastify-type-provider-zod';

import authPlugin from './plugins/auth.js';
import authRoutes from './routes/auth.js';
import songsRoutes from './routes/songs.js';
import lyricsRoutes from './routes/lyrics.js';
import notesRoutes from './routes/notes.js';
import sessionsRoutes from './routes/sessions.js';
import apiKeysRoutes from './routes/apikeys.js';

const fastify = Fastify({ logger: true });

fastify.setValidatorCompiler(validatorCompiler);
fastify.setSerializerCompiler(serializerCompiler);

await fastify.register(authPlugin);

await fastify.register(authRoutes);
await fastify.register(songsRoutes);
await fastify.register(lyricsRoutes);
await fastify.register(notesRoutes);
await fastify.register(sessionsRoutes);
await fastify.register(apiKeysRoutes);

fastify.setErrorHandler((error, request, reply) => {
  fastify.log.error(error);
  if (error.statusCode) {
    return reply.code(error.statusCode).send({
      error: error.message,
      code: 'VALIDATION_ERROR',
    });
  }
  reply.code(500).send({ error: 'Internal server error', code: 'INTERNAL_ERROR' });
});

const port = Number(process.env.PORT ?? 3000);

try {
  await fastify.listen({ port, host: '0.0.0.0' });
} catch (err) {
  fastify.log.error(err);
  process.exit(1);
}
