// 状態遷移図（UML の状態機械図）。状態を角丸の箱、遷移を矢印で描き、矢印に「イベント [ガード] / アクション」を添える。
// 配置と経路は、格子の図（layoutGrid）と共有する。状態に row と col を書く。同じ入力なら同じ出力。
// 往復の遷移は、1 つの経路を左右にずらした 2 本で描く。自己遷移は、状態の辺から出て戻る小さなループで描く。
import { arrow, frame, labelBlock, labelBlockSize, r1, text, type BoxClass } from "./svg-parts.ts";
import { need } from "./charts-more.ts";
import { layoutGrid, longest, type GridEdge, type GridLayout, type GridNode } from "./grid.ts";
import type { IconLoader } from "./icon.ts";

export type StateShape = "state" | "initial" | "final";
export type LoopSide = "top" | "right" | "bottom" | "left";
export interface StateNode {
  id: string;
  row: number;
  col: number;
  /** 1 行目が状態名（太字）。2 行目以降に、内部の動作（entry / …）を書ける。開始・終了では、省略する。 */
  lines?: string[];
  shape?: StateShape;
  cls?: BoxClass;
  icon?: string;
}
export interface Transition {
  from: string;
  to: string;
  event?: string;
  guard?: string;
  action?: string;
  /** 自己遷移のループを置く辺。省略すると、重ならない辺を、上、右、下、左の順に探す。 */
  side?: LoopSide;
}
export interface StateSpec {
  kind: "state";
  title: string;
  desc: string;
  states: StateNode[];
  transitions: Transition[];
  note?: string;
}

const SHAPES: StateShape[] = ["state", "initial", "final"];
const SIDES: LoopSide[] = ["top", "right", "bottom", "left"];
const OFFSET = 5;
const LOOP = { out: 22, span: 28 };
const key = (a: string, b: string) => `${a}\u0000${b}`;
const pairKey = (a: string, b: string) => (a < b ? key(a, b) : key(b, a));

/** 遷移のラベル。UML の形「イベント [ガード] / アクション」。どれもなければ空。 */
export const transitionLabel = (t: Transition): string =>
  [t.event?.trim(), t.guard?.trim() ? `[${t.guard.trim()}]` : "", t.action?.trim() ? `/ ${t.action.trim()}` : ""].filter((s) => s).join(" ");

