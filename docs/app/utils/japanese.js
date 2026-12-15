/**
 * Japanese text utilities:
 * - Hiragana / Katakana normalization
 * - Hepburn Romaji conversion
 * - Lightweight verb/adjective deconjugation for dictionary lookup
 */

const JAPANESE_CHAR_RE = /[\u3040-\u309F\u30A0-\u30FF\u4E00-\u9FAF\u3400-\u4DBF々〆ヶ]/;
const JAPANESE_STR_RE = /[\u3040-\u309F\u30A0-\u30FF\u4E00-\u9FAF\u3400-\u4DBF]/;

const DIGRAPHS = {
  きゃ: "kya", きゅ: "kyu", きょ: "kyo",
  しゃ: "sha", しゅ: "shu", しょ: "sho",
  ちゃ: "cha", ちゅ: "chu", ちょ: "cho",
  にゃ: "nya", にゅ: "nyu", にょ: "nyo",
  ひゃ: "hya", ひゅ: "hyu", ひょ: "hyo",
  みゃ: "mya", みゅ: "myu", みょ: "myo",
  りゃ: "rya", りゅ: "ryu", りょ: "ryo",
  ぎゃ: "gya", ぎゅ: "gyu", ぎょ: "gyo",
  じゃ: "ja",  じゅ: "ju",  じょ: "jo",
  ぢゃ: "ja",  ぢゅ: "ju",  ぢょ: "jo",
  びゃ: "bya", びゅ: "byu", びょ: "byo",
  ぴゃ: "pya", ぴゅ: "pyu", ぴょ: "pyo",
  ふぁ: "fa",  ふぃ: "fi",  ふぇ: "fe",  ふぉ: "fo",
  てぃ: "ti",  でぃ: "di",  うぃ: "wi",  うぇ: "we",  うぉ: "wo",
  しぇ: "she", ちぇ: "che", じぇ: "je",
};

const MONOGRAPHS = {
  あ: "a",  い: "i",  う: "u",  え: "e",  お: "o",
  か: "ka", き: "ki", く: "ku", け: "ke", こ: "ko",
  さ: "sa", し: "shi", す: "su", せ: "se", そ: "so",
  た: "ta", ち: "chi", つ: "tsu", て: "te", と: "to",
  な: "na", に: "ni", ぬ: "nu", ね: "ne", の: "no",
  は: "ha", ひ: "hi", ふ: "fu", へ: "he", ほ: "ho",
  ま: "ma", み: "mi", む: "mu", め: "me", も: "mo",
  や: "ya", ゆ: "yu", よ: "yo",
  ら: "ra", り: "ri", る: "ru", れ: "re", ろ: "ro",
  わ: "wa", ゐ: "wi", ゑ: "we", を: "wo",
  ん: "n",
  が: "ga", ぎ: "gi", ぐ: "gu", げ: "ge", ご: "go",
  ざ: "za", じ: "ji", ず: "zu", ぜ: "ze", ぞ: "zo",
  だ: "da", ぢ: "ji", づ: "zu", で: "de", ど: "do",
  ば: "ba", び: "bi", ぶ: "bu", べ: "be", ぼ: "bo",
  ぱ: "pa", ぴ: "pi", ぷ: "pu", ぺ: "pe", ぽ: "po",
  ぁ: "a",  ぃ: "i",  ぅ: "u",  ぇ: "e",  ぉ: "o",
  ゃ: "ya", ゅ: "yu", ょ: "yo",
  ゔ: "vu",
};

/**
 * Checks whether a single character is Hiragana, Katakana, or Kanji.
 * @param {string} ch
 * @returns {boolean}
 */
export function isJapaneseChar(ch) {
  return Boolean(ch && JAPANESE_CHAR_RE.test(ch));
}

/**
 * Checks whether a string contains at least one Japanese character.
 * @param {string} str
 * @returns {boolean}
 */
export function containsJapanese(str) {
  return Boolean(str && JAPANESE_STR_RE.test(str));
}

/**
 * Converts Katakana characters to Hiragana while preserving other characters.
 * @param {string} input
 * @returns {string}
 */
export function katakanaToHiragana(input) {
  if (!input) return "";
  let out = "";
  for (let i = 0; i < input.length; i++) {
    const code = input.charCodeAt(i);
    // Katakana ァ (0x30A1) to ヶ (0x30F6) -> Hiragana (offset -0x60)
    if (code >= 0x30a1 && code <= 0x30f6) {
      out += String.fromCharCode(code - 0x60);
    } else {
      out += input[i];
    }
  }
  return out;
}

/**
 * Converts Hiragana or Katakana text into Hepburn Romaji.
 * @param {string} input
 * @returns {string}
 */
export function kanaToRomaji(input) {
  if (!input) return "";
  const hira = katakanaToHiragana(input);
  let out = "";
  let geminate = false;

  for (let i = 0; i < hira.length; i++) {
    const ch = hira[i];

    // Small tsu (っ) doubles the next consonant
    if (ch === "っ") {
      geminate = true;
      continue;
    }

    // Prolonged sound mark (ー) repeats the previous vowel
    if (ch === "ー") {
      const last = out[out.length - 1];
      if (last && "aeiou".includes(last)) {
        out += last;
      }
      geminate = false;
      continue;
    }

    // Try 2-character digraph first
    const pair = hira.slice(i, i + 2);
    let romaji = DIGRAPHS[pair];
    if (romaji) {
      i += 1;
    } else {
      romaji = MONOGRAPHS[ch];
    }

    if (romaji) {
      if (geminate) {
        if (romaji.startsWith("ch")) {
          out += "t";
        } else if (!"aeiou".includes(romaji[0])) {
          out += romaji[0];
        }
        geminate = false;
      }
      out += romaji;
    } else {
      geminate = false;
      out += ch;
    }
  }

  return out;
}

