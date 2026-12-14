/**
 * Page keys: the unit the model counts. Site rules rewrite a path to its
 * key (e.g. drop a product slug, keep the id). Rules are [pattern,
 * replacement] JavaScript regular expressions; the first that matches wins;
 * no match means the path is its own key. Shared by the browser and the
 * server, so a key is computed the same way everywhere.
 */
export type CanonRule = [pattern: string, replacement: string];

export function compileRules(rules: CanonRule[]): Array<[RegExp, string]> {
  const out: Array<[RegExp, string]> = [];
  for (const [p, r] of rules) {
    try {
      out.push([new RegExp(p), r]);
    } catch {
      // a broken rule is skipped, not fatal
    }
  }
  return out;
}

export function pageKey(path: string, rules: Array<[RegExp, string]>): string {
  for (const [re, rep] of rules) {
    if (re.test(path)) return path.replace(re, rep);
  }
  return path;
}