/** 検査して、格子の図の節点と辺（往復は 1 本）、向きごとのラベル、自己遷移を返す。 */
function prepare(c: StateSpec) {
  need(Array.isArray(c.states) && c.states.length >= 2, "state: states は 2 つ以上");
  need(Array.isArray(c.transitions) && c.transitions.length >= 1, "state: transitions がない");
  const byId = new Map<string, StateNode>();
  for (const s of c.states) {
    need(!byId.has(s.id), `state: 状態の id「${s.id}」が重複`);
    byId.set(s.id, s);
    const shape = s.shape ?? "state";
    need(SHAPES.includes(shape), `state: 状態「${s.id}」の shape は state、initial、final のどれか（「${s.shape}」）`);
    if (shape === "state") need(Array.isArray(s.lines) && s.lines.length >= 1 && s.lines[0].trim() !== "", `state: 状態「${s.id}」の lines が空（1 行目に状態名を書く）`);
    else {
      need((s.lines ?? []).length === 0, `state: 「${s.id}」（${shape}）は、文字を持たない。lines を消す`);
      need(s.icon === undefined, `state: 「${s.id}」（${shape}）には、icon を付けられない。文字のない記号のため`);
    }
  }
  need(c.states.filter((s) => s.shape === "initial").length <= 1, "state: 開始（initial）は 1 つまで");
  const shapeOf = (id: string) => byId.get(id)?.shape ?? "state";
  const seen = new Set<string>();
  for (const t of c.transitions) {
    need(byId.has(t.from), `state: 遷移の元「${t.from}」が states にない`);
    need(byId.has(t.to), `state: 遷移の先「${t.to}」が states にない`);
    need(shapeOf(t.to) !== "initial", `state: 開始（${t.to}）へ入る遷移は描けない（${t.from}→${t.to}）`);
    need(shapeOf(t.from) !== "final", `state: 終了（${t.from}）から出る遷移は描けない（${t.from}→${t.to}）`);
    need(t.side === undefined || t.from === t.to, `state: side は、自己遷移（from と to が同じ）にだけ書ける（${t.from}→${t.to}）`);
    need(t.side === undefined || SIDES.includes(t.side), `state: side は top、right、bottom、left のどれか（「${t.side}」）`);
    const k = [t.from, t.to, t.event ?? "", t.guard ?? ""].join("\u0000");
    need(!seen.has(k), `state: 遷移「${t.from}→${t.to}」（${transitionLabel(t) || "ラベルなし"}）が重複`);
    seen.add(k);
  }
  // 辺: 組ごとに 1 本。向きは初出の遷移の向き
  const edges = new Map<string, GridEdge>();
  const labels = new Map<string, string[]>();
  const selfs = new Map<string, { labels: string[]; side?: LoopSide }>();
  for (const t of c.transitions) {
    const l = transitionLabel(t);
    if (t.from === t.to) {
      const s = selfs.get(t.from) ?? { labels: [] };
      if (l) s.labels.push(l);
      if (t.side) {
        need(s.side === undefined || s.side === t.side, `state: 「${t.from}」の自己遷移の side が食い違う`);
        s.side = t.side;
      }
      selfs.set(t.from, s);
      continue;
    }
    if (!edges.has(pairKey(t.from, t.to))) edges.set(pairKey(t.from, t.to), { from: t.from, to: t.to });
    const ls = labels.get(key(t.from, t.to)) ?? [];
    if (l) ls.push(l);
    labels.set(key(t.from, t.to), ls);
  }
  const nodes: GridNode[] = c.states.map((s) => ({ id: s.id, row: s.row, col: s.col, lines: s.lines, shape: s.shape === "initial" || s.shape === "final" ? s.shape : "box", cls: s.cls, icon: s.icon }));
  return { nodes, edges: [...edges.values()], labels, selfs, byId };
}

/** 直交の折れ線を、進む向きの左へ d だけずらす。端は、節点の辺に沿ってずれる。 */
export function offsetPolyline(pts: number[], d: number): number[] {
  const n = pts.length / 2;
  const normal = (i: number) => {
    const dx = pts[2 * i + 2] - pts[2 * i], dy = pts[2 * i + 3] - pts[2 * i + 1];
    const len = Math.hypot(dx, dy) || 1;
    return [dy / len, -dx / len];
  };
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    const a = i > 0 ? normal(i - 1) : null, b = i < n - 1 ? normal(i) : null;
    let [sx, sy] = a && b && (Math.abs(a[0] - b[0]) > 0.01 || Math.abs(a[1] - b[1]) > 0.01) ? [a[0] + b[0], a[1] + b[1]] : (a ?? b ?? [0, 0]);
    out.push(r1(pts[2 * i] + sx * d), r1(pts[2 * i + 1] + sy * d));
  }
  return out;
}

const reversePts = (pts: number[]): number[] => {
  const out: number[] = [];
  for (let i = pts.length - 2; i >= 0; i -= 2) out.push(pts[i], pts[i + 1]);
  return out;
};

type Box = { x: number; y: number; w: number; h: number };
interface Drawn {
  name: string;
  pts: number[];
  lines: string[];
  label?: Box;
}

