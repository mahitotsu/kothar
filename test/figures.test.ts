// 図の検査。仕様（*.fig.json）から作った SVG が整っていることと、置いた SVG が生成物と一致すること。
import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { groupedColumns, stackedBars } from "../scripts/chart-figures.ts";
import { arrange } from "../scripts/arrange.ts";
import { niceTicks } from "../scripts/charts-more.ts";
import { generate, stale, svgPath, tableOf } from "../scripts/figure.ts";
import { figureTable, lintFigure, renderFigure, type FigureSpec } from "../scripts/render-figure.ts";
import type { GridSpec } from "../scripts/grid.ts";
import type { CommunicationSpec } from "../scripts/communication.ts";
import { offsetPolyline, type StateSpec } from "../scripts/state.ts";
import { textWidth } from "../scripts/svg-parts.ts";

const specs = readdirSync("templates/figures").filter((f) => f.endsWith(".fig.json")).map((f) => `templates/figures/${f}`);

describe("置いた図は、仕様の生成物と一致する", () => {
  it("例の仕様が、すべての kind にある", () => {
    const kinds = new Set(specs.map((f) => (JSON.parse(readFileSync(f, "utf8")) as { kind: string }).kind));
    for (const k of ["diagram", "columns", "stacked", "bars", "lines", "dumbbell", "heatmap", "tiles", "meter", "grid", "sequence", "timeline", "compare", "matrix", "communication", "state"]) assert.ok(kinds.has(k), `kind「${k}」の例がない`);
  });
  for (const f of specs) {
    it(`${svgPath(f)}: 整った SVG で、ダーク対応で、置いたファイルと同じ`, () => {
      const svg = generate(f);
      assert.ok(svg.startsWith("<svg") && svg.includes("<title") && svg.includes("prefers-color-scheme: dark"));
      assert.deepEqual(stale([f]), []);
    });
  }
  it("同じ入力から、同じ図ができる", () => assert.equal(generate(specs[0]), generate(specs[0])));
  it("生成物と違う SVG は、stale が見つける", () => assert.deepEqual(stale(["test/fixtures/stale.fig.json"]), ["test/fixtures/stale.fig.json"]));
});

describe("renderFigure", () => {
  it("知らない kind は、エラーにする", () => assert.throws(() => renderFigure({ kind: "pie" } as never), /kind/));
  it("diagram は、箱・枠・矢印・文字を描く", () => {
    const svg = renderFigure({
      kind: "diagram", title: "t", desc: "d", height: 100,
      parts: [
        { box: [0, 0, 50, 30], lines: ["a", "b"] }, { group: [0, 0, 60, 40], label: "g" },
        { arrow: [0, 0, 20, 0] }, { text: [5, 5], value: "x<y" },
      ],
    });
    assert.ok(svg.includes('class="box"') && svg.includes('class="grp"') && svg.includes("<polyline") && svg.includes("x&lt;y"));
  });
  it("columns の decimals は、値の桁を決める", () => {
    const c = { kind: "columns" as const, title: "t", desc: "d", yLabel: "y", groups: [["A"]], series: [{ name: "X", cls: "s1" as const, values: [1.5] }], yMax: 2, ticks: [0, 2], decimals: 1 };
    assert.ok(renderFigure(c).includes(">1.5<") && renderFigure(c).includes(">2.0<"));
  });
});

describe("groupedColumns", () => {
  const chart = {
    title: "t", desc: "d", yLabel: "y", groups: [["A"], ["B"]],
    series: [
      { name: "X", cls: "s1" as const, values: [10, 5] },
      { name: "Y", cls: "s2" as const, values: [2, null] },
    ],
    yMax: 10, ticks: [0, 10], fmt: (n: number) => String(n),
  };
  it("値ごとに棒を 1 本描き、null の棒は描かない。凡例がある", () => {
    const svg = groupedColumns(chart);
    assert.equal(svg.match(/<path class="s[12]"/g)?.length, 3);
    assert.ok(svg.includes(">X<") && svg.includes(">Y<"));
  });
  it("読み上げ用の title と desc がある", () => {
    const svg = groupedColumns(chart);
    assert.ok(svg.includes('<title id="t">t</title>') && svg.includes('<desc id="d">d</desc>'));
  });
  it("文字をエスケープする", () => assert.ok(groupedColumns({ ...chart, groups: [["a<b"], ["&"]] }).includes("a&lt;b")));
});

describe("stackedBars", () => {
  it("合計を端に書き、幅が足りない部分の値は書かない", () => {
    const svg = stackedBars({
      title: "t", desc: "d", axisLabel: "x", unit: "ms", xMax: 18,
      bars: [{ label: "A", segments: [{ name: "a", cls: "s3", value: 10 }, { name: "b", cls: "s4", value: 0.1 }, { name: "c", cls: "s5", value: 3 }] }],
    });
    assert.ok(svg.includes("13.1 ms"));
    assert.ok(svg.includes(">10.0<"));
    assert.ok(!svg.includes(">0.1<"));
  });
});

const base = { title: "t", desc: "d" };
const bad = (spec: unknown, re: RegExp) => assert.throws(() => renderFigure(spec as FigureSpec), re);