/**
 * Common suffix replacement rules to map conjugated forms back to candidate
 * dictionary forms for Jisho lookup.
 */
const SUFFIX_RULES = [
  // i-adjective conjugations (before verb た/って rules)
  ["くなかった", ["い"]],
  ["くない", ["い"]],
  ["かった", ["い"]],
  ["くて", ["い"]],
  ["く", ["い"]],
  // Polite negative past / present / past (ichidan + godan i-stem via GODAN_STEM_TO_DICT)
  ["ませんでした", ["る"]],
  ["ません", ["る"]],
  ["ました", ["る"]],
  ["ます", ["る"]],
  // Progressive / state
  ["っています", ["う", "つ", "る"]],
  ["いています", ["く"]],
  ["いでいます", ["ぐ"]],
  ["しています", ["す"]],
  ["んでいます", ["ぬ", "ぶ", "む"]],
  ["ています", ["る"]],
  ["っている", ["う", "つ", "る"]],
  ["いている", ["く"]],
  ["いでいる", ["ぐ"]],
  ["している", ["す"]],
  ["んでいる", ["ぬ", "ぶ", "む"]],
  ["ている", ["る"]],
  ["ていた", ["る"]],
  ["てる", ["る"]],
  ["でいる", ["ぐ", "ぬ", "ぶ", "む"]],
  ["でいた", ["ぐ", "ぬ", "ぶ", "む"]],
  // Negative & past negative (ichidan + godan a-stem)
  ["なかった", ["る"]],
  ["なかった", []],
  ["ない", ["る"]],
  ["ない", []],
  // Passive / potential / causative
  ["られました", ["る"]],
  ["られる", ["る"]],
  ["られた", ["る"]],
  ["させる", ["る"]],
  ["れる", ["る"]],
  // Desiderative & conditional
  ["たかった", ["る"]],
  ["たい", ["る"]],
  ["ば", ["る", "う", "く", "ぐ", "す", "つ", "ぬ", "ぶ", "む"]],
  // Te / Ta forms (ichidan + godan sound changes)
  ["って", ["う", "つ", "る"]],
  ["った", ["う", "つ", "る"]],
  ["いて", ["く"]],
  ["いた", ["く"]],
  ["いで", ["ぐ"]],
  ["いだ", ["ぐ"]],
  ["して", ["す"]],
  ["した", ["す"]],
  ["んで", ["ぬ", "ぶ", "む"]],
  ["んだ", ["ぬ", "ぶ", "む"]],
  ["て", ["る"]],
  ["た", ["る"]],
];

// Only these suffixes attach directly to godan a-stem or i-stem
const STEM_CHANGING_SUFFIXES = new Set([
  "ませんでした",
  "ません",
  "ました",
  "ます",
  "たい",
  "たかった",
  "ない",
  "なかった",
]);

// Map godan a-stem / i-stem kana back to u-stem dictionary endings
const GODAN_STEM_TO_DICT = {
  わ: "う", い: "う",
  か: "く", き: "く",
  が: "ぐ", ぎ: "ぐ",
  さ: "す", し: "す",
  た: "つ", ち: "つ",
  な: "ぬ", に: "ぬ",
  ば: "ぶ", び: "ぶ",
  ま: "む", み: "む",
  ら: "る", り: "る",
};

/**
 * Generates candidate dictionary forms for a possibly conjugated Japanese word.
 * The original input is always first in the returned array.
 *
 * @param {string} word
 * @returns {string[]}
 */
export function deconjugate(word) {
  const clean = (word || "").trim();
  if (!clean) return [];

  const candidates = new Set([clean]);

  for (const [suffix, replacements] of SUFFIX_RULES) {
    if (!clean.endsWith(suffix) || clean.length <= suffix.length) continue;
    const stem = clean.slice(0, -suffix.length);

    if (replacements.length === 0) {
      // Godan a-stem negative (e.g. 書か + ない -> 書く)
      const lastChar = stem.slice(-1);
      const dictEnding = GODAN_STEM_TO_DICT[lastChar];
      if (dictEnding) {
        candidates.add(stem.slice(0, -1) + dictEnding);
      }
      continue;
    }

    for (const rep of replacements) {
      candidates.add(stem + rep);
    }

    // Try converting godan i-stem before ます/たい (e.g. 書き + ます -> 書く)
    if (STEM_CHANGING_SUFFIXES.has(suffix)) {
      const lastChar = stem.slice(-1);
      const dictEnding = GODAN_STEM_TO_DICT[lastChar];
      if (dictEnding) {
        candidates.add(stem.slice(0, -1) + dictEnding);
      }
    }
  }

  // Direct irregular suru checks (excluding polite ～ました which was handled above)
  if (
    !clean.endsWith("ました") &&
    (clean.endsWith("します") ||
      clean.endsWith("した") ||
      clean.endsWith("して") ||
      clean.endsWith("しない"))
  ) {
    const base = clean.replace(/(します|した|して|しない)$/, "");
    if (base) {
      candidates.add(base + "する");
      candidates.add(base);
    }
  }

  return Array.from(candidates);
}
