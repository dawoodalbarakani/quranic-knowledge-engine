import { buildHighlightSegments } from '@/lib/highlight-text';

export function HighlightedText({
  text,
  query,
  normalize = false,
  mode = 'contains'
}: {
  text: string;
  query: string;
  normalize?: boolean;
  mode?: string;
}) {
  const segments = buildHighlightSegments(text, query, { normalize, mode });
  return (
    <>
      {segments.map((seg, idx) =>
        seg.matched ? (
          <mark
            key={idx}
            className="rounded-[3px] bg-primary/15 px-0.5 text-foreground ring-1 ring-primary/25 dark:bg-primary/25 dark:text-foreground"
          >
            {seg.text}
          </mark>
        ) : (
          <span key={idx}>{seg.text}</span>
        )
      )}
    </>
  );
}
