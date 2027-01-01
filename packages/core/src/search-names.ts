import { plain } from "./sorting.ts";

// Compares names with what a listener types. Names share many words, so each word is compared only once.

/** What separates words. It leaves letters and digits of every script alone. */
const BETWEEN_WORDS = /[\0-/:-@[-`{-¿×÷\u2000-\u206f\u3000-\u303f]+/gu;

/** Most names have no more than this, once capitals and accents are gone. */
const ONLY_WORDS = /^[a-z\d]+(?: [a-z\d]+)*$/;

/**
 * A name's words with a space between them, without capitals, accents and punctuation. The second one has
 * no space where there was only punctuation, so that "acdc" finds "AC/DC". It is there only if it differs.
 */
function keysOf(name: string): readonly [key: string, joined?: string] {
  const text = plain(name).trim();
  // Taking out punctuation is slow on a phone.
  if (ONLY_WORDS.test(text)) return [text];
  const key = text.replace(/['’]/gu, "").replace(BETWEEN_WORDS, " ").trim();
  // Some names are nothing but punctuation.
  if (key === "") return [text];
  const parts = text.split(/\s+/u);
  const joined = parts.flatMap((part) => part.replace(BETWEEN_WORDS, "") || []).join(" ");
  return joined === key ? [key] : [key, joined];
}

export const searchKey = (name: string) => keysOf(name)[0];

/** How well a name fits, the best first. */
export const steps = { exact: 1, starts: 2, contains: 3, near: 4 } as const;
type Step = (typeof steps)[keyof typeof steps];

/** Few enough to note each one that a name has in the bits of a number. */
const MOST_WORDS = 30;

/** How many typos still count as small. In a number, every digit matters. */
function typosAllowed(word: string) {
  if (word.length < 4 || /\d/u.test(word)) return 0;
  return word.length < 8 ? 1 : 2;
}

/**
 * Whether a word is what was typed, apart from so many typos: a letter too many, too few or wrong, or two
 * that changed places. The first letter has to be right, because otherwise far too much would fit. The end
 * of the word can still be missing while the listener types.
 */
function isNear(typed: string, word: string, typos: number, mayGoOn: boolean) {
  if (typed[0] !== word[0] || word.length < typed.length - typos) return false;
  if (!mayGoOn && word.length > typed.length + typos) return false;
  const width = Math.min(word.length, typed.length + typos);
  let beforeLast: ReadonlyArray<number> = [];
  // How many typos lie between the letters so far and each start of the word.
  let last: ReadonlyArray<number> = Array.from({ length: width + 1 }, (_, index) => index);
  for (let row = 1; row <= typed.length; row += 1) {
    const current = [row];
    let fewest = row;
    for (let column = 1; column <= width; column += 1) {
      const isSame = typed[row - 1] === word[column - 1];
      let count = Math.min(
        (last[column] ?? 0) + 1,
        (current[column - 1] ?? 0) + 1,
        (last[column - 1] ?? 0) + (isSame ? 0 : 1),
      );
      const changedPlaces =
        row > 1 &&
        column > 1 &&
        typed[row - 1] === word[column - 2] &&
        typed[row - 2] === word[column - 1];
      if (changedPlaces) count = Math.min(count, (beforeLast[column - 2] ?? 0) + 1);
      current.push(count);
      fewest = Math.min(fewest, count);
    }
    if (fewest > typos) return false;
    beforeLast = last;
    last = current;
  }
  return mayGoOn
    ? last.some((count) => count <= typos)
    : width === word.length && (last[width] ?? 0) <= typos;
}

/** Every name of the library once, with a number for it. It keeps them all, so that few are new later. */
export function makeNames() {
  const numbers = new Map<string, number>();
  const keys: Array<string> = [];
  /** Only of names with punctuation in them. */
  const joinedKeys = new Map<number, string>();
  const wordNumbers = new Map<string, number>();
  const words: Array<string> = [];
  /** The names that each word is in, both by their numbers. */
  const namesWith: Array<Array<number>> = [];

  function noteWord(word: string, name: number) {
    const known = wordNumbers.get(word);
    if (known !== undefined) {
      namesWith[known]?.push(name);
      return;
    }
    wordNumbers.set(word, words.push(word) - 1);
    namesWith.push([name]);
  }

  return {
    /** Gives the number of a name. */
    add(name: string) {
      const known = numbers.get(name);
      if (known !== undefined) return known;
      const [key, joined] = keysOf(name);
      const number = keys.push(key) - 1;
      numbers.set(name, number);
      for (const word of key.split(" ")) noteWord(word, number);
      if (joined !== undefined) {
        joinedKeys.set(number, joined);
        for (const word of joined.split(" ")) noteWord(word, number);
      }
      return number;
    },

    /**
     * Compares the names with what was typed. The caller does that in three parts, a few items at a time, so
     * that the screen isn't held up: `compareWord` for each of the words, `noteNames` for each of those that
     * fit, and `rate` for each of the names that these are in. Names without such a word cost nothing.
     */
    compareWith(typed: string) {
      const asked = searchKey(typed);
      const askedWords = Array.from(new Set(asked.split(" "))).slice(0, MOST_WORDS);
      const lastWord = asked.split(" ").at(-1);
      const typos = askedWords.map(typosAllowed);
      const all = 2 ** askedWords.length - 1;
      const fitting: Array<{ readonly word: number; readonly has: number; readonly near: number }> =
        [];
      // Which of the words that were typed are in each name, in bits. Those that are there are nearly there too.
      const inName = new Int32Array(keys.length);
      const nearName = new Int32Array(keys.length);
      const names: Array<number> = [];
      const rated: Readonly<Record<Step, Array<number>>> = { 1: [], 2: [], 3: [], 4: [] };
      const partly: Array<number> = [];

      function stepOf(name: number): Step | undefined {
        if (inName[name] !== all) return nearName[name] === all ? steps.near : undefined;
        const key = keys[name] ?? "";
        const joined = joinedKeys.get(name);
        if (key === asked || joined === asked) return steps.exact;
        return key.startsWith(asked) || joined?.startsWith(asked) ? steps.starts : steps.contains;
      }

      return {
        words,
        compareWord: (word: string, at: number) => {
          let has = 0;
          let near = 0;
          for (let index = 0; index < askedWords.length; index += 1) {
            const askedWord = askedWords[index] ?? "";
            const allowed = typos[index] ?? 0;
            if (word.includes(askedWord)) has |= 1 << index;
            else if (allowed > 0 && isNear(askedWord, word, allowed, askedWord === lastWord))
              near |= 1 << index;
          }
          if ((has | near) !== 0) fitting.push({ word: at, has, near: has | near });
        },
        fitting,
        noteNames: ({ word, has, near }: (typeof fitting)[number]) => {
          for (const name of namesWith[word] ?? []) {
            if (nearName[name] === 0) names.push(name);
            inName[name] = (inName[name] ?? 0) | has;
            nearName[name] = (nearName[name] ?? 0) | near;
          }
        },
        names,
        rate: (name: number) => {
          const step = stepOf(name);
          if (step !== undefined) rated[step].push(name);
          if (inName[name] !== all) partly.push(name);
        },
        /** The names that fit, by how well they do. */
        rated,
        /** Those with some of the words, which may fit together with another name. */
        partly,
        /** Whether several names have all of the words between them, such as a title and its artist. */
        fitTogether(step: Step, first: number, others: ReadonlyArray<number>) {
          const has = step === steps.near ? nearName : inName;
          return others.reduce((bits, name) => bits | (has[name] ?? 0), has[first] ?? 0) === all;
        },
      };
    },
  };
}
