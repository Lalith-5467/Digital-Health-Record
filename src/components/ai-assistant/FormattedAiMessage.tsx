import React from 'react';

interface FormattedAiMessageProps {
  content: string;
  isUser?: boolean;
}

/**
 * Render inline **bold** and *italic* segments without dangerous HTML injection.
 */
function renderInlineSegments(text: string, isUser: boolean): React.ReactNode[] {
  const tokenRegex = /(\*\*[^*]+\*\*|\*[^*]+\*)/g;
  const parts = text.split(tokenRegex);

  return parts.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return (
        <strong
          key={idx}
          className={
            isUser
              ? 'font-extrabold text-white'
              : 'font-bold text-slate-900 dark:text-white'
          }
        >
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith('*') && part.endsWith('*') && part.length > 2) {
      return (
        <em
          key={idx}
          className={
            isUser
              ? 'italic text-teal-50'
              : 'italic text-slate-600 dark:text-slate-300'
          }
        >
          {part.slice(1, -1)}
        </em>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

/**
 * Cleanly formats structured clinical text: standalone headings, bullets (- / •),
 * numbered steps (1.), and paragraphs without displaying raw markdown asterisks.
 */
export const FormattedAiMessage: React.FC<FormattedAiMessageProps> = ({
  content,
  isUser = false,
}) => {
  const lines = (content || '').split('\n');
  const blocks: React.ReactNode[] = [];
  let i = 0;

  while (i < lines.length) {
    const rawLine = lines[i];
    const trimmed = rawLine.trim();

    if (!trimmed) {
      i += 1;
      continue;
    }

    // Bullet list group (- item or • item or * item)
    if (/^([-•]|\*(?!\*))\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^([-•]|\*(?!\*))\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^([-•]|\*(?!\*))\s+/, ''));
        i += 1;
      }
      blocks.push(
        <ul key={`ul-${i}`} className="space-y-1.5 pl-4 my-1.5 list-disc marker:text-[#00a896] dark:marker:text-cyan-400">
          {items.map((item, idx) => (
            <li key={idx} className="leading-relaxed">
              {renderInlineSegments(item, isUser)}
            </li>
          ))}
        </ul>
      );
      continue;
    }

    // Numbered list group (1. item)
    if (/^\d+\.\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^\d+\.\s+/, ''));
        i += 1;
      }
      blocks.push(
        <ol key={`ol-${i}`} className="space-y-1.5 pl-4 my-1.5 list-decimal marker:font-semibold marker:text-[#00a896] dark:marker:text-cyan-400">
          {items.map((item, idx) => (
            <li key={idx} className="leading-relaxed">
              {renderInlineSegments(item, isUser)}
            </li>
          ))}
        </ol>
      );
      continue;
    }

    // Standalone bold heading line (e.g. "**Section Heading**")
    if (/^\*\*[^*]+\*\*:?$/.test(trimmed)) {
      const cleanHeading = trimmed.replace(/^\*\*|\*\*:?$/g, '');
      blocks.push(
        <h5
          key={`h-${i}`}
          className={`text-xs font-extrabold tracking-tight pt-1 first:pt-0 ${
            isUser ? 'text-white' : 'text-slate-900 dark:text-cyan-200'
          }`}
        >
          {cleanHeading}
        </h5>
      );
      i += 1;
      continue;
    }

    // Standard paragraph
    blocks.push(
      <p key={`p-${i}`} className="leading-relaxed">
        {renderInlineSegments(trimmed, isUser)}
      </p>
    );
    i += 1;
  }

  return <div className="space-y-1.5">{blocks}</div>;
};
