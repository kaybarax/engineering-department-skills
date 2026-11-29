// Reads source text well enough to compare tests before and after: removes comments, then lists test names and assertions.
// A heuristic, not a parser: it is applied to both versions in the same way.

const HASH = /\.(py|rb|sh|bash|ya?ml|toml|cfg|ini|ex|exs)$|(^|\/)(Makefile|justfile|Dockerfile)[^/]*$/;

/** Blanks comments, keeps strings and line breaks. */
export function stripComments(text, file) {
  const hash = HASH.test(file);
  const py = /\.py$/.test(file);
  let out = '';
  let prev = ''; // last significant character, to tell a regular expression from a division
  for (let i = 0; i < text.length;) {
    const c = text[i];
    const two = text.slice(i, i + 2);
    if (hash ? c === '#' && (i === 0 || /\s/.test(text[i - 1])) : two === '//') {
      while (i < text.length && text[i] !== '\n') i += 1;
      continue;
    }
    if (!hash && two === '/*') {
      const end = text.indexOf('*/', i + 2);
      const to = end < 0 ? text.length : end + 2;
      out += ` ${text.slice(i, to).replace(/[^\n]/g, '')}`;
      i = to;
      continue;
    }
    if (py && /^("""|''')/.test(text.slice(i, i + 3))) {
      const q = text.slice(i, i + 3);
      const end = text.indexOf(q, i + 3);
      const to = end < 0 ? text.length : end + 3;
      // A bare triple-quoted block is a docstring or a commented-out test; after "=", "(" or "," it is a value.
      out += /[=(,[+%]/.test(prev) ? text.slice(i, to) : text.slice(i, to).replace(/[^\n]/g, '');
      i = to;
      prev = '"';
      continue;
    }
    if (c === '"' || c === "'" || c === '`') {
      if (c === "'" && /\w/.test(text[i - 1] ?? '') && !/\b[rbfu]{1,2}$/i.test(text.slice(Math.max(0, i - 3), i))) { out += c; i += 1; continue; } // don't, Rust lifetimes
      const end = endOfString(text, i);
      out += text.slice(i, end);
      i = end;
      prev = c;
      continue;
    }
    if (!hash && c === '/' && (prev === '' || /[(,=:[!&|?{};\n]/.test(prev))) {
      const m = /^\/(?:[^/\\[\n]|\\.|\[(?:[^\]\\\n]|\\.)*\])+\/[a-z]*/.exec(text.slice(i, i + 500));
      if (m) { out += m[0]; i += m[0].length; prev = '/'; continue; }
    }
    if (!/\s/.test(c)) prev = c;
    out += c;
    i += 1;
  }
  return out;
}

function endOfString(text, start) {
  const q = text[start];
  for (let i = start + 1; i < text.length; i += 1) {
    if (text[i] === '\\') i += 1;
    else if (text[i] === q) return i + 1;
    else if (text[i] === '\n' && q !== '`') return i;
  }
  return text.length;
}

/** Index just after the bracket that closes the one at `open`. */
function closing(text, open) {
  let depth = 0;
  for (let i = open; i < text.length; i += 1) {
    const c = text[i];
    if (c === '"' || c === "'" || c === '`') { i = endOfString(text, i) - 1; continue; }
    if ('([{'.includes(c)) depth += 1;
    else if (')]}'.includes(c)) { depth -= 1; if (depth === 0) return i + 1; }
  }
  return text.length;
}

const NAMED = /\b(?:it|test|specify|testWidgets|scenario)(?:\.\w+)*(?:\([^()]*\)|`[^`]*`)?\s*\(\s*(?:(["'`])((?:\\.|(?!\1).)*)\1|([\w.]+))/g;
const DECLARED = /\bdef\s+(test_\w+)|\bfunc\s+(Test[A-Z]\w*|test[A-Z]\w*)|#\[(?:\w+::)?test\][\s\S]{0,80}?\bfn\s+(\w+)|@(?:Test|ParameterizedTest)\b[\s\S]{0,200}?\b(\w+)\s*\(\s*\)/g;

export function testNames(code) {
  const out = [];
  for (const m of code.matchAll(NAMED)) out.push(m[2] ?? m[3]);
  for (const m of code.matchAll(DECLARED)) out.push(m[1] ?? m[2] ?? m[3] ?? m[4]);
  return out;
}

const CALL = /(?<![\w.$])(?:expect|expectTypeOf|assert\w*!?|verify|(?:self|this|cls)\.assert\w*|(?:assert|chai|require|should|sinon|t|tc|Assert|Assertions|pytest)\.(?!skip|todo|only|run|test|plan|end|diagnostic|log|before|after|mock|helper|cleanup|parallel|setenv|tempdir)\w+(?:\.\w+)*|prove\w*)\s*\(/gi;
const PY_ASSERT = /^[ \t]*assert[ \t]+[^\n]+/gm;

/** Every assertion as one line of text, including its chained matchers. */
export function assertions(code, file) {
  const out = [];
  const flat = (s) => s.replace(/\s+/g, ' ').replace(/,\s*([)\]}])/g, '$1').replace(/\s*([()[\]{},;])\s*/g, '$1').trim();
  for (const m of code.matchAll(CALL)) {
    if (/^(require\.(resolve|cache|main|extensions)|t\.context)/i.test(m[0])) continue;
    let end = closing(code, m.index + m[0].length - 1);
    for (;;) {
      const chain = /^\s*\.\s*\w+\s*(\()?/.exec(code.slice(end, end + 200));
      if (!chain) break;
      end = chain[1] ? closing(code, end + chain[0].length - 1) : end + chain[0].length;
    }
    out.push(flat(code.slice(m.index, end)));
  }
  if (/\.py$/.test(file)) for (const m of code.matchAll(PY_ASSERT)) if (!/^\s*assert\s*\(.*\)\s*$/.test(m[0])) out.push(flat(m[0]));
  return out;
}

const LITERAL = '(?:true|false|null|undefined|none|nil|-?\\d+(?:\\.\\d+)?|"[^"]*"|\'[^\']*\'|`[^`]*`)';
const TRIVIAL = [
  /^(?:\w+\.)?(?:assert|ok|assert\.ok|istrue|isnottrue|truthy|pass|asserttrue|assert_?true|True)!?\((?:true|1|"[^"]+"|'[^']+')(?:,[^()]*)?\)$/i,
  /^(?:assert|chai\.assert|t|self|this|Assert|Assertions)\.(?:ok|isOk|isTrue|true|truthy|assertTrue|pass)\((?:true|1|"[^"]+"|'[^']+')?(?:,[^()]*)?\)$/i,
  new RegExp(`^expect\\((${LITERAL})\\)\\.(?:to\\.)?(?:be|equal|eql|toBe|toEqual|toStrictEqual)\\(\\1\\)$`, 'i'),
  new RegExp(`^expect\\(${LITERAL}\\)\\.(?:toBeTruthy|toBeDefined|toBeFalsy|toBeNull|to\\.be\\.(?:ok|true|false))(?:\\(\\))?$`, 'i'),
  new RegExp(`^(?:\\w+\\.)*(?:assert\\w*|equal|strictEqual|deepEqual|deepStrictEqual|is|equals)!?\\((?:t,)?(${LITERAL}),\\1\\)$`, 'i'),
  /^assert\s+(?:True|1|1 ?== ?1|not False)$/,
  /^expect\(([\w.]+)\)\.(?:toBe|toEqual|toStrictEqual)\(\1\)$/,
  /^expect\.(?:anything|assertions\(0\))/,
];
export const isTrivial = (a) => TRIVIAL.some((re) => re.test(a));

/** What the assertion looks at, without the expected value; used to pair a removed assertion with its replacement. */
export function subject(a) {
  const m = /^expect\w*\(/i.exec(a);
  if (m) return a.slice(0, closing(a, m[0].length - 1));
  const open = a.indexOf('(');
  if (open < 0) return a.split(/\s(?:==|!=|is|in|>|<|>=|<=)\s/)[0];
  let depth = 0;
  for (let i = open; i < a.length; i += 1) {
    if (/["'`]/.test(a[i])) { i = endOfString(a, i) - 1; continue; }
    if ('([{'.includes(a[i])) depth += 1;
    else if (')]}'.includes(a[i])) depth -= 1;
    if (depth === 1 && a[i] === ',' && !/^t$/.test(a.slice(open + 1, i))) return a.slice(open + 1, i);
  }
  return a.slice(open + 1, -1);
}

/** Items of a that are not in b, counting repeats. */
export function minus(a, b) {
  const left = new Map();
  for (const x of b) left.set(x, (left.get(x) ?? 0) + 1);
  return a.filter((x) => { const n = left.get(x) ?? 0; if (n) left.set(x, n - 1); return !n; });
}
