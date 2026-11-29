import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createPublicationRun, parsePublicationBanks, publicationAt, publicationTxtLine } from '../web/src/publications.js';

test('charge les banques nommées et restitue la mise en forme dans un TXT réimportable', () => {
  const [video, cta] = parsePublicationBanks(JSON.stringify({
    video: {
      categories: { intros: ['Premier', 'Second'], line1: ['A', 'A', 'B'] },
      template: '{{intros}}\n\n> {{line1}}',
    },
    cta: { action: ['Ouvre'], fin: ['', 'ici'] },
  }), 'banques.json');
  assert.equal(video.total, 4n);
  assert.equal(cta.total, 2n);
  assert.equal(publicationAt(cta, 0n), 'Ouvre');
  assert.equal(publicationAt(cta, 1n), 'Ouvre ici');

  const sequential = createPublicationRun(video, 'sequential');
  assert.deepEqual(sequential.next(), { id: 0n, text: 'Premier\n\n> A' });
  const pendingExport = sequential.copy();
  assert.equal(publicationTxtLine(pendingExport.next().text), 'Premier\\n\\n> B\n');
  assert.equal(sequential.remaining, 3n);
  assert.equal(pendingExport.remaining, 2n);
  assert.equal(publicationAt(video, 3n), 'Second\n\n> B');
});

test('calcule les totaux au-delà de Number.MAX_SAFE_INTEGER sans énumérer les combinaisons', () => {
  const input = Object.fromEntries(Array.from({ length: 60 }, (_, index) => [`cat${index}`, ['a', 'b']]));
  const [bank] = parsePublicationBanks(JSON.stringify(input), 'fragment.json');
  assert.equal(bank.total, 2n ** 60n);
  assert.equal(publicationAt(bank, bank.total - 1n), Array(60).fill('b').join(' '));
});

test('le parcours aléatoire parcourt un total composé exactement une fois', () => {
  const [bank] = parsePublicationBanks('{"a":["a","b","c"],"b":["1","2","3","4"]}', 'bank.json');
  const run = createPublicationRun(bank, 'random');
  const results = Array.from({ length: 12 }, () => run.next().id);
  assert.deepEqual(new Set(results), new Set(Array.from({ length: 12 }, (_, i) => BigInt(i))));
  assert.equal(run.remaining, 0n);
  assert.equal(run.next(), null);
});

test('rejette les fichiers non JSON et les catégories ou modèles invalides', () => {
  assert.throws(() => parsePublicationBanks('<html>…</html>', 'page.txt'), /JSON valide/);
  assert.throws(() => parsePublicationBanks('{"hook":[]}', 'banque.json'), /tableau de textes non vide/);
  assert.throws(() => parsePublicationBanks('{"categories":{"a":["A"],"b":["B"]},"template":"{{a}}"}', 'banque.json'), /chaque catégorie/);
});
