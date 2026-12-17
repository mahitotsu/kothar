// 格子の図、コラボレーション図、状態遷移図の自動調整。同じ行の節点どうし（列を入れ替え）、同じ列の節点どうし（行を入れ替え）を試し、警告（矢印の交差、節点の横切り、メッセージの重なり）が最も少ない配置にする。
// 行と列の順序の意味（上から下の流れなど）を壊さないよう、行をまたぐ入れ替えはしない。スイムレーンがあるときは、レーンをまたぐ入れ替えもしない。同じ入力なら同じ出力。
import { communicationWarnings, type CommunicationSpec } from "./communication.ts";
import { laneIndex, layoutGrid, type GridSpec } from "./grid.ts";
import { stateWarnings, type StateSpec } from "./state.ts";
import { iconLoader, type IconLoader } from "./icon.ts";

export interface Arranged<T = GridSpec> {
  spec: T;
  before: number;
  after: number;
}

/** baseDir は、アイコン（icon）の基準のディレクトリ。仕様のファイルがあるディレクトリを渡す。 */
export function arrange<T extends GridSpec | CommunicationSpec | StateSpec>(spec: T, baseDir?: string): Arranged<T> {
  const load: IconLoader | undefined = baseDir === undefined ? undefined : iconLoader(baseDir);
  const score = (s: T): number =>
    s.kind === "communication" ? communicationWarnings(s, load).length : s.kind === "state" ? stateWarnings(s, load).length : layoutGrid(s, { allowCrossings: s.allowCrossings, loadIcon: load, lanes: s.lanes }).warnings.length;
  const nodesOf = (s: T): { row: number; col: number; colSpan?: number; rowSpan?: number }[] => (s.kind === "communication" ? s.objects : s.kind === "state" ? s.states : s.nodes);
  const lanes = spec.kind === "grid" ? spec.lanes : undefined;
  const laneOf = lanes ? laneIndex(lanes) : undefined;
  const horizontal = lanes?.dir === "horizontal";
  let best: T = JSON.parse(JSON.stringify(spec));
  const before = score(best);
  let cur = before;
  for (let round = 0; round < 20 && cur > 0; round++) {
    let improved = false;
    const nodes = nodesOf(best);
    for (let i = 0; i < nodes.length; i++) for (let j = i + 1; j < nodes.length; j++) {
      const [a, b] = [nodes[i], nodes[j]];
      if ((a.colSpan ?? 1) > 1 || (b.colSpan ?? 1) > 1 || (a.rowSpan ?? 1) > 1 || (b.rowSpan ?? 1) > 1) continue;
      const sameRow = a.row === b.row, sameCol = a.col === b.col;
      if (!sameRow && !sameCol) continue;
      // レーンを保つ: 縦のレーンでは列を、横のレーンでは行を入れ替えるとき、同じレーンの中に限る
      if (laneOf && sameRow && !horizontal && laneOf[a.col] !== laneOf[b.col]) continue;
      if (laneOf && sameCol && horizontal && laneOf[a.row] !== laneOf[b.row]) continue;
      const trial: T = JSON.parse(JSON.stringify(best));
      const [ta, tb] = [nodesOf(trial)[i], nodesOf(trial)[j]];
      if (sameRow) [ta.col, tb.col] = [tb.col, ta.col];
      else [ta.row, tb.row] = [tb.row, ta.row];
      let s: number;
      try {
        s = score(trial);
      } catch {
        continue;
      }
      if (s < cur) {
        best = trial;
        cur = s;
        improved = true;
      }
    }
    if (!improved) break;
  }
  return { spec: best, before, after: cur };
}
