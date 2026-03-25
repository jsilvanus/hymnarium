import { z } from 'zod';
import { db } from '../../../db/client.js';
import { songs, lyrics, notes, users } from '../../../db/schema.js';
import { eq } from 'drizzle-orm';

const copyrightStatusEnum = z.enum(['public_domain', 'copyright']);

function formatTs(ms) {
  return ms ? new Date(ms).toISOString() : null;
}

function getUser(id) {
  if (!id) return null;
  const u = db.select().from(users).where(eq(users.id, id)).get();
  return u ? { id: u.id, username: u.username } : null;
}

function err(message, code) {
  return {
    isError: true,
    content: [{ type: 'text', text: JSON.stringify({ error: message, code }) }],
  };
}

export function registerSongWriteTools(server, user) {
  server.tool(
    'songbook_create_song',
    {
      description: 'Create a new song',
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
    },
    {
      title: z.string().min(1).describe('Song title'),
      author: z.string().optional().describe('Author name'),
      is_public: z.boolean().optional().describe('Default: false'),
      copyright_status: copyrightStatusEnum.describe('"public_domain" or "copyright"'),
      copyright_text: z.string().optional().describe('Human-readable copyright e.g. "© 2001 SLEY"'),
    },
    async ({ title, author, is_public = false, copyright_status, copyright_text }) => {
      const id = crypto.randomUUID();
      const now = Date.now();

      db.insert(songs).values({
        id,
        title,
        author: author ?? null,
        isPublic: is_public ? 1 : 0,
        copyrightStatus: copyright_status,
        copyrightText: copyright_text ?? null,
        createdBy: user.id,
        createdAt: now,
      }).run();

      return {
        content: [{
          type: 'text',
          text: JSON.stringify({
            id,
            title,
            author: author ?? null,
            isPublic: is_public,
            copyrightStatus: copyright_status,
            copyrightText: copyright_text ?? null,
            createdBy: { id: user.id, username: user.username },
            createdAt: formatTs(now),
            updatedBy: null,
            updatedAt: null,
          }),
        }],
      };
    }
  );

  server.tool(
    'songbook_update_song',
    {
      description: 'Update song metadata. Only the song owner can update.',
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
    },
    {
      id: z.string().describe('Song UUID'),
      title: z.string().min(1).optional().describe('New title'),
      author: z.string().nullable().optional().describe('New author'),
      is_public: z.boolean().optional().describe('Change visibility'),
      copyright_status: copyrightStatusEnum.optional().describe('"public_domain" or "copyright"'),
      copyright_text: z.string().nullable().optional().describe('New copyright text'),
    },
    async ({ id, title, author, is_public, copyright_status, copyright_text }) => {
      const song = db.select().from(songs).where(eq(songs.id, id)).get();
      if (!song) return err('Song not found', 'NOT_FOUND');
      if (song.createdBy !== user.id) return err('Only the owner can update this song', 'FORBIDDEN');

      const updates = { updatedBy: user.id, updatedAt: Date.now() };
      if (title !== undefined) updates.title = title;
      if (author !== undefined) updates.author = author;
      if (is_public !== undefined) updates.isPublic = is_public ? 1 : 0;
      if (copyright_status !== undefined) updates.copyrightStatus = copyright_status;
      if (copyright_text !== undefined) updates.copyrightText = copyright_text;

      db.update(songs).set(updates).where(eq(songs.id, id)).run();

      const updated = db.select().from(songs).where(eq(songs.id, id)).get();

      return {
        content: [{
          type: 'text',
          text: JSON.stringify({
            id: updated.id,
            title: updated.title,
            author: updated.author ?? null,
            isPublic: updated.isPublic === 1,
            copyrightStatus: updated.copyrightStatus,
            copyrightText: updated.copyrightText ?? null,
            createdBy: getUser(updated.createdBy),
            createdAt: formatTs(updated.createdAt),
            updatedBy: getUser(updated.updatedBy),
            updatedAt: formatTs(updated.updatedAt),
          }),
        }],
      };
    }
  );

  server.tool(
    'songbook_add_lyrics',
    {
      description: 'Add a lyrics version to an existing song',
      annotations: { readOnlyHint: false, destructiveHint: false },
    },
    {
      song_id: z.string().describe('Song UUID'),
      version_label: z.string().min(1).describe('e.g. "original", "sv-translation"'),
      language: z.string().min(1).describe('BCP-47 e.g. "fi", "sv", "en"'),
      stanzas: z.array(z.string()).min(1).describe('Array of strings, each stanza has lines joined by \\n'),
      stanza_headings: z.array(z.string().nullable()).optional().describe('Optional array same length as stanzas'),
      copyright_status: copyrightStatusEnum.describe('"public_domain" or "copyright"'),
      copyright_text: z.string().optional().describe('Human-readable copyright info'),
    },
    async ({ song_id, version_label, language, stanzas, stanza_headings, copyright_status, copyright_text }) => {
      const song = db.select().from(songs).where(eq(songs.id, song_id)).get();
      if (!song) return err('Song not found', 'NOT_FOUND');
      if (!song.isPublic && song.createdBy !== user.id) return err('Access denied', 'FORBIDDEN');

      if (stanza_headings !== undefined && stanza_headings.length !== stanzas.length) {
        return err('stanza_headings must be the same length as stanzas', 'VALIDATION_ERROR');
      }

      const id = crypto.randomUUID();
      const now = Date.now();

      db.insert(lyrics).values({
        id,
        songId: song_id,
        versionLabel: version_label,
        language,
        stanzas: JSON.stringify(stanzas),
        stanzaHeadings: stanza_headings ? JSON.stringify(stanza_headings) : null,
        copyrightStatus: copyright_status,
        copyrightText: copyright_text ?? null,
        createdBy: user.id,
        createdAt: now,
      }).run();

      return {
        content: [{
          type: 'text',
          text: JSON.stringify({
            id,
            versionLabel: version_label,
            language,
            stanzas,
            stanzaHeadings: stanza_headings ?? null,
            copyrightStatus: copyright_status,
            copyrightText: copyright_text ?? null,
            createdBy: { id: user.id, username: user.username },
            createdAt: formatTs(now),
          }),
        }],
      };
    }
  );

  server.tool(
    'songbook_add_note',
    {
      description: 'Add a note version to an existing song',
      annotations: { readOnlyHint: false, destructiveHint: false },
    },
    {
      song_id: z.string().describe('Song UUID'),
      version_label: z.string().min(1).describe('e.g. "liturgical", "performance"'),
      content: z.string().min(1).describe('Freeform note text'),
      copyright_status: copyrightStatusEnum.describe('"public_domain" or "copyright"'),
      copyright_text: z.string().optional().describe('Human-readable copyright info'),
    },
    async ({ song_id, version_label, content, copyright_status, copyright_text }) => {
      const song = db.select().from(songs).where(eq(songs.id, song_id)).get();
      if (!song) return err('Song not found', 'NOT_FOUND');
      if (!song.isPublic && song.createdBy !== user.id) return err('Access denied', 'FORBIDDEN');

      const id = crypto.randomUUID();
      const now = Date.now();

      db.insert(notes).values({
        id,
        songId: song_id,
        versionLabel: version_label,
        content,
        copyrightStatus: copyright_status,
        copyrightText: copyright_text ?? null,
        createdBy: user.id,
        createdAt: now,
      }).run();

      return {
        content: [{
          type: 'text',
          text: JSON.stringify({
            id,
            versionLabel: version_label,
            content,
            copyrightStatus: copyright_status,
            copyrightText: copyright_text ?? null,
            createdBy: { id: user.id, username: user.username },
            createdAt: formatTs(now),
          }),
        }],
      };
    }
  );
}
