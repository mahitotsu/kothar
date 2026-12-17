// 格子の図（構成図、レイヤー構成、コンテキスト図、フローチャート、スイムレーンつきのアクティビティ図）。節点に row と col を書くと、配置と矢印の経路が自動で決まる。
// 同じ入力なら同じ出力。矢印は直交で、節点を避ける経路を探す。見つからないときは、row と col を見直す。
import { actor, arrow, box, diamond, diamondIconRows, diamondWidthAt, finalNode, fit, forkBar, frame, group, iconBox, iconSize, initialNode, laneBand, legend, lineLabel, r1, store, terminator, text, textWidth, type BoxClass, type MsgDir } from "./svg-parts.ts";
import { resolveIcon, type IconLoader } from "./icon.ts";
import { need } from "./charts-more.ts";

export type Shape = "box" | "terminator" | "decision" | "actor" | "store" | "initial" | "final" | "bar";
/** 文字を持たない形（アクティビティ図の開始・終了、分岐・合流の棒）。 */
const MARKS: Shape[] = ["initial", "final", "bar"];
export interface GridNode {
  id: string;
  row: number;
  col: number;
  /** 横に何列ぶん広げるか（レイヤー構成の帯に使う）。 */
  colSpan?: number;
  /** 縦に何行ぶん広げるか。分岐・合流の棒（bar）にだけ使える。 */
  rowSpan?: number;
  /** 1 行目が太字。開始・終了・棒（initial、final、bar）では、省略する。 */
  lines?: string[];
  shape?: Shape;
  cls?: BoxClass;
  /** 比較（compare）で、追加・削除の印を付ける。 */
  diff?: "add" | "remove";
  /** アイコン。仕様のファイルがあるディレクトリからの、SVG ファイルへの相対パス。initial、final、bar には付けられない。 */
  icon?: string;
}
export interface GridEdge {
  from: string;
  to: string;
  label?: string;
  dashed?: boolean;
  /** 点線。破線と形・太さ・濃さで区別する。dashed と同時には使えない。 */
  dotted?: boolean;
  diff?: "add" | "remove";
}
export interface GridGroup {
  label: string;
  nodes: string[];
}
export interface GridParts {
  nodes: GridNode[];
  edges?: GridEdge[];
  groups?: GridGroup[];
}
/** スイムレーン。vertical はレーンが列（流れは上から下）、horizontal はレーンが行（流れは左から右）。 */
export interface GridLanes {
  dir?: "vertical" | "horizontal";
  /** span: そのレーンが持つ列（行）の数。既定 1。 */
  items: { label: string; span?: number }[];
}
export interface GridSpec extends GridParts {
  kind: "grid";
  title: string;
  desc: string;
  legend?: { cls: BoxClass; name: string }[];
  note?: string;
  /** 交差を承知で残すときだけ true にする。警告が出なくなる。 */
  allowCrossings?: boolean;
  lanes?: GridLanes;
}

/** 列（vertical）または行（horizontal）の番号から、レーンの番号を引く表。 */
export function laneIndex(lanes: GridLanes): number[] {
  const out: number[] = [];
  lanes.items.forEach((l, i) => {
    for (let k = 0; k < (l.span ?? 1); k++) out.push(i);
  });
  return out;
}

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
  cx: number;
  cy: number;
}

/** 棒が縦向きか。rowSpan で縦に広げたとき、または横のレーンで colSpan がないとき。 */
const isTallBar = (n: GridNode, dir?: GridLanes["dir"]): boolean => (n.rowSpan ?? 1) > 1 || (dir === "horizontal" && (n.colSpan ?? 1) === 1);

