// my-changes: light syntax colors for diff lines (Herdr's code editor can't keep the diff's +/- backgrounds).
// A regex tokenizer per language family: comments, strings, numbers, keywords, types, calls.

const WORDS = {
  js: "async await break case catch class const continue debugger default delete do else enum export extends finally for from function get if implements import in instanceof interface let new of private protected public readonly return satisfies set static super switch this throw try type typeof var void while with yield as declare keyof namespace",
  py: "and as assert async await break class continue def del elif else except finally for from global if import in is lambda match case nonlocal not or pass raise return try while with yield self cls",
  sh: "if then else elif fi for while until do done case esac function in return local export readonly declare unset source alias set shift exit",
  go: "break case chan const continue default defer else fallthrough for func go goto if import interface map package range return select struct switch type var",
  rs: "as async await break const continue crate dyn else enum extern fn for if impl in let loop match mod move mut pub ref return self Self static struct super trait type unsafe use where while",
  c: "auto break case char class const continue default delete do double else enum extends extern final float for goto if implements import int interface long namespace new package private protected public return short signed sizeof static struct super switch template this throw throws try typedef union unsigned using var virtual void volatile while",
  sql: "select from where and or not insert into values update set delete create table view index drop alter join left right inner outer full on as group by order having limit offset union all distinct case when then else end with is in like between exists primary key references default",
  css: "important media import supports keyframes from to",
  data: "",
};
const CONSTANTS = new Set("true false null undefined None True False nil NULL NaN Infinity".split(" "));
const FAMILY = {
  js: "js", mjs: "js", cjs: "js", jsx: "js", ts: "js", tsx: "js", mts: "js", cts: "js", jq: "js", svelte: "js", vue: "js",
  py: "py", pyi: "py", ipynb: "data",
  sh: "sh", bash: "sh", zsh: "sh", fish: "sh", makefile: "sh", mk: "sh", dockerfile: "sh",
  go: "go", rs: "rs",
  c: "c", h: "c", cc: "c", cpp: "c", hpp: "c", java: "c", kt: "c", cs: "c", swift: "c", scala: "c",
  sql: "sql", css: "css", scss: "css", less: "css",
  json: "data", jsonc: "data", yaml: "data", yml: "data", toml: "data", ini: "data", env: "data",
};
const HASH = new Set(["py", "sh", "data"]); // `#` starts a comment (json has none, harmless)
const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const cache = new Map();
function grammar(path) {
  const base = path.split("/").pop().toLowerCase(), ext = base.includes(".") ? base.split(".").pop() : base;
  const family = FAMILY[ext] ?? FAMILY[base] ?? null;
  if (!family) return null;
  if (cache.has(family)) return cache.get(family);
  const line = family === "sql" ? "--" : HASH.has(family) ? "#" : family === "css" ? null : "//";
  const block = HASH.has(family) ? null : ["/*", "*/"];
  const parts = [
    line && `(?<comment>${escape(line)}.*)`,
    block && `(?<open>${escape(block[0])}(?:(?!${escape(block[1])}).)*(?:${escape(block[1])})?)`,
    family === "py" ? `(?<string>[rbfuRBFU]{0,2}(?:"""|''')(?:(?!"""|''').)*(?:"""|''')?)` : null,
    `(?<string>"(?:\\\\.|[^"\\\\])*"?|'(?:\\\\.|[^'\\\\])*'?${family === "js" || family === "sh" || family === "go" ? "|`(?:\\\\.|[^`\\\\])*`?" : ""})`,
    `(?<number>\\b(?:0[xXbBoO][\\da-fA-F_]+|\\d[\\d_]*(?:\\.\\d+)?(?:[eE][+-]?\\d+)?)\\b)`,
    `(?<word>[A-Za-z_$@][\\w$-]*)`,
  ].filter(Boolean);
  const g = { re: new RegExp(parts.join("|"), "g"), words: new Set(WORDS[family].split(" ")), block, family };
  cache.set(family, g);
  return g;
}

// Returns [{ text, kind }] for each line; kind is null for plain text.
// `state.inBlock` carries an open /* … */ comment to the next line (reset at each hunk).
export function tokenize(text, path, state) {
  const g = grammar(path);
  if (!g) return [{ text, kind: null }];
  const out = [], push = (t, kind) => {
    if (!t) return;
    const last = out[out.length - 1];
    if (last && last.kind === kind) last.text += t; else out.push({ text: t, kind });
  };
  let from = 0;
  if (state.inBlock && g.block) {
    const end = text.indexOf(g.block[1]);
    if (end < 0) return [{ text, kind: "comment" }];
    from = end + g.block[1].length; push(text.slice(0, from), "comment"); state.inBlock = false;
  }
  g.re.lastIndex = from;
  for (let m; (m = g.re.exec(text)); ) {
    push(text.slice(from, m.index), null);
    const { comment, open, string, number, word } = m.groups;
    if (comment !== undefined) push(comment, "comment");
    else if (open !== undefined) { push(open, "comment"); if (!open.endsWith(g.block[1]) || open.length < 4) state.inBlock = true; }
    else if (string !== undefined) push(string, "string");
    else if (number !== undefined) push(number, "number");
    else if (word !== undefined) {
      const next = text[m.index + word.length];
      const kind = CONSTANTS.has(word) ? "constant"
        : g.words.has(g.family === "sql" ? word.toLowerCase() : word) ? "keyword"
        : g.family === "data" && /^\s*[:=]/.test(text.slice(m.index + word.length)) ? "keyword"
        : next === "(" ? "function"
        : /^[A-Z][a-z]/.test(word) && g.family !== "sql" ? "type" : null;
      push(word, kind);
    }
    from = m.index + m[0].length;
  }
  push(text.slice(from), null);
  return out;
}

// Same palette as Herdr's Files panel, so both views read alike.
export const syntaxColor = (t) => ({ keyword: t.ansi5, string: t.ansi2, comment: t.dim, function: t.ansi4, type: t.ansi3, number: t.ansi1, constant: t.ansi6 });
