// コラボレーション図（UML 2 の名前はコミュニケーション図）。オブジェクトを向きのない線（リンク）で結び、リンクの横に、番号つきのメッセージを向きの三角と並べる。
// 配置と経路は、格子の図（layoutGrid）と共有する。オブジェクトに row と col を書く。同じ入力なら同じ出力。
import { frame, messageBlock, messageBlockSize, r1, text, type BoxClass, type MsgDir } from "./svg-parts.ts";
import { need } from "./charts-more.ts";
import { layoutGrid, type GridEdge, type GridLayout, type GridNode } from "./grid.ts";
import type { IconLoader } from "./icon.ts";

export interface CommObject {
  id: string;
  row: number;
  col: number;
  lines: string[];
  shape?: "box" | "actor" | "store";
  cls?: BoxClass;
  icon?: string;
}
export interface CommMessage {
  from: string;
  to: string;
  label: string;
  /** 番号。省略すると、並びの順に 1、2、… を振る。書くなら、全部に書く（入れ子の 1.1 など）。 */
  seq?: string;
}
export interface CommunicationSpec {
  kind: "communication";
  title: string;
  desc: string;
  objects: CommObject[];
  /** メッセージのないリンクを描くときだけ書く。メッセージの組からは、自動で作る。 */
  links?: { between: [string, string] }[];
  messages: CommMessage[];
  note?: string;
}

const SHAPES = ["box", "actor", "store"];
const pairKey = (a: string, b: string) => (a < b ? `${a}\u0000${b}` : `${b}\u0000${a}`);

/** 検査して、番号を振ったメッセージと、リンク（格子の図の辺）を返す。 */
function prepare(c: CommunicationSpec) {
  need(Array.isArray(c.objects) && c.objects.length >= 2, "communication: objects は 2 つ以上");
  const ids = new Set<string>();
  for (const o of c.objects) {
    need(!ids.has(o.id), `communication: オブジェクトの id「${o.id}」が重複`);
    ids.add(o.id);
    need(SHAPES.includes(o.shape ?? "box"), `communication: オブジェクト「${o.id}」の shape は box、actor、store のどれか（「${o.shape}」）`);
  }
  const ref = (id: string, where: string) => need(ids.has(id), `communication: ${where}の「${id}」が objects にない`);
  need(Array.isArray(c.messages), "communication: messages がない");
  const withSeq = c.messages.filter((m) => m.seq !== undefined).length;
  need(withSeq === 0 || withSeq === c.messages.length, "communication: seq は、全部のメッセージに書くか、どれにも書かない");
  const msgs = c.messages.map((m, i) => {
    ref(m.from, "メッセージの送り手");
    ref(m.to, "メッセージの受け手");
    need(m.from !== m.to, `communication: メッセージ「${m.label}」の送り手と受け手が同じ。自分への呼び出しは、シーケンス図（sequence）で描く`);
    need(typeof m.label === "string" && m.label.trim() !== "", `communication: ${m.from}→${m.to} のメッセージの label が空`);
    return { ...m, seq: m.seq ?? String(i + 1) };
  });
  const seen = new Set<string>();
  for (const m of msgs) {
    need(!seen.has(m.seq), `communication: 番号（seq）「${m.seq}」が重複`);
    seen.add(m.seq);
  }
  // リンク: メッセージの初出の向きで作る。同じ組は 1 本
  const edges = new Map<string, GridEdge>();
  for (const m of msgs) if (!edges.has(pairKey(m.from, m.to))) edges.set(pairKey(m.from, m.to), { from: m.from, to: m.to });
  for (const l of c.links ?? []) {
    need(Array.isArray(l.between) && l.between.length === 2, "communication: links の between は、2 つの id");
    const [a, b] = l.between;
    ref(a, "リンクの端");
    ref(b, "リンクの端");
    need(a !== b, `communication: リンクの両端が同じ（「${a}」）`);
    if (!edges.has(pairKey(a, b))) edges.set(pairKey(a, b), { from: a, to: b });
  }
  const nodes: GridNode[] = c.objects.map((o) => ({ id: o.id, row: o.row, col: o.col, lines: o.lines, shape: o.shape, cls: o.cls, icon: o.icon }));
  return { msgs, edges: [...edges.values()], nodes };
}

