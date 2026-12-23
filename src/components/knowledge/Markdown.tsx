import { ReactNode } from "react";

export interface Block { type: "heading" | "paragraph" | "bullets" | "numbers"; level: number; lines: string[] }

/**
 * Headings, lists, bold and paragraphs only. Everything becomes React elements, so text is never run as HTML.
 * A short numbered line such as "3.2 Leave" counts as a heading unless it is part of a list, as on the server.
 */
export function parse(body: string): Block[] {
  const lines = body.split(/\r?\n/);
  const numbered = (line = "") => /^\s*\d+[.)]?\s+/.test(line);
  const out: Block[] = [];
  let joined = false;
  lines.forEach((line, i) => {
    const hash = /^(#{1,6})\s+(.+)$/.exec(line);
    const section = /^(\d+(?:\.\d+)*\.?\s+[A-Z][^.!?]{2,80})$/.exec(line.trim());
    const bullet = /^\s*[-*]\s+(.*)$/.exec(line);
    const number = /^\s*\d+[.)]\s+(.*)$/.exec(line);
    const add = (type: Block["type"], text: string) => {
      const last = out.at(-1);
      if (joined && last?.type === type) last.lines.push(text);
      else out.push({ type, level: 0, lines: [text] });
      joined = true;
    };
    if (hash) out.push({ type: "heading", level: hash[1].length, lines: [hash[2].trim()] });
    else if (section && !numbered(lines[i - 1]) && !numbered(lines[i + 1])) out.push({ type: "heading", level: 2, lines: [section[1]] });
    else if (bullet) return add("bullets", bullet[1]);
    else if (number) return add("numbers", number[1]);
    else if (line.trim()) return add("paragraph", line);
    joined = false;
  });
  return out;
}

const bold = (text: string): ReactNode[] => text.split(/\*\*(.+?)\*\*/g).map((part, i) => (i % 2 ? <strong key={i}>{part}</strong> : part));

export function Markdown({ blocks }: { blocks: Block[] }) {
  return (
    <div className="space-y-3 text-sm leading-relaxed [overflow-wrap:anywhere]">
      {blocks.map((b, i) => {
        if (b.type === "heading") {
          const Tag = b.level <= 1 ? "h3" : b.level === 2 ? "h4" : "h5";
          return <Tag key={i} id={`h-${i}`} className={b.level <= 1 ? "scroll-mt-20 pt-2 text-lg font-semibold" : "scroll-mt-20 pt-1 text-base font-semibold"}>{bold(b.lines[0])}</Tag>;
        }
        if (b.type === "paragraph") return <p key={i} className="whitespace-pre-wrap">{bold(b.lines.join("\n"))}</p>;
        const List = b.type === "bullets" ? "ul" : "ol";
        return <List key={i} className={b.type === "bullets" ? "list-disc space-y-1 pl-5" : "list-decimal space-y-1 pl-5"}>{b.lines.map((l, j) => <li key={j}>{bold(l)}</li>)}</List>;
      })}
    </div>
  );
}
