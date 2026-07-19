/**
 * Sheet-composition helpers — the vocabulary templates draw with (#293, #298).
 *
 * Everything here emits native gumi `LayoutNode`s, so the generated layout is a
 * real `LayoutDocV2` the user can PDF-export from gumi itself. The renderer
 * supports these kinds ONLY:
 *
 *   map-frame · text · title-block · shape (rect|ellipse|line) ·
 *   scale-bar · north-arrow · legend · image
 *
 * There is **no table kind**, so `keyValueTable` and `numberedList` compose
 * tables out of `text` + `shape` primitives. All coordinates are paper mm.
 */
import type { LayoutNode, LayoutSheet } from "@gumi/plugin-sdk";
import type { PaperSpec } from "./paper";

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** A legend row, matching the host legend element's `entries` prop. */
export interface LegendEntry {
  name: string;
  /** `#rrggbb` / `#rrggbbaa`. */
  color: string;
  kind: "point" | "line" | "polygon";
}

/* ------------------------------------------------------------------ nodes */

/** The generic node factory — every helper below funnels through this. */
export function node(
  id: string,
  kind: string,
  rect: Rect,
  props: Record<string, unknown> = {},
): LayoutNode {
  return {
    id,
    kind,
    transform: { x: rect.x, y: rect.y, rotation: 0, scale: 1 },
    size: { w: rect.w, h: rect.h },
    props,
  };
}

export interface TextOpts {
  /** Font size in mm (the renderer's `sizeMm`). */
  size?: number;
  align?: "left" | "center" | "right";
  color?: string;
  bold?: boolean;
}

export function text(id: string, value: string, rect: Rect, opts: TextOpts = {}): LayoutNode {
  return node(id, "text", rect, {
    text: value,
    size: opts.size ?? 2.4,
    align: opts.align ?? "left",
    color: opts.color ?? "#000000",
    bold: opts.bold ?? false,
  });
}

/**
 * A bordered text box whose content supports `{{token}}` interpolation by the
 * host — the right choice for a title block with project/date tokens.
 */
export function titleBlock(id: string, value: string, rect: Rect, opts: TextOpts = {}): LayoutNode {
  return node(id, "title-block", rect, {
    text: value,
    size: opts.size ?? 3,
    align: opts.align ?? "center",
    color: opts.color ?? "#000000",
  });
}

/** A rectangle — used for the boxes that divide an info column. */
export function box(
  id: string,
  rect: Rect,
  opts: { stroke?: string; fill?: string; strokeWidth?: number } = {},
): LayoutNode {
  return node(id, "shape", rect, {
    shapeType: "rect",
    stroke: opts.stroke ?? "#000000",
    fill: opts.fill ?? "none",
    strokeWidth: opts.strokeWidth ?? 0.5,
  });
}

/** A horizontal rule — table rows and box dividers. */
export function hline(
  id: string,
  at: { x: number; y: number; w: number },
  opts: { stroke?: string; strokeWidth?: number } = {},
): LayoutNode {
  return node(id, "shape", { ...at, h: 0.1 }, {
    shapeType: "line",
    stroke: opts.stroke ?? "#000000",
    strokeWidth: opts.strokeWidth ?? 0.3,
  });
}

/** The window onto model space. `grid` draws the labelled coordinate graticule. */
export function mapFrame(
  id: string,
  rect: Rect,
  opts: {
    sourceFileId: string | null;
    center: [number, number];
    scale: number;
    rotation?: number;
    grid?: boolean;
    gridMode?: "metric" | "geographic";
  },
): LayoutNode {
  return node(id, "map-frame", rect, {
    sourceFileId: opts.sourceFileId,
    center: opts.center,
    scale: opts.scale,
    rotation: opts.rotation ?? 0,
    grid: { enabled: opts.grid ?? false, mode: opts.gridMode ?? "metric" },
  });
}

export function legend(id: string, rect: Rect, entries: LegendEntry[]): LayoutNode {
  return node(id, "legend", rect, { entries });
}

/** Graphic scale bar; sizes itself from the bound frame's print scale. */
export function scaleBar(id: string, rect: Rect, frameId: string): LayoutNode {
  return node(id, "scale-bar", rect, { frameId });
}

/** North arrow; rotates with the bound frame. */
export function northArrow(id: string, rect: Rect, frameId: string): LayoutNode {
  return node(id, "north-arrow", rect, { frameId });
}

/* ----------------------------------------------------------- composites */

/**
 * A key/value table (LOKASI, the berkas metadata block). Emits one label + one
 * value `text` per row, an optional border, and a rule under each row.
 */
