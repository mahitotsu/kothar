// 節点のアイコン（利用側が置いた SVG）を読み、data URI にする。Kothar はアイコンを同梱しない。
// 埋め込みは <image href="data:…"> にする。画像は別の文書として描かれるので、ID と <style> が図と衝突しない。
// 危険な内容（スクリプト、イベント属性、外部への参照）は、取り除かず、エラーにする。パスは、仕様のディレクトリの外を指せない。
import { existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import path from "node:path";

export type IconLoader = (rel: string) => string;

const MAX_BYTES = 512 * 1024;

/** 埋め込めない内容と、その理由。最初に当たったものを返す。 */
const RULES: [RegExp, string][] = [
  [/<script\b/i, "<script> を含む"],
  [/<foreignObject\b/i, "<foreignObject> を含む"],
  [/<(iframe|embed|object)\b/i, "<iframe> <embed> <object> を含む"],
  [/<!DOCTYPE|<!ENTITY/i, "DOCTYPE か ENTITY を含む"],
  [/<\?xml-stylesheet/i, "外部の CSS（xml-stylesheet）を含む"],
  [/@import\b/i, "外部の CSS（@import）を含む"],
  [/\son[a-z]+\s*=/i, "イベント属性（on…）を含む"],
  [/javascript:/i, "javascript: を含む"],
  [/\b(?:xlink:)?href\s*=\s*(["'])(?!#)/i, "外部への参照（# で始まらない href）を含む"],
  [/url\(\s*(?!["']?#)/i, "外部への参照（# で始まらない url()）を含む"],
];

/** SVG の中身を調べる。埋め込めないときは、理由をエラーにする。 */
export function checkIconSvg(src: string): void {
  for (const [re, why] of RULES) if (re.test(src)) throw new Error(why);
  const head = src.replace(/^﻿/, "").replace(/^\s*(<\?xml[^?]*\?>\s*)?(<!--[\s\S]*?-->\s*)*/, "");
  if (!/^<svg[\s>]/.test(head)) throw new Error("根の要素が <svg> でない");
}

/** 仕様のディレクトリ（baseDir）を基準に、アイコンを読む関数を返す。同じパスは 1 回だけ読む。 */
export function iconLoader(baseDir: string): IconLoader {
  const cache = new Map<string, string>();
  return (rel: string) => {
    const hit = cache.get(rel);
    if (hit) return hit;
    if (typeof rel !== "string" || rel === "") throw new Error("icon は、SVG ファイルへの相対パスで書く");
    if (path.isAbsolute(rel) || path.win32.isAbsolute(rel)) throw new Error(`icon「${rel}」が絶対パス。仕様のディレクトリからの相対パスで書く`);
    if (!/\.svg$/i.test(rel)) throw new Error(`icon「${rel}」が .svg でない`);
    const base = path.resolve(baseDir);
    const file = path.resolve(base, rel);
    const inside = (p: string, root: string) => {
      const r = path.relative(root, p);
      return r !== "" && !r.startsWith("..") && !path.isAbsolute(r);
    };
    if (!inside(file, base)) throw new Error(`icon「${rel}」が、仕様のディレクトリの外を指す`);
    if (!existsSync(file)) throw new Error(`icon「${rel}」がない`);
    if (!inside(realpathSync(file), realpathSync(base))) throw new Error(`icon「${rel}」が、リンクを通して仕様のディレクトリの外を指す`);
    if (statSync(file).size > MAX_BYTES) throw new Error(`icon「${rel}」が大きすぎる（512KB まで）`);
    const buf = readFileSync(file);
    try {
      checkIconSvg(buf.toString("utf8"));
    } catch (e) {
      throw new Error(`icon「${rel}」は埋め込めない: ${(e as Error).message}`);
    }
    const uri = `data:image/svg+xml;base64,${buf.toString("base64")}`;
    cache.set(rel, uri);
    return uri;
  };
}

/** 要素（where: 「grid: 節点「a」」など）のアイコンを読み、data URI を返す。基準のディレクトリがないとき、読めないときは、where を前に付けたエラーにする。 */
export function resolveIcon(loader: IconLoader | undefined, rel: unknown, where: string): string {
  if (typeof rel !== "string" || rel === "") throw new Error(`${where}の icon は、SVG ファイルへの相対パスで書く`);
  if (!loader) throw new Error(`${where}の icon を読む基準のディレクトリがない（figure.ts で、仕様のファイルから作る）`);
  try {
    return loader(rel);
  } catch (e) {
    throw new Error(`${where}の ${(e as Error).message}`);
  }
}
