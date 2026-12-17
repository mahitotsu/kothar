// 構成図の仕様（JSON）から SVG を作る。部品は svg-parts.ts。配置は仕様に手で書く。同じ入力なら同じ出力。
import { arrow, box, frame, group, iconBox, iconSize, text } from "./svg-parts.ts";
import { resolveIcon, type IconLoader } from "./icon.ts";

export type Part =
  | { box: [number, number, number, number]; lines: string[]; cls?: "box" | "k1" | "k2"; icon?: string }
  | { group: [number, number, number, number]; label: string }
  | { arrow: number[]; dashed?: boolean; dotted?: boolean }
  | { text: [number, number]; value: string; cls?: string; size?: number; anchor?: "start" | "middle" | "end" };

export interface DiagramSpec {
  kind: "diagram";
  title: string;
  desc: string;
  height: number;
  parts: Part[];
}

function part(p: Part, loadIcon?: IconLoader): string {
  if ("box" in p) {
    if (p.icon === undefined) return box(...p.box, p.lines, p.cls);
    const where = `diagram: 箱「${p.lines[0] ?? ""}」`;
    const href = resolveIcon(loadIcon, p.icon, where);
    const s = iconSize(p.lines.length);
    if (p.box[3] < s + 8) throw new Error(`${where}の高さ（${p.box[3]}px）が、アイコン（${s}px）に足りない。${s + 8}px 以上にする`);
    return iconBox(...p.box, p.lines, p.cls ?? "box", href);
  }
  if ("group" in p) return group(...p.group, p.label);
  if ("arrow" in p) {
    if (p.dashed && p.dotted) throw new Error(`矢印に dashed と dotted の両方がある: ${JSON.stringify(p.arrow)}`);
    return arrow(p.arrow, p.dashed, p.dotted ? "dot" : "");
  }
  if ("text" in p) return text(p.text[0], p.text[1], p.value, p.cls ?? "ink2", p.size ?? 11, p.anchor ?? "start");
  throw new Error(`知らない部品: ${JSON.stringify(p)}`);
}

export const diagram = (s: DiagramSpec, loadIcon?: IconLoader): string => frame(s.title, s.desc, s.height, s.parts.map((p) => part(p, loadIcon)).join(""));
