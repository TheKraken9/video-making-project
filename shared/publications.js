/** @typedef {'sequential' | 'random'} PublicationOrder */
/** @typedef {{name: string, fragments: string[]}} Category */
/** @typedef {{name: string, categories: Category[], template?: string, total: bigint}} PublicationBank */
/** @typedef {{order: PublicationOrder, readonly remaining: bigint, copy(): PublicationRun, next(): {id: bigint, text: string} | null}} PublicationRun */

/** @param {unknown} value @returns {value is Record<string, unknown>} */
function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** @param {string} name @param {unknown} value @returns {PublicationBank} */
function parseBank(name, value) {
  if (!isObject(value)) throw new Error(`Banque « ${name} » invalide.`);
  const categoryMap = isObject(value.categories) ? value.categories : value;
  const categories = Object.entries(categoryMap)
    .map(([category, fragments]) => {
      if (!Array.isArray(fragments) || !fragments.length || fragments.some((fragment) => typeof fragment !== 'string')) {
        throw new Error(`« ${name} / ${category} » doit contenir un tableau de textes non vide.`);
      }
      return { name: category, fragments: [...new Set(fragments)] };
    });
  if (!categories.length) throw new Error(`La banque « ${name} » est vide.`);
  const template = categoryMap !== value ? value.template : undefined;
  if (template !== undefined) {
    if (typeof template !== 'string' || !template.trim()) throw new Error(`Modèle de texte invalide dans « ${name} ».`);
    const placeholders = new Set([...template.matchAll(/\{\{([^{}]+)\}\}/g)].map((match) => match[1].trim()));
    if (placeholders.size !== categories.length || categories.some((category) => !placeholders.has(category.name))) {
      throw new Error(`Le modèle de « ${name} » doit référencer chaque catégorie avec {{nom}}.`);
    }
  }
  const total = categories.reduce((product, category) => product * BigInt(category.fragments.length), 1n);
  return { name, categories, template, total };
}

/** @param {string} source @param {string} filename @returns {PublicationBank[]} */
export function parsePublicationBanks(source, filename) {
  /** @type {unknown} */
  let data;
  try {
    data = JSON.parse(source.replace(/^\uFEFF/, ''));
  } catch {
    throw new Error('Le fichier doit contenir du JSON valide avec des tableaux de fragments.');
  }
  if (!isObject(data) || !Object.keys(data).length) throw new Error('Le JSON doit contenir au moins une banque.');
  if (isObject(data.categories) || Object.values(data).some(Array.isArray)) {
    return [parseBank(filename, data)];
  }
  return Object.entries(data).map(([name, bank]) => parseBank(name, bank));
}

/** @param {PublicationBank} bank @param {bigint} id */
export function publicationAt(bank, id) {
  if (id < 0n || id >= bank.total) throw new RangeError('Identifiant de combinaison hors limites.');
  /** @type {Map<string, string>} */
  const chosen = new Map();
  let rank = id;
  for (let index = bank.categories.length - 1; index >= 0; index--) {
    const { name, fragments } = bank.categories[index];
    const radix = BigInt(fragments.length);
    chosen.set(name, fragments[Number(rank % radix)]);
    rank /= radix;
  }
  if (bank.template !== undefined) {
    return bank.template.replace(/\{\{([^{}]+)\}\}/g, (_, name) => chosen.get(name.trim()) ?? '');
  }
  return bank.categories.map(({ name }) => chosen.get(name)).filter(Boolean).join(' ');
}

/** @param {bigint} limit */
function randomBelow(limit) {
  if (limit === 1n) return 0n;
  const bits = (limit - 1n).toString(2).length;
  const bytes = new Uint8Array(Math.ceil(bits / 8));
  const mask = (1n << BigInt(bits)) - 1n;
  for (;;) {
    crypto.getRandomValues(bytes);
    const value = bytes.reduce((result, byte) => (result << 8n) | BigInt(byte), 0n) & mask;
    if (value < limit) return value;
  }
}

/** @param {bigint} a @param {bigint} b */
function gcd(a, b) {
  while (b) [a, b] = [b, a % b];
  return a;
}

/**
 * Un pas premier avec le total visite chaque identifiant exactement une fois.
 * @param {PublicationBank} bank
 * @param {PublicationOrder} order
 * @returns {PublicationRun}
 */
export function createPublicationRun(bank, order) {
  let id = 0n;
  let step = 1n;
  if (order === 'random' && bank.total > 1n) {
    id = randomBelow(bank.total);
    do {
      step = randomBelow(bank.total - 1n) + 1n;
    } while (gcd(step, bank.total) !== 1n);
  }

  return publicationCursor(bank, order, id, step, 0n);
}

/** @param {PublicationBank} bank @param {PublicationOrder} order @param {bigint} id @param {bigint} step @param {bigint} used @returns {PublicationRun} */
function publicationCursor(bank, order, id, step, used) {
  return {
    order,
    copy: () => publicationCursor(bank, order, id, step, used),
    get remaining() { return bank.total - used; },
    next() {
      if (used === bank.total) return null;
      const result = { id, text: publicationAt(bank, id) };
      used++;
      id = (id + step) % bank.total;
      return result;
    },
  };
}

/** Une ligne physique par publication, compatible avec l'import de phrases. @param {string} text */
export function publicationTxtLine(text) {
  return text.replace(/\r\n?|\n/g, '\\n') + '\n';
}

/** @param {string} source @param {string} filename @param {'json' | 'txt'} format */
export function parseTextMedia(source, filename, format) {
  if (format === 'json') return parsePublicationBanks(source, filename);
  const fragments = [...new Set(source.replace(/^\uFEFF/, '').split(/\r?\n/)
    .map((line) => line.trim().replace(/\\n/g, '\n')).filter(Boolean))];
  if (!fragments.length) throw new Error('Le fichier TXT ne contient aucun texte.');
  return [{ name: filename, categories: [{ name: 'Texte', fragments }], total: BigInt(fragments.length) }];
}