describe("部品", () => {
  it("textWidth: 全角はサイズと同じ、半角は小さく、太字は広い", () => {
    assert.equal(textWidth("あい", 10), 20);
    assert.ok(textWidth("ab", 10) < 20 && textWidth("ab", 10, 700) > textWidth("ab", 10));
  });
  it("niceTicks: 1、2、5 の倍数の目盛りで、範囲を含む", () => {
    const t = niceTicks(0, 182, 4);
    assert.deepEqual(t.ticks, [0, 50, 100, 150, 200]);
    assert.ok(t.min <= 0 && t.max >= 182);
  });
});

describe("入力の検査", () => {
  it("title と desc がない図は、エラー", () => {
    bad({ kind: "bars", title: "", desc: "d", axisLabel: "a", items: [{ label: "a", value: 1 }] }, /title/);
    bad({ kind: "bars", title: "t", desc: "", axisLabel: "a", items: [{ label: "a", value: 1 }] }, /desc/);
  });
  it("箱に収まらないラベルは、クリップせず、エラー", () => {
    bad({ ...base, kind: "diagram", height: 60, parts: [{ box: [0, 0, 60, 30], lines: ["とても長い名前がここにあり、箱の幅に収まらない"] }] }, /収まらない/);
  });
  it("bars: 負の値はエラー（棒は 0 から）。highlight が items にないときもエラー", () => {
    bad({ ...base, kind: "bars", axisLabel: "a", items: [{ label: "a", value: -1 }] }, /0 から/);
    bad({ ...base, kind: "bars", axisLabel: "a", items: [{ label: "a", value: 1 }], highlight: ["b"] }, /highlight/);
  });
  it("lines: 色で区別する系列は 3 つまで。highlight なら増やせる", () => {
    const s = (n: string) => ({ name: n, values: [1, 2] });
    bad({ ...base, kind: "lines", axisLabel: "a", xLabels: ["x", "y"], series: [s("a"), s("b"), s("c"), s("d")] }, /3 つまで/);
    assert.ok(renderFigure({ ...base, kind: "lines", axisLabel: "a", xLabels: ["x", "y"], series: [s("a"), s("b"), s("c"), s("d")], highlight: "a" } as FigureSpec).includes("<svg"));
  });
  it("tiles: 状態には statusText が要る。meter: 値は max 以下", () => {
    bad({ ...base, kind: "tiles", tiles: [{ label: "a", value: "1", status: "ok" }] }, /statusText/);
    bad({ ...base, kind: "meter", meters: [{ label: "a", value: 2, max: 1 }] }, /max 以下/);
  });
  it("grid: 知らない id、重複したセル、メンバーでない節点を含む枠は、エラー", () => {
    const n = (id: string, row: number, col: number) => ({ id, row, col, lines: [id] });
    bad({ ...base, kind: "grid", nodes: [n("a", 0, 0)], edges: [{ from: "a", to: "z" }] }, /nodes にない/);
    bad({ ...base, kind: "grid", nodes: [n("a", 0, 0), n("b", 0, 0)] }, /同じセル/);
    bad({ ...base, kind: "grid", nodes: [n("a", 0, 0), n("b", 0, 1), n("c", 0, 2)], groups: [{ label: "g", nodes: ["a", "c"] }] }, /含む/);
    bad({ ...base, kind: "grid", nodes: [n("a", 0, 0), n("b", 0, 1)], edges: [{ from: "a", to: "b", dashed: true, dotted: true }] }, /両方/);
  });
  it("grid: 両端が同じ矢印、往復の矢印、同じ向きの重複は、重なって描かれるので、エラー", () => {
    const n = (id: string, row: number, col: number) => ({ id, row, col, lines: [id] });
    const two = [n("a", 0, 0), n("b", 0, 1)];
    bad({ ...base, kind: "grid", nodes: two, edges: [{ from: "a", to: "a", label: "x" }] }, /両端が同じ.*state/);
    bad({ ...base, kind: "grid", nodes: two, edges: [{ from: "a", to: "b" }, { from: "b", to: "a" }] }, /往復/);
    bad({ ...base, kind: "grid", nodes: two, edges: [{ from: "a", to: "b", label: "x" }, { from: "a", to: "b", label: "y" }] }, /2 本ある/);
    // compare も、同じ検査を通る
    bad({ ...base, kind: "compare", before: { nodes: two, edges: [{ from: "a", to: "a" }] }, after: { nodes: two } }, /両端が同じ/);
  });
  it("sequence: 知らない参加者はエラー。timeline: 軸の外の日付はエラー。matrix: 座標は 0〜1", () => {
    bad({ ...base, kind: "sequence", participants: [{ id: "a", name: "A" }, { id: "b", name: "B" }], items: [{ from: "a", to: "z", label: "x" }] }, /participants にない/);
    bad({ ...base, kind: "timeline", start: "2026-04-01", end: "2026-05-01", lanes: [{ name: "a", items: [{ label: "x", date: "2026-09-01", milestone: true }] }] }, /の外/);
    bad({ ...base, kind: "matrix", xAxis: { name: "x", low: "l", high: "h" }, yAxis: { name: "y", low: "l", high: "h" }, points: [{ label: "p", x: 2, y: 0 }] }, /0〜1/);
  });
  it("知らない kind は、エラー", () => bad({ ...base, kind: "pie" }, /kind/));
});