/** 自己遷移のループと、ラベルの箱。ループは、辺の中央（ほかの矢印の出入り口）を避け、角に寄せる。 */
function loopOf(r: Box, side: LoopSide, lines: string[]): { pts: number[]; label?: Box; bbox: Box } {
  const { out, span } = LOOP;
  const sz = lines.length ? labelBlockSize(lines) : { w: 0, h: 0 };
  let pts: number[], label: Box | undefined;
  if (side === "top" || side === "bottom") {
    const xb = r.x + r.w - 10, xa = xb - span;
    const y0 = side === "top" ? r.y : r.y + r.h, y1 = side === "top" ? y0 - out : y0 + out;
    pts = [xa, y0, xa, y1, xb, y1, xb, y0];
    if (lines.length) label = { x: (xa + xb) / 2 - sz.w / 2, y: side === "top" ? y1 - 3 - sz.h : y1 + 3, w: sz.w, h: sz.h };
  } else {
    const s = Math.min(span, r.h / 2 - 4);
    const yb = r.y + r.h - 3, ya = yb - s;
    const x0 = side === "right" ? r.x + r.w : r.x, x1 = side === "right" ? x0 + out : x0 - out;
    pts = [x0, ya, x1, ya, x1, yb, x0, yb];
    if (lines.length) label = { x: side === "right" ? x1 + 4 : x1 - 4 - sz.w, y: (ya + yb) / 2 - sz.h / 2, w: sz.w, h: sz.h };
  }
  pts = pts.map(r1);
  const xs = [pts[0], pts[2], pts[4], pts[6]], ys = [pts[1], pts[3], pts[5], pts[7]];
  let bbox: Box = { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
  if (label) bbox = union(bbox, label);
  return { pts, label, bbox };
}

const union = (a: Box, b: Box): Box => {
  const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y);
  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y };
};
const over = (a: Box, b: Box) => a.x < b.x + b.w - 1 && a.x + a.w > b.x + 1 && a.y < b.y + b.h - 1 && a.y + a.h > b.y + 1;
const segBoxes = (pts: number[]): Box[] => {
  const out: Box[] = [];
  for (let k = 0; k + 3 < pts.length; k += 2) out.push({ x: Math.min(pts[k], pts[k + 2]) - 1, y: Math.min(pts[k + 1], pts[k + 3]) - 1, w: Math.abs(pts[k + 2] - pts[k]) + 2, h: Math.abs(pts[k + 3] - pts[k + 1]) + 2 });
  return out;
};

/** 線のラベルの箱。横の区間なら線の上（outside が下なら下）、縦の区間なら線の右（outside が左なら左）。 */
function labelBox(pts: number[], lines: string[], flip: boolean): { box: Box; horizontal: boolean } {
  const L = longest(pts);
  const { w, h } = labelBlockSize(lines);
  if (L.horizontal) return { box: { x: L.cx - w / 2, y: flip ? L.cy + 3 : L.cy - h - 3, w, h }, horizontal: true };
  return { box: { x: flip ? L.cx - 6 - w : L.cx + 6, y: L.cy - h / 2, w, h }, horizontal: false };
}

interface Loop {
  id: string;
  side: LoopSide;
  pts: number[];
  lines: string[];
  label?: Box;
  bbox: Box;
}

