// Reads the subset of EDN that the report tools write: maps with keyword or
// string keys, vectors, strings, keywords, numbers and nil.
export type Edn = null | number | string | Edn[] | { [key: string]: Edn };

export function parseEdn(text: string): Edn {
  // Commas are whitespace.
  const tokens = text.match(/"(?:[^"\\]|\\.)*"|[{}[\]]|[^\s,{}[\]"]+/gs) ?? [];
  const value = read(tokens);
  if (tokens.length > 0) throw new Error("unexpected text after the EDN value");
  return value;
}

function read(tokens: string[]): Edn {
  const token = tokens.shift();
  if (token === undefined) throw new Error("the EDN ends early");
  if (token === "{" || token === "[") {
    const items: Edn[] = [];
    const close = token === "{" ? "}" : "]";
    while (tokens[0] !== close) items.push(read(tokens));
    tokens.shift();
    if (token === "[") return items;
    return Object.fromEntries(
      Array.from({ length: items.length / 2 }, (_, pair) => [items[2 * pair], items[2 * pair + 1]]),
    );
  }
  // The tools escape only backslashes and quotes, so a string can hold a newline.
  if (token.startsWith('"')) return token.slice(1, -1).replace(/\\(.)/gs, "$1");
  if (token.startsWith(":")) return token.slice(1);
  if (token === "nil") return null;
  const number = Number(token);
  if (Number.isNaN(number)) throw new Error(`unexpected EDN: ${token}`);
  return number;
}