describe("表の双子", () => {
  it("図のデータを、Markdown の表にする（bars は降順、heatmap は行列）", () => {
    const t = figureTable({ ...base, kind: "bars", axisLabel: "a", items: [{ label: "x", value: 1 }, { label: "y", value: 3 }] } as FigureSpec) as string;
    assert.ok(t.split("\n")[2].includes("y") && t.split("\n")[3].includes("x"));
    const h = figureTable({ ...base, kind: "heatmap", rows: ["r"], cols: ["c1", "c2"], values: [[1, null]], legendName: "n" } as FigureSpec) as string;
    assert.ok(h.includes("| r | 1 | – |"));
  });
  it("構成図と流れの図は、表にならない（null）", () => {
    assert.equal(figureTable({ ...base, kind: "grid", nodes: [{ id: "a", row: 0, col: 0, lines: ["a"] }] } as FigureSpec), null);
    assert.equal(tableOf("templates/figures/example-request.fig.json"), null);
  });
  it("tableOf: 例の仕様から、値の入った表が出る", () => assert.ok((tableOf("templates/figures/example-ranking.fig.json") as string).includes("182")));
});

describe("例の図は、機能を使っている", () => {
  const svg = (n: string) => generate(`templates/figures/${n}.fig.json`);
  it("比較図は、追加と削除を、色と記号で示す", () => {
    const s = svg("example-options");
    assert.ok(s.includes("hadd") && s.includes("hrem") && s.includes("glyph"));
  });
  it("タイムラインは、今日の線とひし形を持つ", () => {
    const s = svg("example-roadmap");
    assert.ok(s.includes('class="today"') && s.includes("<polygon"));
  });
  it("KPI タイルの状態は、記号と文字を併記する", () => {
    const s = svg("example-kpi");
    assert.ok(s.includes("注意") && s.includes("正常") && s.includes("glyph"));
  });
  it("折れ線は、終端に丸い印（リング）を付ける", () => assert.ok(svg("example-trend").includes("ring")));
  it("構成図は、実線と点線を使い分ける", () => {
    const s = svg("example-context");
    assert.ok(s.includes('class="line"') && s.includes('class="dot"'));
  });
  it("強調した横棒は、強調以外が灰色", () => assert.ok(svg("example-ranking").includes('class="gray"')));
});

describe("配置の警告と自動調整", () => {
  const n = (id: string, row: number, col: number) => ({ id, row, col, lines: [id] });
  /** a→d と c→b が、同じ通路を共有して、X 字に交差する配置。 */
  const crossing: GridSpec = {
    ...base, kind: "grid",
    nodes: [n("a", 0, 0), n("b", 0, 1), n("c", 1, 0), n("d", 1, 1)],
    edges: [{ from: "a", to: "d" }, { from: "c", to: "b" }],
  };
  it("例の図は、警告が 0 件", () => {
    for (const f of specs) assert.deepEqual(lintFigure(JSON.parse(readFileSync(f, "utf8")) as FigureSpec, { baseDir: "templates/figures" }), [], f);
  });
  it("交差する矢印を、警告で指す（矢印の両端の id が入る）", () => {
    const w = lintFigure(crossing);
    assert.equal(w.length, 1);
    assert.ok(w[0].includes("a→d") && w[0].includes("c→b") && w[0].includes("交差"));
  });
  it("allowCrossings なら、警告が出ない", () => assert.deepEqual(lintFigure({ ...crossing, allowCrossings: true }), []));
  it("arrange: 同じ行の節点を入れ替えて、交差を 0 にする。同じ入力から、同じ結果", () => {
    const r = arrange(crossing);
    assert.equal(r.before, 1);
    assert.equal(r.after, 0);
    assert.deepEqual(lintFigure(r.spec), []);
    assert.deepEqual(arrange(crossing).spec, r.spec);
    assert.equal(crossing.nodes[0].col, 0, "元の仕様は変えない");
  });
  it("arrange: 行をまたぐ入れ替えはしない（行の順を保つ）", () => {
    const r = arrange(crossing);
    for (const node of r.spec.nodes) assert.equal(node.row, crossing.nodes.find((m) => m.id === node.id)!.row);
  });
  it("compare の警告は、変更前・変更後を区別する", () => {
    const w = lintFigure({ ...base, kind: "compare", before: crossing, after: { nodes: [n("a", 0, 0)] } } as FigureSpec);
    assert.ok(w[0].startsWith("変更前の図:"));
  });
});

