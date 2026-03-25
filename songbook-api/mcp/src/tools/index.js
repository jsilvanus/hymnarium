import { registerSongReadTools } from './songs.js';
import { registerSongWriteTools } from './songs_write.js';
import { registerSessionReadTools } from './sessions.js';
import { registerSessionWriteTools } from './sessions_write.js';

export function registerTools(server, user) {
  registerSongReadTools(server, user);
  registerSongWriteTools(server, user);
  registerSessionReadTools(server, user);
  registerSessionWriteTools(server, user);
}