/** 経路の最も長い区間。向き（横か縦）と、経路の向きの符号を返す。 */
function longest(pts: number[]) {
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

interface Placed {
  edge: GridEdge;
  rows: { dir: MsgDir; text: string }[];
  box: { x: number; y: number; w: number; h: number };
  /** ブロックが載る区間が横か。列と行の間隔を決めるのに使う。 */
  horizontal: boolean;
}

/** 配置と、メッセージのブロック。1 回目の配置で、ブロックが横の区間と縦の区間のどちらに載るかを見て、列と行の間隔を決め直す。 */
function layout(c: CommunicationSpec, loadIcon?: IconLoader): { g: GridLayout; placed: Placed[]; warnings: string[] } {
  const { msgs, edges, nodes } = prepare(c);
  const rowsOf = (e: GridEdge) =>
    msgs.filter((m) => pairKey(m.from, m.to) === pairKey(e.from, e.to)).map((m) => ({ fwd: m.from === e.from, text: `${m.seq}: ${m.label}` }));
  const place = (g: GridLayout): Placed[] =>
    g.paths.flatMap(({ edge, pts }) => {
      const rs = rowsOf(edge);
      if (rs.length === 0) return [];
      const L = longest(pts);
      const rows = rs.map((r) => ({ dir: r.fwd ? L.fwd : L.bwd, text: r.text }));
      const { w, h } = messageBlockSize(rows);
      // 線を隠さないよう、横の区間なら線の上、縦の区間なら線の右に置く
      const box = L.horizontal ? { x: L.cx - w / 2, y: L.cy - h - 3, w, h } : { x: L.cx + 6, y: L.cy - h / 2, w, h };
      return [{ edge, rows, box, horizontal: L.horizontal }];
    });
  const parts = { nodes, edges };
  const first = place(layoutGrid(parts, { loadIcon, plain: true }));
  const gaps = {
    col: Math.max(0, ...first.filter((p) => p.horizontal).map((p) => p.box.w + 20)),
    row: Math.max(0, ...first.filter((p) => !p.horizontal).map((p) => p.box.h + 20)),
  };
  const g = layoutGrid(parts, { loadIcon, plain: true, gaps });
  const placed = place(g);
  const warnings = g.warnings.map((w) => w.replace(/^grid: 矢印「([^」]+)→([^」]+)」/, "communication: リンク「$1–$2」").replace(/^grid: /, "communication: ").replace(/矢印/g, "リンク"));
  const over = (a: Placed["box"], b: { x: number; y: number; w: number; h: number }) => a.x < b.x + b.w - 1 && a.x + a.w > b.x + 1 && a.y < b.y + b.h - 1 && a.y + a.h > b.y + 1;
  const nm = (e: GridEdge) => `${e.from}–${e.to}`;
  placed.forEach((p, i) => {
    for (const [id, r] of g.rects) if (over(p.box, r)) warnings.push(`communication: リンク「${nm(p.edge)}」のメッセージが、オブジェクト「${id}」に重なる。row と col を見直し、間を空ける`);
    for (const q of placed.slice(i + 1)) if (over(p.box, q.box)) warnings.push(`communication: リンク「${nm(p.edge)}」と「${nm(q.edge)}」のメッセージが重なる。row と col を見直す`);
    // ほかのリンクの線と重なる
    for (const { edge, pts } of g.paths) {
      if (edge === p.edge) continue;
      for (let k = 0; k + 3 < pts.length; k += 2) {
        const seg = { x: Math.min(pts[k], pts[k + 2]), y: Math.min(pts[k + 1], pts[k + 3]), w: Math.abs(pts[k + 2] - pts[k]) + 0.01, h: Math.abs(pts[k + 3] - pts[k + 1]) + 0.01 };
        if (over(p.box, { x: seg.x - 1, y: seg.y - 1, w: seg.w + 2, h: seg.h + 2 })) {
          warnings.push(`communication: リンク「${nm(p.edge)}」のメッセージが、リンク「${nm(edge)}」の線に重なる。row と col を見直す`);
          break;
        }
      }
    }
  });
  return { g, placed, warnings };
}

/** 配置の警告（リンクの交差、オブジェクトの横切り、メッセージの重なり）。 */
export const communicationWarnings = (c: CommunicationSpec, loadIcon?: IconLoader): string[] => layout(c, loadIcon).warnings;

export function communication(c: CommunicationSpec, loadIcon?: IconLoader): string {
  const { g, placed } = layout(c, loadIcon);
  const m = 20;
  const W2 = Math.max(720, Math.ceil(g.w + m * 2));
  need(W2 <= 960, `communication: 図が広すぎる（${W2}px）。列を減らすか、メッセージを短くする`);
  let body = g.body;
  for (const p of placed) body += messageBlock(p.box.x + p.box.w / 2, p.box.y + p.box.h / 2, p.rows);
  let out = `<g transform="translate(${r1((W2 - g.w) / 2)},${m})">${body}</g>`;
  let H = g.h + m * 2;
  if (c.note) {
    out += text(m, H, c.note, "ink2", 11, "start");
    H += 18;
  }
  return frame(c.title, c.desc, Math.ceil(H), out, W2);
}

/** 表の双子: 番号、送り手、受け手、メッセージ。 */
export function communicationTable(c: CommunicationSpec): string {
  const { msgs } = prepare(c);
  const name = new Map(c.objects.map((o) => [o.id, o.lines[0]]));
  const cell = (s: string) => s.replace(/\|/g, "\\|");
  return ["| 番号 | 送り手 | 受け手 | メッセージ |", "|---|---|---|---|", ...msgs.map((m) => `| ${cell(m.seq)} | ${cell(name.get(m.from) as string)} | ${cell(name.get(m.to) as string)} | ${cell(m.label)} |`)].join("\n");
}