describe("節点のアイコン（icon）", () => {
  const dir = "test/fixtures";
  const spec = JSON.parse(readFileSync(`${dir}/icon.fig.json`, "utf8")) as GridSpec;
  const withIcon = (icon: string, extra: object = {}): GridSpec => ({ ...base, kind: "grid", nodes: [{ id: "a", row: 0, col: 0, lines: ["受付"], icon, ...extra }] }) as GridSpec;
  const render = (s: GridSpec) => renderFigure(s, { baseDir: dir });
  it("icon つきの仕様は、置いた SVG と一致する", () => assert.deepEqual(stale([`${dir}/icon.fig.json`]), []));
  it("アイコンは data URI の画像で埋め込み、読み上げから外す", () => {
    const s = generate(`${dir}/icon.fig.json`);
    const uri = `data:image/svg+xml;base64,${readFileSync(`${dir}/icons/ok.svg`).toString("base64")}`;
    assert.ok(s.includes(`<image href="${uri}"`) && s.includes('aria-hidden="true"'));
    assert.equal(s.match(/<image /g)?.length, 2);
  });
  it("アイコンの大きさは行数に合わせ、節点は icon なしより広い", () => {
    const s = generate(`${dir}/icon.fig.json`);
    assert.ok(s.includes('width="24" height="24"') && s.includes('width="28" height="28"'));
    const width = (svg: string) => Number(/<rect class="box" x="[\d.]+" y="[\d.]+" width="([\d.]+)"/.exec(svg)?.[1]);
    const lines = ["認証サービスの受付窓口"];
    const plain = renderFigure({ ...base, kind: "grid", nodes: [{ id: "a", row: 0, col: 0, lines }] } as GridSpec);
    assert.ok(width(render(withIcon("icons/ok.svg", { lines }))) > width(plain));
  });
  it("icon は、box のほか、actor、decision、store、terminator にも付く", () => {
    for (const shape of ["box", "actor", "decision", "store", "terminator"]) {
      for (const lines of [["受付"], ["トークンが", "有効か"]]) assert.equal(render(withIcon("icons/ok.svg", { shape, lines })).match(/<image /g)?.length, 1, `${shape} ${lines.length} 行`);
    }
  });
  it("文字のない記号（initial、final、bar）には、icon を付けられない", () => {
    for (const shape of ["initial", "final", "bar"]) assert.throws(() => render({ ...base, kind: "grid", nodes: [{ id: "a", row: 0, col: 0, shape, icon: "icons/ok.svg" }] } as GridSpec), /icon を付けられない/, shape);
  });
  it("actor では、人の印をアイコンに置き換える", () => {
    const plain = renderFigure({ ...base, kind: "grid", nodes: [{ id: "a", row: 0, col: 0, shape: "actor", lines: ["利用者"] }] } as GridSpec);
    const s = render(withIcon("icons/ok.svg", { shape: "actor", lines: ["利用者"] }));
    assert.ok(plain.includes('<circle class="ink2"') && !s.includes('<circle class="ink2"'));
  });
  it("形ごとに、icon つきの節点は、icon なしより広い（判断は高い）", () => {
    // 隣（右）と下に k1 の箱を置き、その位置のずれで、節点の幅と高さを測る
    const at = (shape: string, icon?: string) => {
      const a = { id: "a", row: 0, col: 0, shape, lines: ["とても長い名前の受付窓口"], ...(icon ? { icon } : {}) };
      const svg = renderFigure({ ...base, kind: "grid", nodes: [a, { id: "r", row: 0, col: 1, cls: "k1", lines: ["r"] }, { id: "d", row: 1, col: 1, cls: "k2", lines: ["d"] }] } as GridSpec, { baseDir: dir });
      const pos = (cls: string) => /<rect class="([^"]+)" x="([\d.]+)" y="([\d.]+)"/g;
      const get = (cls: string) => [...svg.matchAll(pos(cls))].find((m) => m[1] === cls)!;
      return { x: Number(get("k1")[2]), y: Number(get("k2")[3]) };
    };
    for (const shape of ["actor", "store", "terminator", "decision"]) assert.ok(at(shape, "icons/ok.svg").x > at(shape).x, `${shape} の幅`);
    assert.ok(at("decision", "icons/ok.svg").y > at("decision").y, "decision の高さ");
  });
  it("基準のディレクトリなしでは描かない", () => assert.throws(() => renderFigure(withIcon("icons/ok.svg")), /基準のディレクトリ/));
  it("危険な SVG は、取り除かずにエラーにする", () => {
    const cases: [string, RegExp][] = [
      ["script", /<script>/], ["onload", /イベント属性/], ["http-href", /外部への参照/], ["xlink-href", /外部への参照/],
      ["css-import", /@import/], ["css-url", /url\(\)/], ["doctype", /DOCTYPE/], ["not-svg", /<svg> でない/],
    ];
    for (const [name, re] of cases) assert.throws(() => render(withIcon(`icons/${name}.svg`)), re, name);
  });
  it("仕様のディレクトリの外、絶対パス、.svg 以外、ないファイルは、エラー", () => {
    assert.throws(() => render(withIcon("../figures.test.ts.svg")), /外を指す/);
    assert.throws(() => render(withIcon("icons/../../docs.test.ts")), /\.svg でない/);
    assert.throws(() => render(withIcon("../../templates/figures/icons/db.svg")), /外を指す/);
    assert.throws(() => render(withIcon(path.resolve(dir, "icons/ok.svg"))), /絶対パス/);
    assert.throws(() => render(withIcon("icons/none.svg")), /ない/);
  });
  it("リンクを通して外を指すアイコンは、エラー", () => {
    const tmp = mkdtempSync(path.join(tmpdir(), "kothar-icon-"));
    try {
      symlinkSync(path.resolve("templates/figures/icons/db.svg"), path.join(tmp, "out.svg"));
      assert.throws(() => renderFigure(withIcon("out.svg"), { baseDir: tmp }), /リンク/);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });
  it("アイコンだけを変えて、SVG を作り直していないとき、stale が見つける", () => {
    const tmp = mkdtempSync(path.join(tmpdir(), "kothar-icon-"));
    try {
      cpSync(`${dir}/icon.fig.json`, path.join(tmp, "icon.fig.json"));
      cpSync(`${dir}/icons/ok.svg`, path.join(tmp, "icons/ok.svg"), { recursive: true });
      const f = path.join(tmp, "icon.fig.json");
      writeFileSync(svgPath(f), generate(f));
      assert.deepEqual(stale([f]), []);
      writeFileSync(path.join(tmp, "icons/ok.svg"), readFileSync(`${dir}/icons/ok.svg`, "utf8").replace("#2a78d6", "#eb6834"));
      assert.deepEqual(stale([f]), [f]);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });
  it("配置の警告と arrange は、icon つきの仕様でも動く", () => {
    assert.deepEqual(lintFigure(spec, { baseDir: dir }), []);
    const crossing: GridSpec = {
      ...base, kind: "grid",
      nodes: ["a", "b", "c", "d"].map((id, i) => ({ id, row: Math.floor(i / 2), col: i % 2, lines: [id], icon: "icons/ok.svg" })),
      edges: [{ from: "a", to: "d" }, { from: "c", to: "b" }],
    };
    const r = arrange(crossing, dir);
    assert.equal(r.before, 1);
    assert.equal(r.after, 0);
  });
  it("sequence の参加者に付き、見出しが広くなる", () => {
    const seq = (icon?: string) => ({ ...base, kind: "sequence", participants: [{ id: "a", name: "利用者", ...(icon ? { icon } : {}) }, { id: "b", name: "認証サービスの窓口" }], items: [{ from: "a", to: "b", label: "x" }] }) as FigureSpec;
    const headW = (svg: string) => [...svg.matchAll(/<rect class="box" x="[\d.]+" y="16" width="([\d.]+)"/g)].map((m) => Number(m[1]));
    const s = renderFigure(seq("icons/ok.svg"), { baseDir: dir });
    assert.equal(s.match(/<image /g)?.length, 1);
    assert.ok(headW(s).length === 2);
    assert.throws(() => renderFigure(seq("icons/ok.svg")), /sequence: 参加者「a」の icon を読む基準のディレクトリ/);
    assert.throws(() => renderFigure(seq("icons/script.svg"), { baseDir: dir }), /<script>/);
    const plainLong = renderFigure({ ...(seq() as object), participants: [{ id: "a", name: "認証サービスの受付窓口です" }, { id: "b", name: "b" }] } as FigureSpec);
    const iconLong = renderFigure({ ...(seq() as object), participants: [{ id: "a", name: "認証サービスの受付窓口です", icon: "icons/ok.svg" }, { id: "b", name: "b" }] } as FigureSpec, { baseDir: dir });
    assert.ok(headW(iconLong)[0] > headW(plainLong)[0]);
  });
  it("diagram の箱に付く。低すぎる箱と、文字が収まらない箱は、エラー", () => {
    const dg = (box: number[], lines: string[]) => ({ ...base, kind: "diagram", height: 120, parts: [{ box, lines, icon: "icons/ok.svg" }] }) as FigureSpec;
    assert.equal(renderFigure(dg([10, 10, 160, 44], ["受付"]), { baseDir: dir }).match(/<image /g)?.length, 1);
    assert.throws(() => renderFigure(dg([10, 10, 160, 28], ["受付"]), { baseDir: dir }), /高さ（28px）が、アイコン（24px）に足りない/);
    assert.throws(() => renderFigure(dg([10, 10, 80, 44], ["認証サービスの受付"]), { baseDir: dir }), /収まらない/);
    assert.throws(() => renderFigure(dg([10, 10, 160, 44], ["受付"])), /diagram: 箱「受付」の icon を読む基準のディレクトリ/);
  });
  it("例の図: 利用者とデータベースの形、シーケンス図の参加者に、アイコンが付く", () => {
    assert.equal(generate("templates/figures/example-icons.fig.json").match(/<image /g)?.length, 4);
    assert.equal(generate("templates/figures/example-icons-sequence.fig.json").match(/<image /g)?.length, 4);
  });
  it("compare の節点にも付けられる", () => {
    const s = renderFigure({ ...base, kind: "compare", before: { nodes: [{ id: "a", row: 0, col: 0, lines: ["a"] }] }, after: { nodes: [{ id: "a", row: 0, col: 0, lines: ["a"], icon: "icons/ok.svg" }] } } as FigureSpec, { baseDir: dir });
    assert.equal(s.match(/<image /g)?.length, 1);
  });
});