const sizeOf = (n: GridNode, dir?: GridLanes["dir"]): { w: number; h: number } => {
  const shape = n.shape ?? "box";
  if (shape === "initial") return { w: 24, h: 24 };
  if (shape === "final") return { w: 28, h: 28 };
  if (shape === "bar") return isTallBar(n, dir) ? { w: 6, h: 72 } : { w: 72, h: 6 };
  const lines = n.lines ?? [];
  const lw = Math.max(...lines.map((l, i) => textWidth(l, i === 0 ? 12 : 11, i === 0 ? 600 : 400)));
  const lh = lines.length;
  if (n.icon !== undefined) {
    // アイコンの分だけ、広く（判断は高く）する。置き場所は、svg-parts.ts の各部品
    const s = iconSize(lh);
    if (shape === "decision") {
      const h = Math.max(68, lh * 15 + 36) + s + 6 + (lh - 1) * 15;
      const { y0 } = diamondIconRows(lh);
      // どの行も、その高さでのひし形の幅に収まる幅にする
      const w = Math.max(132, ...lines.map((l, i) => Math.ceil(((textWidth(l, 12, 600) + 12) * h) / (h - 2 * (Math.abs(y0 + i * 15 - 4) + 6))) + 1));
      need(diamondWidthAt(w, h, 0) > 0, "grid: 判断の行が多すぎて、アイコンと一緒に収まらない");
      return { w, h };
    }
    if (shape === "store") return { w: Math.max(112, Math.ceil(lw + s + 32)), h: Math.max(56, lh * 16 + 28, s + 7 + 16) };
    if (shape === "actor") return { w: Math.max(124, Math.ceil(lw + 28 + s + 4)), h: Math.max(48, lh * 16 + 22, s + 16) };
    if (shape === "terminator") return { w: Math.max(104, Math.ceil(lw + s + 42)), h: Math.max(40, lh * 16 + 20, s + 12) };
    return { w: Math.max(112, Math.ceil(lw + s + 32)), h: Math.max(44, lh * 16 + 20, s + 16) };
  }
  if (shape === "decision") return { w: Math.max(132, Math.ceil(lw * 1.7 + 24)), h: Math.max(68, lh * 15 + 36) };
  if (shape === "store") return { w: Math.max(112, Math.ceil(lw + 32)), h: Math.max(56, lh * 16 + 28) };
  if (shape === "actor") return { w: Math.max(124, Math.ceil(lw + 28 + 18)), h: Math.max(48, lh * 16 + 22) };
  if (shape === "terminator") return { w: Math.max(104, Math.ceil(lw + 40)), h: Math.max(40, lh * 16 + 20) };
  return { w: Math.max(112, Math.ceil(lw + 28)), h: Math.max(44, lh * 16 + 20) };
};

/** 格子の図の中身（SVG の断片）と、大きさを返す。比較（compare）からも使う。 */
/** layoutGrid のオプション。gaps は列と行の間隔の下限。plain は、矢じりのない線で描き、辺のラベルを描かない（コラボレーション図のリンク）。 */
export interface GridOptions {
  allowCrossings?: boolean;
  loadIcon?: IconLoader;
  lanes?: GridLanes;
  gaps?: { col?: number; row?: number };
  plain?: boolean;
  /** 辺（線とラベル）を描かない。経路（paths）だけを返す。状態遷移図（state）が、自分で矢印を描くのに使う。 */
  noEdges?: boolean;
}
export interface GridLayout {
  body: string;
  w: number;
  h: number;
  warnings: string[];
  /** 辺ごとの経路（x1,y1,x2,y2,…）。body と同じ座標。 */
  paths: { edge: GridEdge; pts: number[] }[];
  /** 節点の矩形。body と同じ座標。 */
  rects: Map<string, { x: number; y: number; w: number; h: number }>;
}

