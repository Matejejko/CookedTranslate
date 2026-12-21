// Isolated world. Spike UI: a debug box listing what page-hook captured, plus
// the DOM fallback (reading YouTube's rendered captions), so we can see on real
// YouTube which capture path works before building the overlay.
import { parseJson3 } from "./engine";

const report: string[] = [];
const domTexts = new Set<string>();
let box: HTMLDivElement | undefined;
let shown = "";

// Page messages are untrusted: we only parse JSON and render with textContent.
window.addEventListener("message", (e: MessageEvent) => {
  if (e.source !== window || e.data?.source !== "cookedtranslate") return;
  const { via, url, body } = e.data as { via: string; url: string; body: string };
  const p = new URL(url, location.href).searchParams;
  let result: string;
  try {
    result = `${parseJson3(body).length} lines`;
  } catch {
    result = body ? `not json3: ${body.slice(0, 40)}` : "EMPTY body (PO token missing?)";
  }
  const track = p.has("tlang") ? `EN(tlang=${p.get("tlang")})` : "original";
  report.push(
    `${track} v=${p.get("v")} lang=${p.get("lang")} kind=${p.get("kind") ?? "manual"} fmt=${p.get("fmt")} via=${via}: ${result}`,
  );
  console.log("[CookedTranslate spike]", report.at(-1), { url, sample: body.slice(0, 300) });
  render();
});

// DOM fallback: the caption text YouTube is currently displaying.
setInterval(() => {
  document.querySelectorAll(".ytp-caption-segment").forEach((el) => {
    const t = el.textContent?.trim();
    if (t) domTexts.add(t);
  });
  render();
}, 500);

function render(): void {
  const text = [
    "CookedTranslate spike",
    ...(report.length ? report : ["no caption files captured yet: turn on Japanese subtitles (CC)"]),
    `DOM fallback: ${domTexts.size} distinct caption texts seen`,
  ].join("\n");
  if (text === shown || !document.body) return;
  shown = text;
  if (!box) {
    box = document.body.appendChild(document.createElement("div"));
    box.id = "cookedtranslate-spike";
    Object.assign(box.style, {
      position: "fixed",
      top: "8px",
      left: "8px",
      zIndex: "99999",
      background: "rgba(0,0,0,0.85)",
      color: "#7CFC00",
      font: "12px monospace",
      padding: "6px 8px",
      whiteSpace: "pre",
      pointerEvents: "none",
    });
  }
  box.textContent = text;
}
