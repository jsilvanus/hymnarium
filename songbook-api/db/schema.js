import { sqliteTable, text, integer } from 'drizzle-orm/sqlite-core';

export const users = sqliteTable('users', {
  id: text('id').primaryKey(),
  username: text('username').notNull().unique(),
  passwordHash: text('password_hash').notNull(),
  createdAt: integer('created_at').notNull(),
});

export const songs = sqliteTable('songs', {
  id: text('id').primaryKey(),
  title: text('title').notNull(),
  author: text('author'),
  isPublic: integer('is_public').notNull().default(0),
  copyrightStatus: text('copyright_status').notNull(),
  copyrightText: text('copyright_text'),
  createdBy: text('created_by').notNull().references(() => users.id),
  createdAt: integer('created_at').notNull(),
  updatedBy: text('updated_by').references(() => users.id),
  updatedAt: integer('updated_at'),
});

export const lyrics = sqliteTable('lyrics', {
  id: text('id').primaryKey(),
  songId: text('song_id').notNull().references(() => songs.id),
  versionLabel: text('version_label').notNull(),
  language: text('language').notNull(),
  stanzas: text('stanzas').notNull(),
  stanzaHeadings: text('stanza_headings'),
  copyrightStatus: text('copyright_status').notNull(),
  copyrightText: text('copyright_text'),
  createdBy: text('created_by').notNull().references(() => users.id),
  createdAt: integer('created_at').notNull(),
});

export const notes = sqliteTable('notes', {
  id: text('id').primaryKey(),
  songId: text('song_id').notNull().references(() => songs.id),
  versionLabel: text('version_label').notNull(),
  content: text('content').notNull(),
  copyrightStatus: text('copyright_status').notNull(),
  copyrightText: text('copyright_text'),
  createdBy: text('created_by').notNull().references(() => users.id),
  createdAt: integer('created_at').notNull(),
});

export const sessions = sqliteTable('sessions', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  createdBy: text('created_by').notNull().references(() => users.id),
  createdAt: integer('created_at').notNull(),
});

export const sessionSongs = sqliteTable('session_songs', {
  id: text('id').primaryKey(),
  sessionId: text('session_id').notNull().references(() => sessions.id),
  songId: text('song_id').notNull().references(() => songs.id),
  position: integer('position').notNull(),
  addedAt: integer('added_at').notNull(),
});

export const apiKeys = sqliteTable('api_keys', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull().references(() => users.id),
  keyHash: text('key_hash').notNull(),
  label: text('label').notNull(),
  createdAt: integer('created_at').notNull(),
  lastUsedAt: integer('last_used_at'),
  revokedAt: integer('revoked_at'),
});
