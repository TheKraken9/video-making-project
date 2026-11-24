import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from './app.js';
import { findFont } from './media.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const port = Number(process.env.PORT) || 3001;

const app = await createApp({
  dataDir: process.env.DATA_DIR || path.join(root, 'data'),
  staticDir: path.join(root, 'web', 'dist'),
});

app.listen(port, () => {
  console.log(`API prête sur http://localhost:${port}`);
  if (!findFont()) console.warn('Aucune police trouvée : définis FONT_FILE=/chemin/vers/police.ttf pour les textes.');
});