function place(c: StateSpec, g: GridLayout, prep: ReturnType<typeof prepare>, fixedSides?: Map<string, LoopSide>) {
  const drawn: Drawn[] = [];
  for (const { edge, pts } of g.paths) {
    const fwd = prep.labels.get(key(edge.from, edge.to));
    const bwd = prep.labels.get(key(edge.to, edge.from));
    const nm = (a: string, b: string) => `${a}→${b}`;
    if (fwd && bwd) {
      const p1 = offsetPolyline(pts, OFFSET);
      const p2 = reversePts(offsetPolyline(pts, -OFFSET));
      // ずらした向きから、ラベルを外側に置く
      const base = longest(pts);
      const l1 = longest(p1);
      const flip1 = base.horizontal ? l1.cy > base.cy : l1.cx < base.cx;
      drawn.push({ name: nm(edge.from, edge.to), pts: p1, lines: fwd, label: fwd.length ? labelBox(p1, fwd, flip1).box : undefined });
      drawn.push({ name: nm(edge.to, edge.from), pts: p2, lines: bwd, label: bwd.length ? labelBox(p2, bwd, !flip1).box : undefined });
    } else {
      const ls = fwd ?? [];
      drawn.push({ name: nm(edge.from, edge.to), pts, lines: ls, label: ls.length ? labelBox(pts, ls, false).box : undefined });
    }
  }
  const rects = [...g.rects];
  const loops: Loop[] = [];
  for (const [id, s] of prep.selfs) {
    const r = g.rects.get(id) as Box;
    const clear = (side: LoopSide) => {
      const L = loopOf(r, side, s.labels);
      const parts = [L.bbox];
      if (rects.some(([rid, rr]) => rid !== id && parts.some((p) => over(p, rr)))) return false;
      if (drawn.some((d) => segBoxes(d.pts).some((sb) => parts.some((p) => over(p, sb))) || (d.label && parts.some((p) => over(p, d.label as Box))))) return false;
      if (loops.some((o) => over(o.bbox, L.bbox))) return false;
      // ループの足が、自分の辺に出入りする矢印の端に重ならない
      return !drawn.some((d) => segBoxes(d.pts).some((sb) => segBoxes(L.pts).some((lb) => over(lb, sb))));
    };
    const side = fixedSides?.get(id) ?? s.side ?? SIDES.find(clear) ?? "top";
    const L = loopOf(r, side, s.labels);
    loops.push({ id, side, pts: L.pts, lines: s.labels, label: L.label, bbox: L.bbox });
  }
  return { drawn, loops };
}

/** 配置。1 回目の配置で、ラベルとループの大きさを見て、列と行の間隔を決め直す。ループの辺は 1 回目で決め、2 回目も同じ辺にする。 */
function layout(c: StateSpec, loadIcon?: IconLoader) {
  const prep = prepare(c);
  const parts = { nodes: prep.nodes, edges: prep.edges };
  const g1 = layoutGrid(parts, { loadIcon, noEdges: true });
  const p1 = place(c, g1, prep);
  let col = 0, row = 0;
  for (const d of p1.drawn) {
    if (!d.label) continue;
    const L = longest(d.pts);
    if (L.horizontal) col = Math.max(col, d.label.w + 24);
    else row = Math.max(row, d.label.h + 24);
  }
  for (const l of p1.loops) {
    if (l.side === "top" || l.side === "bottom") row = Math.max(row, l.bbox.h + 16);
    else col = Math.max(col, l.bbox.w + 16);
  }
  const g = layoutGrid(parts, { loadIcon, noEdges: true, gaps: { col, row } });
  const { drawn, loops } = place(c, g, prep, new Map(p1.loops.map((l) => [l.id, l.side])));

  const warnings = g.warnings.map((w) => w.replace(/^grid: /, "state: ").replace(/矢印/g, "遷移"));
  const named = [...g.rects].map(([id, r]) => ({ id, r }));
  const labels: { name: string; box: Box }[] = [...drawn.filter((d) => d.label).map((d) => ({ name: d.name, box: d.label as Box })), ...loops.filter((l) => l.label).map((l) => ({ name: `${l.id}→${l.id}`, box: l.label as Box }))];
  const lines = [...drawn.map((d) => ({ name: d.name, pts: d.pts })), ...loops.map((l) => ({ name: `${l.id}→${l.id}`, pts: l.pts }))];
  labels.forEach((L, i) => {
    for (const { id, r } of named) if (over(L.box, r)) warnings.push(`state: 遷移「${L.name}」のラベルが、状態「${id}」に重なる。row と col を見直し、間を空ける`);
    for (const M of labels.slice(i + 1)) if (over(L.box, M.box)) warnings.push(`state: 遷移「${L.name}」と「${M.name}」のラベルが重なる。row と col を見直す`);
    for (const ln of lines) {
      if (ln.name === L.name) continue;
      if (segBoxes(ln.pts).some((sb) => over(L.box, sb))) warnings.push(`state: 遷移「${L.name}」のラベルが、遷移「${ln.name}」の線に重なる。row と col を見直す`);
    }
  });
  for (const l of loops) {
    for (const { id, r } of named) if (id !== l.id && over(l.bbox, r)) warnings.push(`state: 「${l.id}」の自己遷移のループが、状態「${id}」に重なる。side を変えるか、間を空ける`);
    for (const d of drawn) if (segBoxes(d.pts).some((sb) => segBoxes(l.pts).some((lb) => over(lb, sb)))) warnings.push(`state: 「${l.id}」の自己遷移のループが、遷移「${d.name}」の線に重なる。side を変える`);
  }
  // 開始から到達できない状態
  const init = c.states.find((s) => s.shape === "initial");
  if (init) {
    const reach = new Set([init.id]);
    const queue = [init.id];
    while (queue.length) {
      const cur = queue.shift() as string;
      for (const t of c.transitions) if (t.from === cur && !reach.has(t.to)) (reach.add(t.to), queue.push(t.to));
    }
    for (const s of c.states) if (!reach.has(s.id)) warnings.push(`state: 状態「${s.id}」に、開始から到達できない。遷移が抜けていないか確かめる`);
  }
  return { g, drawn, loops, warnings };
}