export function keyValueTable(
  idPrefix: string,
  rows: Array<[string, string]>,
  rect: Rect,
  opts: { rowH?: number; size?: number; labelFrac?: number; border?: boolean; rules?: boolean } = {},
): LayoutNode[] {
  const rowH = opts.rowH ?? 5;
  const size = opts.size ?? 2.3;
  const labelW = rect.w * (opts.labelFrac ?? 0.45);
  const out: LayoutNode[] = [];
  if (opts.border !== false) out.push(box(`${idPrefix}-box`, rect));
  rows.forEach(([label, value], i) => {
    const y = rect.y + i * rowH;
    out.push(text(`${idPrefix}-k${i}`, label, { x: rect.x + 1, y: y + 1, w: labelW - 2, h: rowH }, { size }));
    out.push(
      text(`${idPrefix}-v${i}`, value, { x: rect.x + labelW, y: y + 1, w: rect.w - labelW - 1, h: rowH }, { size }),
    );
    if (opts.rules && i < rows.length - 1) {
      out.push(hline(`${idPrefix}-r${i}`, { x: rect.x, y: y + rowH, w: rect.w }));
    }
  });
  return out;
}

/**
 * A numbered findings list (telaah's `Hasil Analisis`). The renderer splits on
 * `\n`, so long items are pre-wrapped here — there is no text metrics API, so
 * the wrap is a character-width estimate (≈0.55 × font size per glyph).
 */
export function numberedList(
  idPrefix: string,
  items: string[],
  rect: Rect,
  opts: { size?: number; lineH?: number; gap?: number } = {},
): LayoutNode[] {
  const size = opts.size ?? 2.1;
  const lineH = opts.lineH ?? size * 1.35;
  const gap = opts.gap ?? 1;
  const numW = 5;
  const bodyW = rect.w - numW;
  const out: LayoutNode[] = [];
  let y = rect.y;
  items.forEach((item, i) => {
    const lines = wrapText(item, bodyW, size);
    out.push(text(`${idPrefix}-n${i}`, `${i + 1}.`, { x: rect.x, y, w: numW, h: lineH }, { size }));
    out.push(
      text(`${idPrefix}-b${i}`, lines.join("\n"), { x: rect.x + numW, y, w: bodyW, h: lineH * lines.length }, { size }),
    );
    y += lineH * lines.length + gap;
  });
  return out;
}

/**
 * Group thousands with an explicit separator (Indonesian convention uses ".").
 *
 * QuickJS ships **no `Intl`**, so `Number.prototype.toLocaleString("id-ID")`
 * silently returns an ungrouped "1000". Anything printed on a sheet must format
 * numbers itself.
 */
export function groupThousands(n: number, sep = "."): string {
  const digits = Math.round(Math.abs(n)).toString();
  let out = "";
  for (let i = 0; i < digits.length; i += 1) {
    if (i > 0 && (digits.length - i) % 3 === 0) out += sep;
    out += digits[i];
  }
  return n < 0 ? `-${out}` : out;
}

/** Greedy word wrap to an estimated character budget for `widthMm`. */
export function wrapText(value: string, widthMm: number, sizeMm: number): string[] {
  const perChar = sizeMm * 0.55;
  const max = Math.max(8, Math.floor(widthMm / perChar));
  const lines: string[] = [];
  let line = "";
  for (const word of value.split(/\s+/)) {
    if (line.length === 0) line = word;
    else if (line.length + 1 + word.length <= max) line += ` ${word}`;
    else {
      lines.push(line);
      line = word;
    }
  }
  if (line) lines.push(line);
  return lines;
}

/**
 * Stack boxes down a column, returning one rect per height. Used to lay out the
 * info column without hand-computing every offset.
 */
export function stack(x: number, y: number, w: number, heights: number[], gap = 0): Rect[] {
  const out: Rect[] = [];
  let cursor = y;
  for (const h of heights) {
    out.push({ x, y: cursor, w, h });
    cursor += h + gap;
  }
  return out;
}

/* -------------------------------------------------------------- the sheet */

/** Assemble one print sheet. `children` are placed in paper space (mm). */
export function sheet(opts: {
  id: string;
  paper: PaperSpec;
  children: LayoutNode[];
  background?: string;
  position?: { x: number; y: number };
}): LayoutSheet {
  return {
    id: opts.id,
    size: { w: opts.paper.w, h: opts.paper.h },
    background: opts.background ?? "#ffffff",
    position: opts.position ?? { x: 0, y: 0 },
    root: {
      id: `${opts.id}-root`,
      transform: { x: 0, y: 0, rotation: 0, scale: 1 },
      children: opts.children,
    },
  };
}

/**
 * The shared page geometry: an outer border, a map frame on the left and an
 * info column on the right. Both v1 templates use this split (peta kerja A4,
 * telaah at the user's chosen size), so the proportions live here.
 */
export function pageLayout(p: PaperSpec, opts: { margin?: number; columnFrac?: number } = {}) {
  const margin = opts.margin ?? 6;
  const columnFrac = opts.columnFrac ?? 0.26;
  const inner: Rect = { x: margin, y: margin, w: p.w - margin * 2, h: p.h - margin * 2 };
  const colW = inner.w * columnFrac;
  const gap = 2;
  return {
    inner,
    map: { x: inner.x, y: inner.y, w: inner.w - colW - gap, h: inner.h } as Rect,
    column: { x: inner.x + inner.w - colW, y: inner.y, w: colW, h: inner.h } as Rect,
  };
}
