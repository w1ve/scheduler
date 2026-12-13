/**
 * Bad-language filter for text people type into the scheduler.
 *
 * Text is normalised first (lower case, accents removed, common character
 * swaps such as 0->o and @->a undone, repeated letters collapsed), so simple
 * disguises are caught. Two lists are used:
 *
 *  - WORDS must match a whole word, which avoids false hits inside innocent
 *    words (the "Scunthorpe problem").
 *  - STEMS are distinctive enough to match anywhere, including inside longer
 *    words and in languages written without spaces (Japanese, Chinese).
 *
 * No filter is perfect. This blocks the common cases in the scheduler's nine
 * languages; extend the lists as needed.
 */

const WORDS = [
  // English
  'ass', 'arse', 'asshole', 'arsehole', 'bastard', 'bitch', 'bitches', 'bollocks', 'bullshit', 'cock',
  'cocks', 'crap', 'cunt', 'cunts', 'damn', 'dickhead', 'dildo', 'douche', 'fag', 'faggot',
  'fags', 'jizz', 'kike', 'nigga', 'nigger', 'niggers', 'piss', 'pissed', 'porn', 'prick', 'pussy',
  'retard', 'slut', 'sluts', 'spic', 'tits', 'twat', 'wank', 'wanker', 'whore', 'whores', 'chink',
  // French
  'connard', 'connasse', 'encule', 'enculer', 'merde', 'pute', 'putain', 'salope',
  'batard', 'couille', 'couilles', 'nique', 'niquer', 'tapette',
  // German
  'arsch', 'arschloch', 'fotze', 'ficken', 'fick', 'hure', 'scheisse', 'scheiss', 'schlampe',
  'wichser', 'schwuchtel', 'missgeburt', 'hurensohn',
  // Italian
  'cazzo', 'coglione', 'coglioni', 'figa', 'merda', 'puttana', 'stronzo', 'stronza', 'troia',
  'vaffanculo', 'frocio', 'minchia',
  // Spanish
  'cabron', 'cabrona', 'carajo', 'gilipollas', 'hijueputa', 'joder', 'jodete', 'marica',
  'maricon', 'mierda', 'pendejo', 'pendeja', 'polla', 'puta', 'puto', 'verga', 'zorra', 'culero',
  // Portuguese
  'porra', 'caralho', 'foder', 'fodase', 'fodido', 'foda', 'buceta', 'boceta', 'arrombado', 'arrombada',
  'viado', 'cuzao', 'babaca', 'piranha', 'vagabunda', 'putaria', 'punheta', 'xoxota',
  // Dutch
  'klootzak', 'kut', 'kutwijf', 'lul', 'neuken', 'hoer', 'tering', 'mongool', 'flikker',
  'godverdomme',
  // Danish
  'fisse', 'luder', 'kælling', 'røvhul', 'kneppe', 'lort', 'pikhoved',
  // Swedish
  'fitta', 'kuk', 'jävla', 'jävel', 'knulla', 'subba', 'kuksugare', 'rövhål',
  // Finnish
  'vittu', 'vitun', 'paska', 'huora', 'kusipää', 'mulkku', 'kyrpä',
  // Croatian
  'jebem', 'jebote', 'pička', 'kurac', 'kurva', 'govno', 'pizda', 'sranje', 'jebi',
  // Greek (accents are stripped before matching)
  'μαλακα', 'μαλακας', 'μαλακες', 'γαμω', 'γαμησου', 'πουτανα', 'πουστη', 'πουστης', 'αρχιδι',
  'αρχιδια', 'μουνι', 'καριολη', 'καργιολη', 'σκατα',
];

const STEMS = [
  // English
  'fuck', 'motherf', 'shit', 'nigger', 'nigga', 'faggot', 'cocksuck', 'whore',
  // Other Latin-script languages
  'enculé', 'encule', 'filhodaputa', 'arschloch', 'vittu', 'jebote', 'kuksug', 'hurensohn', 'vaffancul', 'hijodeputa', 'hijueputa', 'klootzak',
  // Japanese
  'くそったれ', 'クソッタレ', 'ちんこ', 'チンコ', 'まんこ', 'マンコ', 'ちんぽ', 'チンポ', '死ね',
  'くたばれ', 'ファック', 'きちがい', 'キチガイ', 'ばか野郎', 'バカ野郎', '売春婦',
  // Chinese
  '操你', '肏', '傻逼', '傻屄', '他妈的', '去死', '婊子', '狗屎', '鸡巴', '屌', '王八蛋', '贱人',
  '滚蛋', '混蛋', '草泥马',
];

const LEET = { '0': 'o', '1': 'i', '3': 'e', '4': 'a', '5': 's', '7': 't', '8': 'b', '@': 'a', '$': 's', '!': 'i', '|': 'l', '+': 't' };

function normalise(text) {
  return String(text)
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '') // accents
    .toLowerCase()
    .replace(/ß/g, 'ss')
    .replace(/[0134578@$!|+]/g, (c) => LEET[c])
    .replace(/([\p{Script=Latin}\p{Script=Greek}])\1{2,}/gu, '$1$1'); // "fuuuuck" -> "fuuck"
}

const wordSet = new Set(WORDS.map(normalise));
const stems = STEMS.map(normalise);

/**
 * @param {string} text
 * @returns {boolean} true when the text contains a blocked word.
 */
export function containsProfanity(text) {
  if (!text) return false;
  const norm = normalise(text);
  const tokens = norm.split(/[^\p{L}]+/u).filter(Boolean);
  for (const token of tokens) {
    if (wordSet.has(token)) return true;
    // Also try with doubled letters collapsed ("assss" -> "as" misses, "shiit" -> "shit").
    const single = token.replace(/([\p{Script=Latin}\p{Script=Greek}])\1+/gu, '$1');
    if (single !== token && wordSet.has(single)) return true;
  }
  // Letters only, so "f.u.c.k" and "f u c k" are caught by the stems.
  const squashed = norm.replace(/[^\p{L}]+/gu, '');
  const squashedSingle = squashed.replace(/([\p{Script=Latin}\p{Script=Greek}])\1+/gu, '$1');
  return stems.some((s) => squashed.includes(s) || squashedSingle.includes(s));
}
