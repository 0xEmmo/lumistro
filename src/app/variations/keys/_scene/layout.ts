/**
 * A 65% ANSI layout (68 keys, arrows included) plus a four-key macro pad.
 * Units are key units ("u"): 1u is the 19.05 mm pitch of a standard key.
 */

export type KeyKind = "alpha" | "mod" | "accent" | "macro";

export type KeyDef = {
  /** Stable id: the primary KeyboardEvent.code, or MacroN for the pad. */
  id: string;
  /** Every KeyboardEvent.code that presses this key. */
  codes: string[];
  /** Main legend. */
  label: string;
  /** Shifted legend for number and symbol keys, or the pad number. */
  sub?: string;
  /** Width in units. */
  w: number;
  /** Depth in units (the macro pad uses larger caps). */
  d: number;
  /** Profile row: 0 is the number row, 4 the space row. */
  row: number;
  /** Left edge in units from the left of its board. */
  x: number;
  /** Back edge in units from the back of its board. */
  y: number;
  kind: KeyKind;
  /** How the legend is set: centred letters, small text on the top left, the pad, or nothing. */
  legend: "center" | "corner" | "macro" | "none";
  /** Character typed when the key is clicked on the model. */
  char?: string;
  /** Macro pad index, 0 to 3. */
  macro?: number;
};

type Spec = [id: string, label: string, w?: number, extra?: Partial<KeyDef>];

const letters = (s: string): Spec[] =>
  s.split("").map((c) => [`Key${c}`, c, 1, { char: c.toLowerCase() }] as Spec);

const ROWS: Spec[][] = [
  [
    ["Escape", "esc", 1, { kind: "accent", legend: "corner", codes: ["Escape", "Backquote"] }],
    ..."1234567890".split("").map((n, i) => [`Digit${n}`, n, 1, { sub: "!@#$%^&*()"[i], char: n }] as Spec),
    ["Minus", "-", 1, { sub: "_", char: "-" }],
    ["Equal", "=", 1, { sub: "+", char: "=" }],
    ["Backspace", "backspace", 2, { kind: "mod", legend: "corner" }],
    ["Delete", "del", 1, { kind: "mod", legend: "corner", codes: ["Delete", "Insert"] }],
  ],
  [
    ["Tab", "tab", 1.5, { kind: "mod", legend: "corner" }],
    ...letters("QWERTYUIOP"),
    ["BracketLeft", "[", 1, { sub: "{", char: "[" }],
    ["BracketRight", "]", 1, { sub: "}", char: "]" }],
    ["Backslash", "\\", 1.5, { sub: "|", char: "\\" }],
    ["PageUp", "pg up", 1, { kind: "mod", legend: "corner", codes: ["PageUp", "Home"] }],
  ],
  [
    ["CapsLock", "caps lock", 1.75, { kind: "mod", legend: "corner" }],
    ...letters("ASDFGHJKL"),
    ["Semicolon", ";", 1, { sub: ":", char: ";" }],
    ["Quote", "'", 1, { sub: '"', char: "'" }],
    ["Enter", "enter", 2.25, { kind: "accent", legend: "corner", codes: ["Enter", "NumpadEnter"] }],
    ["PageDown", "pg dn", 1, { kind: "mod", legend: "corner" }],
  ],
  [
    ["ShiftLeft", "shift", 2.25, { kind: "mod", legend: "corner" }],
    ...letters("ZXCVBNM"),
    ["Comma", ",", 1, { sub: "<", char: "," }],
    ["Period", ".", 1, { sub: ">", char: "." }],
    ["Slash", "/", 1, { sub: "?", char: "/" }],
    ["ShiftRight", "shift", 1.75, { kind: "mod", legend: "corner" }],
    ["ArrowUp", "↑", 1, { kind: "mod" }],
    ["End", "end", 1, { kind: "mod", legend: "corner" }],
  ],
  [
    ["ControlLeft", "ctrl", 1.25, { kind: "mod", legend: "corner" }],
    ["AltLeft", "opt", 1.25, { kind: "mod", legend: "corner" }],
    ["MetaLeft", "cmd", 1.25, { kind: "mod", legend: "corner", codes: ["MetaLeft", "OSLeft"] }],
    ["Space", "", 6.25, { legend: "none", char: " " }],
    ["MetaRight", "cmd", 1, { kind: "mod", legend: "corner", codes: ["MetaRight", "OSRight"] }],
    ["AltRight", "opt", 1, { kind: "mod", legend: "corner" }],
    ["ControlRight", "ctrl", 1, { kind: "mod", legend: "corner", codes: ["ControlRight", "ContextMenu"] }],
    ["ArrowLeft", "←", 1, { kind: "mod" }],
    ["ArrowDown", "↓", 1, { kind: "mod" }],
    ["ArrowRight", "→", 1, { kind: "mod" }],
  ],
];

