// The settings as buttons: in the window behind the toolbar icon, behind 火 on the video, and as the question at the
// first start. A click saves one value to chrome.storage.local under the setting's name. Open videos take it over by
// themselves: apply() in content.ts.
import { credit } from "../data/jlpt-kanji.json";
import { SAMPLES } from "./engine";

export const DEFAULTS = { english: false, meanings: true, scale: 1, waits: false }; // no level: that one has to be asked

const SETTINGS = {
  level: { label: "Which kanji can you read?", choices: { "None yet": 6, N5: 5, N4: 4, N3: 3, N2: 2, N1: 1 } },
  english: { label: "English line", choices: { "When I point": false, Always: true } },
  meanings: { label: "Meanings", choices: { Show: true, Hide: false } },
  scale: { label: "Text size", choices: { Small: 0.8, Normal: 1, Large: 1.25 } },
  waits: { label: "Video", choices: { "Plays on": false, "Waits when I point": true } },
};

/** An element with children. Strings become text, never HTML. */
export function el<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, ...children: (Node | string)[]) {
  const e = document.createElement(tag);
  e.className = className;
  e.append(...children);
  return e;
}

export function button(className: string, onClick: (b: HTMLButtonElement) => void, ...children: (Node | string)[]) {
  const b = el("button", className, ...children);
  b.type = "button";
  b.addEventListener("click", () => onClick(b));
  return b;
}

/** One setting with its choices. The level's are tiles with kanji to recognise. */
export function setting(name: keyof typeof SETTINGS): HTMLFieldSetElement {
  const { label, choices } = SETTINGS[name];
  const set = el("fieldset", "", el("legend", "", label));
  for (const [text, value] of Object.entries(choices)) {
    const b = button("ct-choice", () => chrome.storage.local.set({ [name]: value }), text);
    [b.name, b.value] = [name, String(value)];
    set.append(b);
    if (name !== "level") continue;
    const kanji = el("span", "", SAMPLES[value as number] ?? "あいう");
    kanji.lang = "ja"; // Japanese letter shapes, not Chinese ones
    b.append(kanji);
    set.className = "ct-tiles";
    set.title = credit;
  }
  return set;
}

/** Marks the saved choices, wherever they stand on this page. */
export function show(saved: Record<string, unknown>): void {
  const now: Record<string, unknown> = { ...DEFAULTS, ...saved };
  for (const b of document.querySelectorAll<HTMLButtonElement>(".ct-choice")) b.ariaPressed = String(b.value === String(now[b.name]));
}