export function layoutGrid(p: GridParts, opt: GridOptions = {}): GridLayout {
  const { allowCrossings = false, loadIcon, lanes } = opt;
  need(p.nodes.length >= 1, "grid: nodes が空");
  const dir = lanes?.dir;
  const byId = new Map<string, GridNode>();
  for (const n of p.nodes) {
    need(!byId.has(n.id), `grid: 節点の id「${n.id}」が重複`);
    need(Number.isInteger(n.row) && Number.isInteger(n.col) && n.row >= 0 && n.col >= 0, `grid: 節点「${n.id}」の row と col は 0 以上の整数`);
    const shape = n.shape ?? "box";
    if (MARKS.includes(shape)) need((n.lines ?? []).length === 0, `grid: 節点「${n.id}」（${shape}）は、文字を持たない。lines を消し、意味は文章で書く`);
    else need(Array.isArray(n.lines) && n.lines.length >= 1, `grid: 節点「${n.id}」の lines が空`);
    need(n.rowSpan === undefined || shape === "bar", `grid: 節点「${n.id}」の rowSpan は、shape が bar のときだけ使える`);
    for (const [k, v] of [["colSpan", n.colSpan], ["rowSpan", n.rowSpan]] as const) need(v === undefined || (Number.isInteger(v) && v >= 1), `grid: 節点「${n.id}」の ${k} は 1 以上の整数`);
    need(!((n.colSpan ?? 1) > 1 && (n.rowSpan ?? 1) > 1), `grid: 節点「${n.id}」に colSpan と rowSpan の両方がある`);
    byId.set(n.id, n);
    need(n.icon === undefined || !MARKS.includes(shape), `grid: 節点「${n.id}」（${shape}）には、icon を付けられない。文字のない記号のため`);
  }
  const icons = new Map<string, string>();
  for (const n of p.nodes) if (n.icon !== undefined) icons.set(n.id, resolveIcon(loadIcon, n.icon, `grid: 節点「${n.id}」`));
  // 両端が同じ矢印、往復の矢印、同じ向きの重複は、経路が重なり、row と col を変えても直らない。描かずにエラーにする
  const pairs = new Set<string>();
  for (const e of p.edges ?? []) {
    need(byId.has(e.from) && byId.has(e.to), `grid: 矢印の端「${e.from}」→「${e.to}」が nodes にない`);
    need(!(e.dashed && e.dotted), `grid: 矢印「${e.from}」→「${e.to}」に dashed と dotted の両方がある`);
    need(e.from !== e.to, `grid: 矢印「${e.from}→${e.to}」の両端が同じ。自分への矢印は描けない。状態の自己遷移は、状態遷移図（state）で描く`);
    const key = `${e.from}\u0000${e.to}`;
    need(!pairs.has(key), `grid: 矢印「${e.from}→${e.to}」が 2 本ある。重なって描かれるので、1 本にまとめ、ラベルを 1 つにする`);
    need(!pairs.has(`${e.to}\u0000${e.from}`), `grid: 矢印「${e.from}→${e.to}」と「${e.to}→${e.from}」が往復する。2 本が同じ線に重なる。状態の移り変わりなら状態遷移図（state）、やり取りならコラボレーション図（communication）かシーケンス図（sequence）で描く`);
    pairs.add(key);
  }
  for (const g of p.groups ?? []) for (const id of g.nodes) need(byId.has(id), `grid: 枠「${g.label}」の節点「${id}」が nodes にない`);
  const cell = new Set<string>();
  for (const n of p.nodes) for (let r = n.row; r < n.row + (n.rowSpan ?? 1); r++) for (let c = n.col; c < n.col + (n.colSpan ?? 1); c++) {
    need(!cell.has(`${r},${c}`), `grid: 節点「${n.id}」が、ほかの節点と同じセル（row ${r}、col ${c}）にある`);
    cell.add(`${r},${c}`);
  }
  const ncol = Math.max(...p.nodes.map((n) => n.col + (n.colSpan ?? 1)));
  const nrow = Math.max(...p.nodes.map((n) => n.row + (n.rowSpan ?? 1)));
  // レーン: 合計の列数（行数）が、節点の列数（行数）と一致すること。棒のほかは、レーンをまたがないこと
  const laneOf = lanes ? laneIndex(lanes) : [];
  if (lanes) {
    need(dir === undefined || dir === "vertical" || dir === "horizontal", `grid: lanes.dir は vertical か horizontal（「${dir}」）`);
    need(Array.isArray(lanes.items) && lanes.items.length >= 1, "grid: lanes.items が空");
    for (const l of lanes.items) {
      need(typeof l.label === "string" && l.label.trim() !== "", "grid: レーンの label が空");
      need(l.span === undefined || (Number.isInteger(l.span) && l.span >= 1), `grid: レーン「${l.label}」の span は 1 以上の整数`);
    }
    const [axis, count] = dir === "horizontal" ? ["行", nrow] : ["列", ncol];
    need(laneOf.length === count, `grid: レーンの span の合計（${laneOf.length}）が、節点の${axis}数（${count}）と合わない。lanes.items か、節点の ${dir === "horizontal" ? "row" : "col"} を見直す`);
    for (const n of p.nodes) {
      const [from, span] = dir === "horizontal" ? [n.row, n.rowSpan ?? 1] : [n.col, n.colSpan ?? 1];
      if ((n.shape ?? "box") === "bar") continue;
      need(laneOf[from] === laneOf[from + span - 1], `grid: 節点「${n.id}」が、レーンをまたぐ。レーンをまたげるのは、分岐・合流の棒（bar）だけ`);
    }
  }
  const hasLabel = (p.edges ?? []).some((e) => e.label);
  const colGap = Math.max(hasLabel ? 76 : 56, opt.gaps?.col ?? 0);
  const rowGap = Math.max((p.groups?.length ? 52 : 44) + (hasLabel ? 6 : 0), opt.gaps?.row ?? 0);
  const colW = Array<number>(ncol).fill(0);
  const rowH = Array<number>(nrow).fill(0);
  for (const n of p.nodes) {
    const s = sizeOf(n, dir);
    if ((n.rowSpan ?? 1) === 1) rowH[n.row] = Math.max(rowH[n.row], s.h);
    if ((n.colSpan ?? 1) === 1) colW[n.col] = Math.max(colW[n.col], s.w);
  }
  for (let c = 0; c < ncol; c++) if (colW[c] === 0) colW[c] = 112;
  for (let r = 0; r < nrow; r++) if (rowH[r] === 0) rowH[r] = 44;
  for (const n of p.nodes) {
    const span = n.colSpan ?? 1;
    if (span === 1) continue;
    const have = colW.slice(n.col, n.col + span).reduce((a, b) => a + b, 0) + colGap * (span - 1);
    const need_ = sizeOf(n, dir).w;
    if (need_ > have) colW[n.col + span - 1] += need_ - have;
  }
  const colX: number[] = [];
  let ax = 0;
  for (let c = 0; c < ncol; c++) {
    colX.push(ax);
    ax += colW[c] + colGap;
  }
  const rowY: number[] = [];
  let ay = 0;
  for (let r = 0; r < nrow; r++) {
    rowY.push(ay);
    ay += rowH[r] + rowGap;
  }
  const rects = new Map<string, Rect>();
  for (const n of p.nodes) {
    const s = sizeOf(n, dir);
    const span = n.colSpan ?? 1, rspan = n.rowSpan ?? 1;
    const w = span === 1 ? s.w : colX[n.col + span - 1] + colW[n.col + span - 1] - colX[n.col];
    const x = span === 1 ? colX[n.col] + (colW[n.col] - w) / 2 : colX[n.col];
    const h = rspan === 1 ? s.h : rowY[n.row + rspan - 1] + rowH[n.row + rspan - 1] - rowY[n.row];
    const y = rspan === 1 ? rowY[n.row] + (rowH[n.row] - h) / 2 : rowY[n.row];
    // 広げた棒は、両端を詰める（列・行の端まで届くと、矢印の入る位置が分かりにくい）。行は低いので、詰めを小さくし、行の中央から横に入れる
    const [ix, iy] = (n.shape ?? "box") === "bar" ? [span > 1 ? 16 : 0, rspan > 1 ? 6 : 0] : [0, 0];
    rects.set(n.id, { x: x + ix, y: y + iy, w: w - 2 * ix, h: h - 2 * iy, cx: x + w / 2, cy: y + h / 2 });
  }
  // 枠
  const PAD = 14, HEAD = 24;
  const boxes = (p.groups ?? []).map((g) => {
    const rs = g.nodes.map((id) => rects.get(id) as Rect);
    const x = Math.min(...rs.map((r) => r.x)) - PAD, y = Math.min(...rs.map((r) => r.y)) - HEAD;
    const x2 = Math.max(...rs.map((r) => r.x + r.w)) + PAD, y2 = Math.max(...rs.map((r) => r.y + r.h)) + PAD;
    for (const n of p.nodes) {
      if (g.nodes.includes(n.id)) continue;
      const r = rects.get(n.id) as Rect;
      need(!(r.x < x2 && r.x + r.w > x && r.y < y2 && r.y + r.h > y), `grid: 枠「${g.label}」が、メンバーでない節点「${n.id}」を含む。row と col を見直す`);
    }
    return { g, x, y, w: x2 - x, h: y2 - y };
  });
  const lw = (p.groups ?? []).map((g) => textWidth(g.label, 11, 600));
  boxes.forEach((b, i) => need(b.w >= lw[i] + 24, `grid: 枠「${b.g.label}」の幅が、ラベルに足りない。節点を足すか、ラベルを短くする`));
  let minX = Math.min(...[...rects.values()].map((r) => r.x), ...boxes.map((b) => b.x));
  let minY = Math.min(...[...rects.values()].map((r) => r.y), ...boxes.map((b) => b.y));
  let maxX = Math.max(...[...rects.values()].map((r) => r.x + r.w), ...boxes.map((b) => b.x + b.w));
  let maxY = Math.max(...[...rects.values()].map((r) => r.y + r.h), ...boxes.map((b) => b.y + b.h));
  // レーンの帯: 内側の境界は、列（行）の間の中央。外側は、矢印の通路を含むよう、少し広げる
  const bands: { x: number; y: number; w: number; h: number; label: string; head: { x: number; y: number; w: number; h: number } }[] = [];
  if (lanes) {
    const OUT = 8, HEADH = 28;
    const spans: [number, number][] = [];
    laneOf.forEach((li, k) => (spans[li] ? (spans[li][1] = k) : (spans[li] = [k, k])));
    if (dir === "horizontal") {
      const headW = Math.max(...lanes.items.map((l) => textWidth(l.label, 12, 600))) + 24;
      const x0 = Math.min(minX, -colGap / 2) - OUT, x1 = Math.max(maxX, colX[ncol - 1] + colW[ncol - 1] + colGap / 2) + OUT;
      spans.forEach(([a, b], i) => {
        const y = a === 0 ? Math.min(minY, rowY[0] - rowGap / 2 - OUT) : rowY[a] - rowGap / 2;
        const y2 = b === nrow - 1 ? Math.max(maxY, rowY[b] + rowH[b] + rowGap / 2 + OUT) : rowY[b] + rowH[b] + rowGap / 2;
        bands.push({ x: x0 - headW, y, w: x1 - x0 + headW, h: y2 - y, label: lanes.items[i].label, head: { x: x0 - headW, y, w: headW, h: y2 - y } });
      });
    } else {
      const y0 = Math.min(minY, -rowGap / 2) - OUT, y1 = Math.max(maxY, rowY[nrow - 1] + rowH[nrow - 1] + rowGap / 2) + OUT;
      spans.forEach(([a, b], i) => {
        const x = a === 0 ? Math.min(minX, colX[0] - colGap / 2 - OUT) : colX[a] - colGap / 2;
        const x2 = b === ncol - 1 ? Math.max(maxX, colX[b] + colW[b] + colGap / 2 + OUT) : colX[b] + colW[b] + colGap / 2;
        fit(lanes.items[i].label, 12, 600, x2 - x - 16, "レーンの見出し");
        bands.push({ x, y: y0 - HEADH, w: x2 - x, h: y1 - y0 + HEADH, label: lanes.items[i].label, head: { x, y: y0 - HEADH, w: x2 - x, h: HEADH } });
      });
    }
    minX = Math.min(minX, ...bands.map((b) => b.x));
    minY = Math.min(minY, ...bands.map((b) => b.y));
    maxX = Math.max(maxX, ...bands.map((b) => b.x + b.w));
    maxY = Math.max(maxY, ...bands.map((b) => b.y + b.h));
  }
  const dx = -minX, dy = -minY;
  const shift = (r: Rect): Rect => ({ x: r.x + dx, y: r.y + dy, w: r.w, h: r.h, cx: r.cx + dx, cy: r.cy + dy });
  const R = new Map([...rects].map(([k, v]) => [k, shift(v)]));
  // 経路
  const lanesX = colX.map((x, c) => ({ left: x + dx - colGap / 2, right: x + colW[c] + dx + colGap / 2 }));
  const lanesY = rowY.map((y, r) => ({ top: y + dy - rowGap / 2, bottom: y + rowH[r] + dy + rowGap / 2 }));
  /** 経路が横切る節点の id（端の 2 つを除く）。 */
  const hitIds = (pts: number[], skip: string[]): string[] => {
    const out = new Set<string>();
    for (let i = 0; i + 3 < pts.length; i += 2) {
      const [x1, y1, x2, y2] = [pts[i], pts[i + 1], pts[i + 2], pts[i + 3]];
      const [ax, bx, ay2, by] = [Math.min(x1, x2), Math.max(x1, x2), Math.min(y1, y2), Math.max(y1, y2)];
      for (const [id, r] of R) {
        if (skip.includes(id)) continue;
        if (bx > r.x - 4 && ax < r.x + r.w + 4 && by > r.y - 4 && ay2 < r.y + r.h + 4) out.add(id);
      }
    }
    return [...out];
  };
  const hits = (pts: number[], skip: string[]): boolean => hitIds(pts, skip).length > 0;
  const route = (a: Rect, b: Rect, ida: string, idb: string): number[] => {
    const right = b.cx > a.cx, down = b.cy > a.cy;
    const ap = { r: [a.x + a.w, a.cy], l: [a.x, a.cy], b: [a.cx, a.y + a.h], t: [a.cx, a.y] };
    const bp = { r: [b.x + b.w, b.cy], l: [b.x, b.cy], b: [b.cx, b.y + b.h], t: [b.cx, b.y] };
    const aH = right ? ap.r : ap.l, bH = right ? bp.l : bp.r;
    const aV = down ? ap.b : ap.t, bV = down ? bp.t : bp.b;
    const cands: number[][] = [];
    // 一方が幅の広い節点（帯）のとき: もう一方の中心から、まっすぐ縦に結ぶ
    if (Math.abs(a.cy - b.cy) >= 1) {
      if (a.cx > b.x + 8 && a.cx < b.x + b.w - 8) cands.push([a.cx, down ? a.y + a.h : a.y, a.cx, down ? b.y : b.y + b.h]);
      if (b.cx > a.x + 8 && b.cx < a.x + a.w - 8) cands.push([b.cx, down ? a.y + a.h : a.y, b.cx, down ? b.y : b.y + b.h]);
    }
    if (Math.abs(a.cy - b.cy) < 1) cands.push([...aH, ...bH]);
    if (Math.abs(a.cx - b.cx) < 1) cands.push([...aV, ...bV]);
    if (Math.abs(a.cy - b.cy) >= 1 && Math.abs(a.cx - b.cx) >= 1) {
      cands.push([...aV, aV[0], b.cy, ...bH]); // 縦に出て、横に入る
      cands.push([...aH, b.cx, aH[1], ...bV]); // 横に出て、縦に入る
      for (const lx of [(aH[0] + bH[0]) / 2, ...lanesX.map((l) => (right ? l.right : l.left))]) cands.push([...aH, lx, aH[1], lx, bH[1], ...bH]);
      for (const ly of [(aV[1] + bV[1]) / 2, ...lanesY.map((l) => (down ? l.bottom : l.top))]) cands.push([...aV, aV[0], ly, bV[0], ly, ...bV]);
    } else if (Math.abs(a.cy - b.cy) < 1) {
      // 同じ行で、間に節点がある: 上か下の通路を回る
      const lane = lanesY.find((l) => l.top < a.cy && a.cy < l.bottom);
      if (lane) {
        cands.push([a.cx, a.y, a.cx, lane.top, b.cx, lane.top, b.cx, b.y]);
        cands.push([a.cx, a.y + a.h, a.cx, lane.bottom, b.cx, lane.bottom, b.cx, b.y + b.h]);
      }
    } else {
      // 同じ列で、間に節点がある: 右か左の通路を回る
      const lane = lanesX.find((l) => l.left < a.cx && a.cx < l.right);
      if (lane) {
        cands.push([a.x + a.w, a.cy, lane.right, a.cy, lane.right, b.cy, b.x + b.w, b.cy]);
        cands.push([a.x, a.cy, lane.left, a.cy, lane.left, b.cy, b.x, b.cy]);
      }
    }
    // 一方が縦に長い節点（縦の棒）のとき: もう一方の中心から、まっすぐ横に結ぶ
    if (Math.abs(a.cx - b.cx) >= 1) {
      const [ax, bx] = right ? [a.x + a.w, b.x] : [a.x, b.x + b.w];
      if (a.cy > b.y + 8 && a.cy < b.y + b.h - 8) cands.unshift([ax, a.cy, bx, a.cy]);
      if (b.cy > a.y + 8 && b.cy < a.y + a.h - 8) cands.unshift([ax, b.cy, bx, b.cy]);
    }
    return cands.find((c) => !hits(c, [ida, idb])) ?? cands[0];
  };
  const ordered = (p.edges ?? []).map((e) => ({ e, pts: route(R.get(e.from) as Rect, R.get(e.to) as Rect, e.from, e.to) }));
  const tidy = (pts: number[]) => {
    const out: number[] = [];
    for (let i = 0; i < pts.length; i += 2) {
      const n = out.length;
      if (n >= 2 && out[n - 2] === pts[i] && out[n - 1] === pts[i + 1]) continue;
      out.push(r1(pts[i]), r1(pts[i + 1]));
    }
    return out;
  };
  // 検出: 節点を横切る矢印と、矢印どうしの交差
  const warnings: string[] = [];
  const paths = ordered.map(({ e, pts }) => ({ e, t: tidy(pts) }));
  const nm = (e: GridEdge) => `${e.from}→${e.to}`;
  for (const { e, t } of paths) {
    const ids = hitIds(t, [e.from, e.to]);
    if (ids.length) warnings.push(`grid: 矢印「${nm(e)}」が、節点「${ids.join("」「")}」を横切る。row と col を見直し、間に節点がない配置にする`);
  }
  const segsOf = (t: number[]) => {
    const out: { x1: number; y1: number; x2: number; y2: number }[] = [];
    for (let i = 0; i + 3 < t.length; i += 2) out.push({ x1: t[i], y1: t[i + 1], x2: t[i + 2], y2: t[i + 3] });
    return out;
  };
  const inside = (v: number, a: number, b: number) => v > Math.min(a, b) + 0.5 && v < Math.max(a, b) - 0.5;
  if (!allowCrossings)
    for (let i = 0; i < paths.length; i++) for (let j = i + 1; j < paths.length; j++) {
      const [a, b] = [paths[i], paths[j]];
      if (a.e.from === b.e.from || a.e.to === b.e.to || a.e.from === b.e.to || a.e.to === b.e.from) continue;
      let crossed = false;
      for (const s1 of segsOf(a.t)) for (const s2 of segsOf(b.t)) {
        const h1 = s1.y1 === s1.y2, h2 = s2.y1 === s2.y2;
        if (h1 === h2) {
          // 同じ通路を共有して、重なる（X 字に見える）
          const [lo1, hi1, lo2, hi2] = h1 ? [Math.min(s1.x1, s1.x2), Math.max(s1.x1, s1.x2), Math.min(s2.x1, s2.x2), Math.max(s2.x1, s2.x2)] : [Math.min(s1.y1, s1.y2), Math.max(s1.y1, s1.y2), Math.min(s2.y1, s2.y2), Math.max(s2.y1, s2.y2)];
          const same = h1 ? Math.abs(s1.y1 - s2.y1) < 0.5 : Math.abs(s1.x1 - s2.x1) < 0.5;
          if (same && Math.min(hi1, hi2) - Math.max(lo1, lo2) > 2) crossed = true;
          continue;
        }
        const [hs, vs] = h1 ? [s1, s2] : [s2, s1];
        if (inside(vs.x1, hs.x1, hs.x2) && inside(hs.y1, vs.y1, vs.y2)) crossed = true;
      }
      if (crossed) warnings.push(`grid: 矢印「${nm(a.e)}」と「${nm(b.e)}」が交差する（または同じ通路で重なる）。節点の row と col を入れ替えるか、figure.ts --arrange で自動調整する`);
    }
  let body = "";
  bands.forEach((b, i) => (body += laneBand(b.x + dx, b.y + dy, b.w, b.h, b.label, { ...b.head, x: b.head.x + dx, y: b.head.y + dy }, i % 2 === 1)));
  for (const b of boxes) body += group(r1(b.x + dx), r1(b.y + dy), r1(b.w), r1(b.h), b.g.label);
  for (const { e, pts } of opt.noEdges ? [] : ordered) {
    const t = tidy(pts);
    if (opt.plain) body += `<polyline class="${e.dashed ? "dash" : e.dotted ? "dot" : "line"}" points="${t.reduce<string[]>((a, v, i) => (i % 2 ? a : [...a, `${v},${t[i + 1]}`]), []).join(" ")}"/>`;
    else body += e.diff === "add" ? arrow(t, false, "ladd", "hadd") : e.diff === "remove" ? arrow(t, true, "lrem", "hrem") : arrow(t, e.dashed, e.dotted ? "dot" : "");
  }
  for (const n of p.nodes) {
    const r = R.get(n.id) as Rect;
    const cls: BoxClass = n.diff === "add" ? "kadd" : n.diff === "remove" ? "krem" : (n.cls ?? "box");
    const shape = n.shape ?? "box";
    const href = icons.get(n.id);
    const lines = n.lines ?? [];
    if (shape === "initial") body += initialNode(r.cx, r.cy, r.w);
    else if (shape === "final") body += finalNode(r.cx, r.cy, r.w);
    else if (shape === "bar") body += forkBar(r.x, r.y, r.w, r.h);
    else if (shape === "decision") body += diamond(r.cx, r.cy, r.w, r.h, lines, cls, href);
    else if (shape === "terminator") body += terminator(r.x, r.y, r.w, r.h, lines, cls, href);
    else if (shape === "store") body += store(r.x, r.y, r.w, r.h, lines, cls, href);
    else if (shape === "actor") body += actor(r.x, r.y, r.w, r.h, lines, cls, href);
    else body += href !== undefined ? iconBox(r.x, r.y, r.w, r.h, lines, cls, href) : box(r.x, r.y, r.w, r.h, lines, cls);
    if (n.diff) body += badge(r.x + r.w - 2, r.y + 2, n.diff);
  }
  for (const { e, pts } of ordered) {
    if (!e.label || opt.plain || opt.noEdges) continue;
    const t = tidy(pts);
    const need_ = textWidth(e.label, 11) + 14;
    const segs = [];
    for (let i = 0; i + 3 < t.length; i += 2) segs.push({ x1: t[i], y1: t[i + 1], x2: t[i + 2], y2: t[i + 3], len: Math.abs(t[i + 2] - t[i]) + Math.abs(t[i + 3] - t[i + 1]) });
    const seg = segs[0].len >= need_ + 8 ? segs[0] : [...segs].sort((a, b) => b.len - a.len)[0];
    body += lineLabel((seg.x1 + seg.x2) / 2, (seg.y1 + seg.y2) / 2, e.label);
  }
  const rectsOut = new Map([...R].map(([k, r]) => [k, { x: r.x, y: r.y, w: r.w, h: r.h }]));
  return { body, w: r1(maxX + dx), h: r1(maxY + dy), warnings, paths: paths.map(({ e, t }) => ({ edge: e, pts: t })), rects: rectsOut };
}