export const BOARD_W = 16;
export const BOARD_D = 5;
export const PAD_W = 3;
export const PAD_D = 3;

export const boardKeys: KeyDef[] = ROWS.flatMap((row, r) => {
  let x = 0;
  return row.map(([id, label, w = 1, extra = {}]) => {
    const key: KeyDef = {
      id,
      codes: [id],
      label,
      w,
      d: 1,
      row: r,
      x,
      y: r,
      kind: "alpha",
      legend: "center",
      ...extra,
    };
    x += w;
    return key;
  });
});

export const MACRO_LABELS = ["Work", "Experience", "About", "Contact"] as const;

/** The macro pad: a 2 by 2 grid of 1.5u caps, also pressed by the real 1 to 4 keys. */
export const macroKeys: KeyDef[] = MACRO_LABELS.map((label, i) => ({
  id: `Macro${i + 1}`,
  codes: [`Digit${i + 1}`, `Numpad${i + 1}`],
  label,
  sub: String(i + 1),
  w: 1.5,
  d: 1.5,
  row: 2,
  x: (i % 2) * 1.5,
  y: Math.floor(i / 2) * 1.5,
  kind: "macro",
  legend: "macro",
  macro: i,
}));

export const allKeys: KeyDef[] = [...boardKeys, ...macroKeys];

/** KeyboardEvent.code to the ids of every key it presses. */
export const codeToIds: Map<string, string[]> = (() => {
  const map = new Map<string, string[]>();
  for (const k of allKeys) {
    for (const c of k.codes) {
      const list = map.get(c) ?? [];
      list.push(k.id);
      map.set(c, list);
    }
  }
  return map;
})();

export const keyById: Map<string, KeyDef> = new Map(allKeys.map((k) => [k.id, k]));

const SHIFTED: Record<string, string> = {
  "!": "Digit1", "@": "Digit2", "#": "Digit3", $: "Digit4", "%": "Digit5", "^": "Digit6", "&": "Digit7",
  "*": "Digit8", "(": "Digit9", ")": "Digit0", _: "Minus", "+": "Equal", "{": "BracketLeft", "}": "BracketRight",
  "|": "Backslash", ":": "Semicolon", '"': "Quote", "<": "Comma", ">": "Period", "?": "Slash", "~": "Escape",
};

const PLAIN: Record<string, string> = {
  " ": "Space", "-": "Minus", "=": "Equal", "[": "BracketLeft", "]": "BracketRight", "\\": "Backslash",
  ";": "Semicolon", "'": "Quote", ",": "Comma", ".": "Period", "/": "Slash", "`": "Escape",
};

/** Maps a typed character to its physical key, and whether Shift is held for it. */
export function charToCode(ch: string): { code: string; shift: boolean } | null {
  if (/^[a-z]$/.test(ch)) return { code: `Key${ch.toUpperCase()}`, shift: false };
  if (/^[A-Z]$/.test(ch)) return { code: `Key${ch}`, shift: true };
  if (/^[0-9]$/.test(ch)) return { code: `Digit${ch}`, shift: false };
  if (PLAIN[ch]) return { code: PLAIN[ch], shift: false };
  if (SHIFTED[ch]) return { code: SHIFTED[ch], shift: true };
  // Accented letters press their base letter.
  const base = ch.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  if (base !== ch && base.length === 1) return charToCode(base);
  return null;
}