describe("スイムレーンと、アクティビティ図の記号", () => {
  const n = (id: string, row: number, col: number, extra: object = {}) => ({ id, row, col, lines: [id], ...extra });
  const mark = (id: string, row: number, col: number, shape: string, extra: object = {}) => ({ id, row, col, shape, ...extra });
  const lanes = (dir: "vertical" | "horizontal", ...items: [string, number?][]) => ({ dir, items: items.map(([label, span]) => (span ? { label, span } : { label })) });
  const spec = (nodes: object[], l?: object, edges: object[] = []) => ({ ...base, kind: "grid", nodes, edges, ...(l ? { lanes: l } : {}) }) as GridSpec;
  const bad = (s: GridSpec, re: RegExp) => assert.throws(() => renderFigure(s), re);

  it("例の図は、帯と見出し、開始の丸、終了の輪、棒を描く", () => {
    for (const name of ["example-swimlane", "example-swimlane-h"]) {
      const s = generate(`templates/figures/${name}.fig.json`);
      assert.ok(s.includes('class="lane"') && s.includes('class="lane2"') && s.includes('class="lanehd"'), name);
      assert.ok(s.includes('<circle class="solid"') && s.includes('<circle class="fin"') && s.includes('<rect class="solid"'), name);
    }
  });
  it("横のレーンでは、棒は縦に長い", () => {
    const s = generate("templates/figures/example-swimlane-h.fig.json");
    const bar = /<rect class="solid" x="[\d.]+" y="[\d.]+" width="([\d.]+)" height="([\d.]+)"/.exec(s)!;
    assert.ok(Number(bar[2]) > Number(bar[1]));
  });
  it("レーンの span の合計が、列数（行数）と合わないとエラー", () => {
    bad(spec([n("a", 0, 0), n("b", 0, 1)], lanes("vertical", ["x"])), /span の合計（1）が、節点の列数（2）/);
    bad(spec([n("a", 0, 0)], lanes("vertical", ["x"], ["y"])), /span の合計/);
    bad(spec([n("a", 0, 0), n("b", 1, 0)], lanes("horizontal", ["x"])), /行数/);
  });
  it("棒のほかは、レーンをまたげない", () => {
    bad(spec([n("a", 0, 0, { colSpan: 2 })], lanes("vertical", ["x"], ["y"])), /レーンをまたぐ/);
    assert.doesNotThrow(() => renderFigure(spec([mark("f", 0, 0, "bar", { colSpan: 2 })], lanes("vertical", ["x"], ["y"]))));
    assert.doesNotThrow(() => renderFigure(spec([n("a", 0, 0, { colSpan: 2 })], lanes("vertical", ["x", 2]))));
  });
  it("開始・終了・棒に文字を書くとエラー。rowSpan は棒だけ", () => {
    for (const shape of ["initial", "final", "bar"]) bad(spec([mark("a", 0, 0, shape, { lines: ["x"] })]), /文字を持たない/);
    bad(spec([n("a", 0, 0, { rowSpan: 2 })]), /rowSpan は、shape が bar/);
    bad(spec([mark("a", 0, 0, "bar", { rowSpan: 2, colSpan: 2 })]), /両方/);
    bad(spec([{ id: "a", row: 0, col: 0 }]), /lines が空/);
  });
  it("レーンの見出しが幅に収まらないとエラー", () => bad(spec([n("a", 0, 0)], lanes("vertical", ["とても長いレーンの名前が列の幅に入らない"])), /レーンの見出し/));
  it("縦の棒へは、行の中央からまっすぐ横に入る（警告 0 件）", () => {
    const s = spec([n("a", 0, 0), n("b", 1, 0), mark("j", 0, 1, "bar", { rowSpan: 2 })], lanes("horizontal", ["x"], ["y"]), [{ from: "a", to: "j" }, { from: "b", to: "j" }]);
    assert.deepEqual(lintFigure(s), []);
  });
  it("arrange: 縦のレーンをまたいで、列を入れ替えない", () => {
    // a→d と c→b が交差する。入れ替えれば直るが、a と b、c と d は別のレーン
    const s = spec([n("a", 0, 0), n("b", 0, 1), n("c", 1, 0), n("d", 1, 1)], lanes("vertical", ["x"], ["y"]), [{ from: "a", to: "d" }, { from: "c", to: "b" }]);
    const r = arrange(s);
    assert.equal(r.before, 1);
    for (const node of r.spec.nodes) assert.equal(node.col, s.nodes.find((m) => m.id === node.id)!.col);
    const free = arrange({ ...s, lanes: undefined });
    assert.equal(free.after, 0, "レーンがなければ、入れ替えて直る");
  });
  it("arrange: 横のレーンをまたいで、行を入れ替えない", () => {
    const s = spec([n("a", 0, 0), n("b", 1, 0), n("c", 0, 1), n("d", 1, 1)], lanes("horizontal", ["x"], ["y"]), [{ from: "a", to: "d" }, { from: "c", to: "b" }]);
    const r = arrange(s);
    for (const node of r.spec.nodes) assert.equal(node.row, s.nodes.find((m) => m.id === node.id)!.row);
  });
  it("スイムレーンの図は、表にならない（null）", () => assert.equal(tableOf("templates/figures/example-swimlane.fig.json"), null));
});

