import React, { useMemo } from 'react';

interface MarkdownMessageProps {
  content: string;
}

// Inline parser for bold, italic, code, and safe http/https links
function parseInline(text: string): React.ReactNode[] {
  const sanitizedText = text.replace(/<br\s*\/?>/gi, ' ');
  const regex = /(\[[^\]]+\]\(https?:\/\/[^\s)]+\)|\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`)/g;
  const parts = sanitizedText.split(regex);

  return parts.map((part, index) => {
    const linkMatch = part.match(/^\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)$/);
    if (linkMatch) {
      return (
        <a
          key={index}
          href={linkMatch[2]}
          target="_blank"
          rel="noopener noreferrer"
          className="text-[#60A5FA] underline decoration-[#60A5FA]/50 hover:text-[#93C5FD] transition-colors"
        >
          {linkMatch[1]}
        </a>
      );
    }
    if (part.startsWith('**') && part.endsWith('**')) {
      return (
        <strong key={index} className="font-semibold text-white">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if ((part.startsWith('*') && part.endsWith('*')) || (part.startsWith('_') && part.endsWith('_'))) {
      return (
        <em key={index} className="italic text-white/90">
          {part.slice(1, -1)}
        </em>
      );
    }
    if (part.startsWith('`') && part.endsWith('`')) {
      return (
        <code key={index} className="px-1.5 py-0.5 rounded bg-white/10 text-[#60A5FA] text-xs font-mono">
          {part.slice(1, -1)}
        </code>
      );
    }
    return part;
  });
}

export default function MarkdownMessage({ content }: MarkdownMessageProps) {
  const elements = useMemo(() => {
    if (!content) return null;

    const lines = content.split('\n');
    const nodes: React.ReactNode[] = [];
    let i = 0;

    while (i < lines.length) {
      const line = lines[i];
      const trimmed = line.trim();

      // Empty line
      if (!trimmed) {
        i++;
        continue;
      }

      // Horizontal rule (--- or ***)
      if (trimmed === '---' || trimmed === '***' || trimmed === '___') {
        nodes.push(<hr key={`hr-${i}`} className="my-3.5 border-t border-white/10" />);
        i++;
        continue;
      }

      // 1. Table detection (starts with |)
      if (trimmed.startsWith('|') && trimmed.endsWith('|')) {
        const tableLines: string[] = [];
        while (i < lines.length && lines[i].trim().startsWith('|') && lines[i].trim().endsWith('|')) {
          tableLines.push(lines[i].trim());
          i++;
        }

        if (tableLines.length >= 2) {
          const headerRow = tableLines[0]
            .slice(1, -1)
            .split('|')
            .map((c) => c.trim());
          
          // Check if row 1 is separator (e.g. |---|---|)
          const isSeparator = /^\|?(\s*:?-+:?\s*\|?)+$/.test(tableLines[1]);
          const bodyRows = tableLines.slice(isSeparator ? 2 : 1).map((r) =>
            r
              .slice(1, -1)
              .split('|')
              .map((c) => c.trim())
          );

          nodes.push(
            <div key={`table-${i}`} className="overflow-x-auto my-3 rounded-xl border border-white/10 bg-[#141414] shadow-sm">
              <table className="w-full text-left text-xs sm:text-sm border-collapse">
                <thead className="bg-white/10 text-white font-semibold border-b border-white/10">
                  <tr>
                    {headerRow.map((h, hIdx) => (
                      <th key={hIdx} className="px-3.5 py-2.5">
                        {parseInline(h)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5">
                  {bodyRows.map((row, rIdx) => (
                    <tr key={rIdx} className="hover:bg-white/5 transition-colors">
                      {row.map((cell, cIdx) => (
                        <td key={cIdx} className="px-3.5 py-2.5 text-white/85">
                          {parseInline(cell)}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
          continue;
        }
      }

      // 2. Headers
      if (trimmed.startsWith('### ')) {
        nodes.push(
          <h3 key={`h3-${i}`} className="text-[16px] sm:text-[17px] font-bold text-white mt-4 mb-2 flex items-center gap-1.5 tracking-tight">
            {parseInline(trimmed.slice(4))}
          </h3>
        );
        i++;
        continue;
      }
      if (trimmed.startsWith('## ')) {
        nodes.push(
          <h2 key={`h2-${i}`} className="text-[18px] sm:text-[19px] font-bold text-white mt-5 mb-2.5 pb-1 border-b border-white/10 flex items-center gap-2">
            {parseInline(trimmed.slice(3))}
          </h2>
        );
        i++;
        continue;
      }
      if (trimmed.startsWith('# ')) {
        nodes.push(
          <h1 key={`h1-${i}`} className="text-[20px] sm:text-[22px] font-extrabold text-white mt-5 mb-3 tracking-tight">
            {parseInline(trimmed.slice(2))}
          </h1>
        );
        i++;
        continue;
      }

      // 3. Blockquote / Callout (starts with >)
      if (trimmed.startsWith('>')) {
        const quoteLines: string[] = [];
        while (i < lines.length && lines[i].trim().startsWith('>')) {
          quoteLines.push(lines[i].trim().replace(/^>\s?/, ''));
          i++;
        }
        nodes.push(
          <div key={`quote-${i}`} className="border-l-[3.5px] border-[#0A84FF] bg-[#0A84FF]/10 rounded-r-xl px-4 py-2.5 my-3 text-[14px] text-white/90 leading-relaxed">
            {parseInline(quoteLines.join(' '))}
          </div>
        );
        continue;
      }

      // 4. Bullet lists (starts with - , * , • )
      if (/^[-*•]\s+/.test(trimmed)) {
        const listItems: string[] = [];
        while (i < lines.length && /^[-*•]\s+/.test(lines[i].trim())) {
          listItems.push(lines[i].trim().replace(/^[-*•]\s+/, ''));
          i++;
        }
        nodes.push(
          <ul key={`ul-${i}`} className="my-2.5 space-y-2 pl-1">
            {listItems.map((item, idx) => (
              <li key={idx} className="flex items-start gap-2.5 text-[14.5px] text-white/90 leading-relaxed">
                <span className="w-1.5 h-1.5 rounded-full bg-[#0A84FF] mt-2 shrink-0" />
                <span className="flex-1">{parseInline(item)}</span>
              </li>
            ))}
          </ul>
        );
        continue;
      }

      // 5. Numbered lists (starts with 1. , 2. )
      if (/^\d+\.\s+/.test(trimmed)) {
        const listItems: string[] = [];
        while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
          listItems.push(lines[i].trim().replace(/^\d+\.\s+/, ''));
          i++;
        }
        nodes.push(
          <ol key={`ol-${i}`} className="my-2.5 space-y-2 pl-1">
            {listItems.map((item, idx) => (
              <li key={idx} className="flex items-start gap-2.5 text-[14.5px] text-white/90 leading-relaxed">
                <span className="text-xs font-bold text-[#0A84FF] bg-[#0A84FF]/15 px-1.5 py-0.5 rounded-md mt-0.5 shrink-0">
                  {idx + 1}
                </span>
                <span className="flex-1">{parseInline(item)}</span>
              </li>
            ))}
          </ol>
        );
        continue;
      }

      // 6. Regular paragraph
      nodes.push(
        <p key={`p-${i}`} className="text-[14.5px] sm:text-[15px] leading-relaxed text-white/90 my-2">
          {parseInline(trimmed)}
        </p>
      );
      i++;
    }

    return nodes;
  }, [content]);

  return <div className="space-y-1">{elements}</div>;
}
