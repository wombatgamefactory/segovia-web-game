// Removes comments from JavaScript source without touching strings, templates
// or regular expressions. Small on purpose: no dependency.

const REGEX_MAY_FOLLOW = new Set('(,=:[!&|?{};+-*%~^<>'.split(''));
const REGEX_KEYWORDS = /(?:^|[^\w$.])(?:return|typeof|case|in|of|delete|void|throw|new|else|do)$/;

export function stripComments(source) {
  const text = source.replace(/\r\n?/g, '\n');
  let out = '';
  let i = 0;
  // Brace depth at which each open `${` of a template literal began.
  const templates = [];
  let depth = 0;

  const copyTemplate = () => {
    while (i < text.length) {
      if (text[i] === '\\') { out += text.slice(i, i + 2); i += 2; continue; }
      if (text[i] === '`') { out += '`'; i += 1; return; }
      if (text[i] === '$' && text[i + 1] === '{') {
        out += '${'; i += 2;
        templates.push(depth);
        depth += 1;
        return;
      }
      out += text[i]; i += 1;
    }
  };

  while (i < text.length) {
    const c = text[i];
    const next = text[i + 1];

    if (c === '/' && next === '/') {
      while (i < text.length && text[i] !== '\n') i += 1;
      continue;
    }
    if (c === '/' && next === '*') {
      const end = text.indexOf('*/', i + 2);
      const comment = text.slice(i, end + 2);
      out += comment.includes('\n') ? '\n' : ' ';
      i = end + 2;
      continue;
    }
    if (c === "'" || c === '"') {
      let j = i + 1;
      while (text[j] !== c) j += text[j] === '\\' ? 2 : 1;
      out += text.slice(i, j + 1);
      i = j + 1;
      continue;
    }
    if (c === '`') { out += c; i += 1; copyTemplate(); continue; }
    if (c === '/') {
      const before = out.trimEnd();
      const last = before[before.length - 1];
      if (last === undefined || REGEX_MAY_FOLLOW.has(last) || REGEX_KEYWORDS.test(before)) {
        let j = i + 1;
        let inClass = false;
        while (text[j] !== '/' || inClass) {
          if (text[j] === '\\') { j += 2; continue; }
          if (text[j] === '[') inClass = true;
          if (text[j] === ']') inClass = false;
          j += 1;
        }
        out += text.slice(i, j + 1);
        i = j + 1;
        continue;
      }
    }
    if (c === '{') depth += 1;
    if (c === '}') {
      depth -= 1;
      if (templates.length && templates[templates.length - 1] === depth) {
        templates.pop();
        out += c; i += 1;
        copyTemplate();
        continue;
      }
    }
    out += c;
    i += 1;
  }

  return `${out
    .split('\n')
    .map((line) => line.trimEnd())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/([{([,])\n\n/g, '$1\n')
    .trim()}\n`;
}