describe("コラボレーション図（communication）", () => {
  const o = (id: string, row: number, col: number, extra: object = {}) => ({ id, row, col, lines: [id], ...extra });
  const spec = (objects: object[], messages: object[], extra: object = {}) => ({ ...base, kind: "communication", objects, messages, ...extra }) as CommunicationSpec;
  const two = [o("a", 0, 0), o("b", 0, 1)];
  const bad = (s: CommunicationSpec, re: RegExp) => assert.throws(() => renderFigure(s), re);

  it("入力の検査: 知らないオブジェクト、自分への呼び出し、seq の一部だけ・重複、使えない shape", () => {
    bad(spec(two, [{ from: "a", to: "z", label: "x" }]), /objects にない/);
    bad(spec(two, [{ from: "a", to: "a", label: "x" }]), /シーケンス図/);
    bad(spec(two, [{ from: "a", to: "b", label: "x", seq: "1" }, { from: "b", to: "a", label: "y" }]), /全部のメッセージに書くか/);
    bad(spec(two, [{ from: "a", to: "b", label: "x", seq: "1" }, { from: "b", to: "a", label: "y", seq: "1" }]), /重複/);
    bad(spec([o("a", 0, 0, { shape: "decision" }), o("b", 0, 1)], []), /box、actor、store/);
    bad(spec(two, [], { links: [{ between: ["a", "a"] }] }), /両端が同じ/);
  });
  it("同じ組のメッセージは 1 本のリンクにまとまり、逆向きの三角が両方ある。リンクに矢じりはない", () => {
    const s = renderFigure(spec(two, [{ from: "a", to: "b", label: "行く" }, { from: "b", to: "a", label: "戻る" }]));
    assert.equal(s.match(/<polyline class="line"/g)?.length, 1);
    const tri = [...s.matchAll(/<polygon class="head" points="([^"]+)"/g)].map((m) => m[1].split(" ").map((p) => Number(p.split(",")[0])));
    assert.equal(tri.length, 2, "三角はメッセージの数だけ。リンクの矢じりはない");
    // 右向き（先端が右）と左向き（先端が左）
    assert.ok(tri[0][1] > tri[0][0] && tri[1][1] < tri[1][0]);
  });
  it("番号は並び順で 1:、2:…。seq があれば、それを使う", () => {
    const s = renderFigure(spec(two, [{ from: "a", to: "b", label: "x" }, { from: "b", to: "a", label: "y" }]));
    assert.ok(s.includes(">1: x<") && s.includes(">2: y<"));
    const t = renderFigure(spec(two, [{ from: "a", to: "b", label: "x", seq: "1" }, { from: "b", to: "a", label: "y", seq: "1.1" }]));
    assert.ok(t.includes(">1.1: y<"));
  });
  it("links で、メッセージのないリンクを描ける", () => {
    const s = renderFigure(spec([...two, o("c", 0, 2)], [{ from: "a", to: "b", label: "x" }], { links: [{ between: ["b", "c"] }] }));
    assert.equal(s.match(/<polyline class="line"/g)?.length, 2);
  });
  it("メッセージがほかのリンクの線に重なると、警告が出る。arrange で減る", () => {
    // a→d と c→b が、同じ通路で交差する配置
    const crossing = spec([o("a", 0, 0), o("b", 0, 1), o("c", 1, 0), o("d", 1, 1)], [{ from: "a", to: "d", label: "x" }, { from: "c", to: "b", label: "y" }]);
    const w = lintFigure(crossing);
    assert.ok(w.length >= 1 && w.every((x) => x.startsWith("communication:")));
    const r = arrange(crossing);
    assert.ok(r.after < r.before);
    assert.deepEqual(lintFigure(r.spec), []);
  });
  it("表の双子に、番号、送り手、受け手、メッセージが並ぶ", () => {
    const t = tableOf("templates/figures/example-communication.fig.json") as string;
    assert.ok(t.startsWith("| 番号 | 送り手 | 受け手 | メッセージ |"));
    assert.ok(t.includes("| 5 | 注文 API | 利用者 | 完了を返す |"));
  });
  it("アイコンを付けられる", () => {
    const s = renderFigure(spec([o("a", 0, 0, { icon: "icons/ok.svg" }), o("b", 0, 1)], [{ from: "a", to: "b", label: "x" }]), { baseDir: "test/fixtures" });
    assert.equal(s.match(/<image /g)?.length, 1);
  });
});

