// Pure logic: no DOM, no chrome APIs, so everything here is unit-tested.

export interface Line {
  start: number; // seconds
  end: number;
  text: string;
}

interface Json3Event {
  tStartMs?: number;
  dDurationMs?: number;
  segs?: { utf8?: string }[];
}

/** YouTube json3 captions -> lines. Drops empty and newline-only events. Throws on non-JSON. */
export function parseJson3(json: string): Line[] {
  const events: Json3Event[] = JSON.parse(json).events ?? [];
  const lines: Line[] = [];
  for (const ev of events) {
    const text = (ev.segs ?? []).map((s) => s.utf8 ?? "").join("").replace(/\n/g, " ").trim();
    if (!text) continue;
    const start = (ev.tStartMs ?? 0) / 1000;
    lines.push({ start, end: start + (ev.dDurationMs ?? 0) / 1000, text });
  }
  return lines;
}
