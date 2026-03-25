export function notFound(reply, message = 'Not found') {
  return reply.code(404).send({ error: message, code: 'NOT_FOUND' });
}

export function unauthorized(reply, message = 'Unauthorized') {
  return reply.code(401).send({ error: message, code: 'UNAUTHORIZED' });
}

export function forbidden(reply, message = 'Forbidden') {
  return reply.code(403).send({ error: message, code: 'FORBIDDEN' });
}

export function conflict(reply, message = 'Conflict') {
  return reply.code(409).send({ error: message, code: 'CONFLICT' });
}

export function validationError(reply, message = 'Validation error') {
  return reply.code(400).send({ error: message, code: 'VALIDATION_ERROR' });
}