/** 配置の警告（遷移の交差、状態の横切り、ラベルとループの重なり、到達できない状態）。 */
export const stateWarnings = (c: StateSpec, loadIcon?: IconLoader): string[] => layout(c, loadIcon).warnings;

export function stateDiagram(c: StateSpec, loadIcon?: IconLoader): string {
  const { g, drawn, loops } = layout(c, loadIcon);
  // ループとラベルが、格子の外にはみ出す分を含める
  let bb: Box = { x: 0, y: 0, w: g.w, h: g.h };
  for (const d of drawn) if (d.label) bb = union(bb, d.label);
  for (const l of loops) bb = union(bb, l.bbox);
  const m = 20;
  const W2 = Math.max(720, Math.ceil(bb.w + m * 2));
  need(W2 <= 960, `state: 図が広すぎる（${W2}px）。列を減らすか、ラベルを短くする`);
  let body = g.body;
  for (const d of drawn) body += arrow(d.pts);
  for (const l of loops) body += arrow(l.pts);
  for (const d of drawn) if (d.label) body += labelBlock(d.label.x + d.label.w / 2, d.label.y + d.label.h / 2, d.lines);
  for (const l of loops) if (l.label) body += labelBlock(l.label.x + l.label.w / 2, l.label.y + l.label.h / 2, l.lines);
  let out = `<g transform="translate(${r1((W2 - bb.w) / 2 - bb.x)},${r1(m - bb.y)})">${body}</g>`;
  let H = bb.h + m * 2;
  if (c.note) {
    out += text(m, H, c.note, "ink2", 11, "start");
    H += 18;
  }
  return frame(c.title, c.desc, Math.ceil(H), out, W2);
}

/** 表の双子（状態遷移表）: 遷移元、イベント、ガード、アクション、遷移先。並びは仕様の順。 */
export function stateTable(c: StateSpec): string {
  const { byId } = prepare(c);
  const name = (id: string) => {
    const s = byId.get(id) as StateNode;
    return s.shape === "initial" ? "（開始）" : s.shape === "final" ? "（終了）" : (s.lines as string[])[0];
  };
  const cell = (s?: string) => (s?.trim() ? s.trim().replace(/\|/g, "\\|") : "—");
  return ["| 遷移元 | イベント | ガード | アクション | 遷移先 |", "|---|---|---|---|---|", ...c.transitions.map((t) => `| ${cell(name(t.from))} | ${cell(t.event)} | ${cell(t.guard)} | ${cell(t.action)} | ${cell(name(t.to))} |`)].join("\n");
}