/** 経路の最も長い区間。向き（横か縦）と、経路の向きの符号を返す。 */
export function longest(pts: number[]) {
  let best = { x1: 0, y1: 0, x2: 0, y2: 0, len: -1 };
  for (let i = 0; i + 3 < pts.length; i += 2) {
    const [x1, y1, x2, y2] = [pts[i], pts[i + 1], pts[i + 2], pts[i + 3]];
    const len = Math.abs(x2 - x1) + Math.abs(y2 - y1);
    if (len > best.len) best = { x1, y1, x2, y2, len };
  }
  const horizontal = Math.abs(best.y2 - best.y1) < 0.5;
  const fwd: MsgDir = horizontal ? (best.x2 > best.x1 ? "r" : "l") : best.y2 > best.y1 ? "d" : "u";
  const back: Record<MsgDir, MsgDir> = { r: "l", l: "r", u: "d", d: "u" };
  return { cx: (best.x1 + best.x2) / 2, cy: (best.y1 + best.y2) / 2, horizontal, fwd, bwd: back[fwd] };
}

/** 追加（＋）・削除（−）の印。円の中に、記号を線で描く。色だけに頼らない。 */
export function badge(x: number, y: number, kind: "add" | "remove"): string {
  const cls = kind === "add" ? "hadd" : "hrem";
  const bar = `<polyline class="glyph" points="${r1(x - 4)},${r1(y)} ${r1(x + 4)},${r1(y)}"/>`;
  const stem = kind === "add" ? `<polyline class="glyph" points="${r1(x)},${r1(y - 4)} ${r1(x)},${r1(y + 4)}"/>` : "";
  return `<circle class="${cls} ring" cx="${r1(x)}" cy="${r1(y)}" r="9"/>${bar}${stem}`;
}

export function grid(c: GridSpec, loadIcon?: IconLoader): string {
  const m = 20;
  const { body, w, h } = layoutGrid(c, { allowCrossings: c.allowCrossings, loadIcon, lanes: c.lanes });
  const W2 = Math.max(720, Math.ceil(w + m * 2));
  need(W2 <= 960, `grid: 図が広すぎる（${W2}px）。列を減らす`);
  let out = `<g transform="translate(${r1((W2 - w) / 2)},${m})">${body}</g>`;
  let H = h + m * 2;
  if (c.legend?.length) {
    out += legend(m, H - 6, c.legend.map((l) => ({ cls: l.cls, name: l.name })));
    H += 22;
  }
  if (c.note) {
    out += text(m, H, c.note, "ink2", 11, "start");
    H += 18;
  }
  return frame(c.title, c.desc, Math.ceil(H), out, W2);
}