describe("状態遷移図（state）", () => {
  const st = (id: string, row: number, col: number, extra: object = {}) => ({ id, row, col, lines: [id], ...extra });
  const spec = (states: object[], transitions: object[]) => ({ ...base, kind: "state", states, transitions }) as StateSpec;
  const two = [st("a", 0, 0), st("b", 0, 1)];
  const bad = (s: StateSpec, re: RegExp) => assert.throws(() => renderFigure(s), re);
  const heads = (s: string) => s.match(/<polygon class="head"/g)?.length ?? 0;

  it("入力の検査: 知らない状態、開始が 2 つ、開始へ入る・終了から出る遷移、重複、自己遷移でない side、文字のある開始", () => {
    bad(spec(two, [{ from: "a", to: "z" }]), /states にない/);
    bad(spec([...two, st("i", 1, 0, { shape: "initial", lines: [] }), st("j", 1, 1, { shape: "initial", lines: [] })], [{ from: "i", to: "a" }]), /1 つまで/);
    bad(spec([...two, st("i", 1, 0, { shape: "initial", lines: [] })], [{ from: "a", to: "i" }]), /開始.*へ入る/);
    bad(spec([...two, st("f", 1, 0, { shape: "final", lines: [] })], [{ from: "f", to: "a" }]), /終了.*から出る/);
    bad(spec(two, [{ from: "a", to: "b", event: "x" }, { from: "a", to: "b", event: "x" }]), /重複/);
    bad(spec(two, [{ from: "a", to: "b", side: "top" }]), /自己遷移/);
    bad(spec([...two, st("i", 1, 0, { shape: "initial" })], [{ from: "i", to: "a" }]), /文字を持たない/);
    bad(spec([st("a", 0, 0, { shape: "choice" }), st("b", 0, 1)], [{ from: "a", to: "b" }]), /state、initial、final/);
    bad(spec([...two, st("i", 1, 0, { shape: "initial", lines: [], icon: "icons/ok.svg" })], [{ from: "i", to: "a" }]), /^Error: state: .*icon を付けられない/);
  });
  it("ラベルは「イベント [ガード] / アクション」。表の双子は状態遷移表", () => {
    const s = spec(two, [{ from: "a", to: "b", event: "e", guard: "g", action: "x" }]);
    assert.ok(renderFigure(s).includes(">e [g] / x<"));
    assert.equal(figureTable(s), "| 遷移元 | イベント | ガード | アクション | 遷移先 |\n|---|---|---|---|---|\n| a | e | g | x | b |");
    const t = tableOf("templates/figures/example-state.fig.json") as string;
    assert.ok(t.includes("| （開始） | — | — | — | 受付済み |") && t.includes("| 受付済み | 支払い失敗 | 3 回未満 | 再請求 | 受付済み |"));
  });
  it("往復の遷移は、ずらした 2 本で描き、ラベルが両方とも出る", () => {
    const s = renderFigure(spec(two, [{ from: "a", to: "b", event: "行く" }, { from: "b", to: "a", event: "戻る" }]));
    const lines = [...s.matchAll(/<polyline class="line" points="([^"]+)"/g)].map((m) => m[1]);
    assert.equal(lines.length, 2);
    assert.notEqual(lines[0], lines[1]);
    assert.equal(heads(s), 2);
    assert.ok(s.includes(">行く<") && s.includes(">戻る<"));
    assert.deepEqual(lintFigure(spec(two, [{ from: "a", to: "b", event: "行く" }, { from: "b", to: "a", event: "戻る" }])), []);
  });
  it("offsetPolyline: 直交の折れ線を、進む向きの左へずらす", () => {
    assert.deepEqual(offsetPolyline([0, 0, 10, 0], 5), [0, -5, 10, -5]);
    assert.deepEqual(offsetPolyline([0, 0, 10, 0, 10, 10], 5), [0, -5, 15, -5, 15, 10]);
  });
  it("同じ向きの遷移は、1 本の矢印に、ラベルを行で並べる", () => {
    const s = renderFigure(spec(two, [{ from: "a", to: "b", event: "x" }, { from: "a", to: "b", event: "y" }]));
    assert.equal(heads(s), 1);
    assert.ok(s.includes(">x<") && s.includes(">y<"));
  });
  it("自己遷移は、ループで描き、ラベルを付ける。side を指定でき、省略すると重ならない辺を選ぶ", () => {
    const s = renderFigure(spec(two, [{ from: "a", to: "a", event: "再試行" }, { from: "a", to: "b", event: "x" }]));
    assert.equal(heads(s), 2);
    assert.ok(s.includes(">再試行<"));
    // side ごとに、ループの外側の辺が、状態の外にある
    const far = [st("a", 0, 0), st("b", 1, 1)];
    for (const side of ["top", "right", "bottom", "left"]) {
      const svg = renderFigure(spec(far, [{ from: "a", to: "a", event: "r", side }]));
      const rect = (svg.match(/<rect class="box" x="([\d.]+)" y="([\d.]+)" width="([\d.]+)" height="([\d.]+)"/) as RegExpMatchArray).slice(1).map(Number);
      const pts = (svg.match(/<polyline class="line" points="([^"]+)"/) as RegExpMatchArray)[1].split(" ").map((p) => p.split(",").map(Number));
      const [x, y, w, h] = rect;
      const [px, py] = pts[1];
      const outside = { top: py < y, bottom: py > y + h, left: px < x, right: px > x + w }[side as "top"];
      assert.ok(outside, `side ${side} のループが、状態の外に出ていない`);
      assert.deepEqual(lintFigure(spec(far, [{ from: "a", to: "a", event: "r", side }])), []);
    }
    assert.deepEqual(lintFigure(spec(two, [{ from: "a", to: "a", event: "再試行" }, { from: "a", to: "b", event: "x" }])), []);
  });
  it("開始から到達できない状態は、警告", () => {
    const w = lintFigure(spec([st("i", 0, 0, { shape: "initial", lines: [] }), ...[st("a", 0, 1), st("b", 0, 2)]], [{ from: "i", to: "a" }]));
    assert.ok(w.some((x) => x.startsWith("state:") && x.includes("「b」") && x.includes("到達できない")));
  });
  it("遷移の交差は警告になり、arrange で減る", () => {
    const crossing = spec([st("a", 0, 0), st("b", 0, 1), st("c", 1, 0), st("d", 1, 1)], [{ from: "a", to: "d", event: "x" }, { from: "c", to: "b", event: "y" }]);
    const w = lintFigure(crossing);
    assert.ok(w.length >= 1 && w.every((x) => x.startsWith("state:")));
    const r = arrange(crossing);
    assert.ok(r.after < r.before);
    assert.deepEqual(lintFigure(r.spec), []);
  });
  it("アイコンを付けられる", () => {
    const s = renderFigure(spec([st("a", 0, 0, { icon: "icons/ok.svg" }), st("b", 0, 1)], [{ from: "a", to: "b", event: "x" }]), { baseDir: "test/fixtures" });
    assert.equal(s.match(/<image /g)?.length, 1);
  });
});
