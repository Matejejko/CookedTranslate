import { describe, expect, it } from "vitest";
import { parseJson3 } from "../src/engine";

describe("parseJson3", () => {
  it("joins segments, converts times, drops newline-only and segment-less events", () => {
    const json = JSON.stringify({
      events: [
        { tStartMs: 0, dDurationMs: 1500, segs: [{ utf8: "こんにちは" }, { utf8: "世界" }] },
        { tStartMs: 1500, dDurationMs: 10, segs: [{ utf8: "\n" }] }, // ASR line-break event
        { tStartMs: 2000 }, // window definition, no text
        { tStartMs: 61500, dDurationMs: 2000, segs: [{ utf8: "二行\n目" }] },
      ],
    });
    expect(parseJson3(json)).toEqual([
      { start: 0, end: 1.5, text: "こんにちは世界" },
      { start: 61.5, end: 63.5, text: "二行 目" },
    ]);
  });

  it("returns no lines when there are no events", () => {
    expect(parseJson3("{}")).toEqual([]);
  });

  it("throws on an empty body, which is what a missing PO token looks like", () => {
    expect(() => parseJson3("")).toThrow();
  });
});
