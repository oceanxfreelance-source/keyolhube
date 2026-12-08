// Split a SQL script into single statements, respecting quotes, $tag$ bodies and comments.
// Needed when migrations are sent over Neon's HTTPS endpoint, which runs one statement per query.
export function splitSql(sql: string): string[] {
  const out: string[] = [];
  let cur = "", i = 0;
  while (i < sql.length) {
    const c = sql[i]!, rest = sql.slice(i);
    if (c === "-" && sql[i + 1] === "-") { const e = sql.indexOf("\n", i); i = e < 0 ? sql.length : e + 1; cur += "\n"; continue; }
    if (c === "/" && sql[i + 1] === "*") { const e = sql.indexOf("*/", i + 2); i = e < 0 ? sql.length : e + 2; continue; }
    if (c === "'") { const m = rest.match(/^'(?:[^']|'')*'/); const s = m ? m[0] : rest; cur += s; i += s.length; continue; }
    if (c === '"') { const m = rest.match(/^"(?:[^"]|"")*"/); const s = m ? m[0] : rest; cur += s; i += s.length; continue; }
    if (c === "$") {
      const m = rest.match(/^\$([A-Za-z_][A-Za-z0-9_]*)?\$/);
      if (m) { const tag = m[0]; const e = sql.indexOf(tag, i + tag.length); const end = e < 0 ? sql.length : e + tag.length; cur += sql.slice(i, end); i = end; continue; }
    }
    if (c === ";") { if (cur.trim()) out.push(cur.trim()); cur = ""; i++; continue; }
    cur += c; i++;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}
