"""
Weekend-1 gate: is Gemini translating YouTube's own JP captions clearly
better than YouTube's auto-translate? Writes a side-by-side markdown file.

    pip install yt-dlp google-genai python-dotenv
    python scripts/compare_subs.py VIDEO_ID [VIDEO_ID ...]
    python scripts/compare_subs.py --selftest

Needs GEMINI_API_KEY (env or .env). Chrome Live Translate has to be
judged by hand: play the video with it on and note what you see.
"""

import json
import os
import subprocess
import sys
import tempfile
from pathlib import Path

MODEL = os.environ.get("GEMINI_MODEL", "gemini-flash-lite-latest")
BATCH = 80  # caption lines per Gemini call


def parse_json3(text: str) -> list[tuple[float, str]]:
    """YouTube json3 captions -> [(start_seconds, line)], empty lines dropped."""
    out = []
    for ev in json.loads(text).get("events", []):
        line = "".join(s.get("utf8", "") for s in ev.get("segs") or []).strip()
        if line:
            out.append((ev["tStartMs"] / 1000, line.replace("\n", " ")))
    return out


def fetch_captions(video_id: str, tmp: Path) -> tuple[list, list]:
    """Returns (japanese_lines, youtube_english_lines). Captions only, no audio."""
    subprocess.run(
        [sys.executable, "-m", "yt_dlp", "--skip-download",
         "--write-subs", "--write-auto-subs", "--sub-langs", "ja,ja-orig,en",
         "--sub-format", "json3", "-o", str(tmp / "%(id)s.%(ext)s"),
         "--quiet", "--no-warnings", f"https://www.youtube.com/watch?v={video_id}"],
        check=True,
    )

    def load(*langs):
        for lang in langs:
            p = tmp / f"{video_id}.{lang}.json3"
            if p.exists():
                return parse_json3(p.read_text(encoding="utf-8"))
        return []

    return load("ja-orig", "ja"), load("en")


def gemini_translate(lines: list[str]) -> list[str]:
    from google import genai
    from google.genai import types

    client = genai.Client(api_key=os.environ["GEMINI_API_KEY"])
    out: list[str] = []
    for i in range(0, len(lines), BATCH):
        batch = lines[i:i + BATCH]
        resp = client.models.generate_content(
            model=MODEL,
            contents=(
                "Translate each Japanese subtitle line to natural English. These are "
                "consecutive lines from one video, so use the surrounding lines for "
                "context. Return a JSON array of strings, exactly one per input line, "
                "in the same order.\n\n" + json.dumps(batch, ensure_ascii=False)
            ),
            config=types.GenerateContentConfig(
                response_mime_type="application/json",
                response_schema=types.Schema(
                    type=types.Type.ARRAY, items=types.Schema(type=types.Type.STRING)
                ),
            ),
        )
        got = json.loads(resp.text or "[]")
        # Fail loudly: silently-empty output is the bug the old backend had.
        if len(got) != len(batch):
            raise RuntimeError(f"Gemini returned {len(got)} lines for {len(batch)}")
        out.extend(got)
    return out


def nearest(track: list[tuple[float, str]], t: float) -> str:
    return min(track, key=lambda x: abs(x[0] - t))[1] if track else "—"


def row(t: float, *cells: str) -> str:
    esc = [c.replace("|", "\\|") for c in cells]
    return f"| {int(t // 60)}:{int(t % 60):02d} | " + " | ".join(esc) + " |"


def compare(video_id: str) -> str:
    with tempfile.TemporaryDirectory() as d:
        ja, yt_en = fetch_captions(video_id, Path(d))
    if not ja:
        return f"## {video_id}\n\nNo Japanese caption track. Captions-first can't handle this video.\n"
    gem = gemini_translate([line for _, line in ja])
    rows = [row(t, line, nearest(yt_en, t), g) for (t, line), g in zip(ja, gem)]
    return (f"## [{video_id}](https://www.youtube.com/watch?v={video_id})\n\n"
            "| time | Japanese | YouTube auto-translate | Gemini |\n|---|---|---|---|\n"
            + "\n".join(rows) + "\n")


def selftest() -> None:
    sample = json.dumps({"events": [
        {"tStartMs": 0, "segs": [{"utf8": "こんにちは"}, {"utf8": "世界"}]},
        {"tStartMs": 1500, "segs": [{"utf8": "\n"}]},
        {"tStartMs": 2000},
        {"tStartMs": 61500, "segs": [{"utf8": "二行\n目"}]},
    ]})
    assert parse_json3(sample) == [(0.0, "こんにちは世界"), (61.5, "二行 目")]
    assert nearest([(0, "a"), (10, "b")], 7) == "b"
    assert nearest([], 3) == "—"
    assert row(61.5, "a|b", "c") == "| 1:01 | a\\|b | c |"
    print("selftest ok")


if __name__ == "__main__":
    args = sys.argv[1:]
    if args == ["--selftest"]:
        selftest()
        sys.exit()
    if not args:
        sys.exit(__doc__)
    try:
        from dotenv import load_dotenv
        load_dotenv()
    except ImportError:
        pass
    out = Path("comparison.md")
    out.write_text("\n".join(compare(v) for v in args), encoding="utf-8")
    print(f"wrote {out}")
