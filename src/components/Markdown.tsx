// A small, safe Markdown renderer for Bot replies: text is escaped first, then a few
// constructs (code, bold, italics, links, headings, lists) are turned into HTML.
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function inline(s: string): string {
  return s
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/(^|[^*])\*([^*\s][^*]*)\*/g, "$1<em>$2</em>")
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noreferrer">$1</a>')
    .replace(/\[([^\]]+)\]\((\/[a-zA-Z0-9\-/]*)\)/g, '<a href="$2">$1</a>') // links inside Bot HQ
    .replace(/(^|[\s(])(https?:\/\/[^\s<)]+)/g, '$1<a href="$2" target="_blank" rel="noreferrer">$2</a>')
    // Backslash escapes (\\< \\_ …) outside code; entities were escaped above, so they stay safe.
    .replace(/<code>.*?<\/code>|\\(&(?:lt|gt|amp|quot);|[_*~#.!-])/g, (all, char?: string) => char ?? all);
}

export function toHtml(md: string): string {
  const out: string[] = [];
  const blocks = esc(md).split(/```/);
  blocks.forEach((block, i) => {
    if (i % 2 === 1) {
      out.push(`<pre><code>${block.replace(/^[a-z]*\n/, "")}</code></pre>`);
      return;
    }
    let list: "ul" | "ol" | null = null;
    const close = () => {
      if (list) out.push(`</${list}>`);
      list = null;
    };
    let table: string[][] | null = null;
    const flushTable = () => {
      if (!table) return;
      const [head, ...rows] = table;
      const cells = (r: string[], tag: string) => r.map((c) => `<${tag}>${inline(c)}</${tag}>`).join("");
      const hasHead = head!.some((c) => c.trim());
      out.push(
        `<table>${hasHead ? `<thead><tr>${cells(head!, "th")}</tr></thead>` : ""}<tbody>${(hasHead ? rows : table)
          .map((r) => `<tr>${cells(r, "td")}</tr>`)
          .join("")}</tbody></table>`,
      );
      table = null;
    };
    for (const raw of block.split("\n")) {
      const line = raw.trimEnd();
      if (/^\s*\|.*\|\s*$/.test(line)) {
        close();
        if (/^\s*\|[\s:|-]+\|\s*$/.test(line)) continue; // |---|---| separator row
        (table ??= []).push(line.trim().slice(1, -1).split("|").map((c) => c.trim()));
        continue;
      }
      flushTable();
      const ul = line.match(/^\s*[-*•]\s+(.*)$/);
      const ol = line.match(/^\s*\d+[.)]\s+(.*)$/);
      const h = line.match(/^(#{1,3})\s+(.*)$/);
      if (ul || ol) {
        const kind = ul ? "ul" : "ol";
        if (list !== kind) {
          close();
          out.push(`<${kind}>`);
          list = kind;
        }
        out.push(`<li>${inline((ul ?? ol)![1]!)}</li>`);
      } else {
        close();
        if (h) out.push(`<h${h[1]!.length + 2}>${inline(h[2]!)}</h${h[1]!.length + 2}>`);
        else if (line.trim()) out.push(`<p>${inline(line)}</p>`);
      }
    }
    close();
    flushTable();
  });
  return out.join("");
}

export function Markdown({ text, className = "" }: { text: string; className?: string }) {
  return <div className={`prose-bot ${className}`} dangerouslySetInnerHTML={{ __html: toHtml(text) }} />;
}
