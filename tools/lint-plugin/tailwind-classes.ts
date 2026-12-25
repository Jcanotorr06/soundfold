/** Splits `md:pl-4!` into its variants, here `md`, and `pl-4`, without the signs `!` and `-`. */
export function splitClass(name: string): { variants: Array<string>; bare: string } {
  const variants: Array<string> = [];
  let depth = 0;
  let start = 0;
  for (let index = 0; index < name.length; index += 1) {
    const character = name[index];
    if (character === "[" || character === "(") depth += 1;
    else if (character === "]" || character === ")") depth -= 1;
    else if (character === ":" && depth === 0) {
      variants.push(name.slice(start, index));
      start = index + 1;
    }
  }
  return { variants, bare: name.slice(start).replace(/^[!-]+|!$/gu, "") };
}

export const classesIn = (text: string): Array<string> => text.split(/[\s;]+/u);
