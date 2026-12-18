import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";

test("market image insert does not invoke the persisted-row SELECT policy via RETURNING", () => {
  for (const path of ["app/market/[id]/edit/page.tsx", "app/market/new/page.tsx"]) {
    const source = readFileSync(path, "utf8");
    const start = source.indexOf("const insertResult = await supabase");
    const end = source.indexOf("const reconciliation = await supabase", start);
    assert.ok(start >= 0 && end > start, path);
    const insert = source.slice(start, end);
    assert.match(insert, /\.from\("market_media"\)\s*\.insert\(/, path);
    assert.doesNotMatch(insert, /\.select\(|\.single\(/, path);
    const read = source.slice(end, source.indexOf("committed = true", end));
    assert.match(read, /\.select\(/, path);
    assert.match(read, /\.eq\("user_id", user.id\)/, path);
    assert.match(read, /\.eq\("market_post_id", /, path);
    assert.match(read, /cleanupAllowed = false/, path);
    assert.match(source, /uploaded && !committed && cleanupAllowed/, path);
    const diagnostics = ts.transpileModule(source, {fileName: "page.tsx", compilerOptions: {jsx: ts.JsxEmit.ReactJSX}, reportDiagnostics: true}).diagnostics;
    assert.equal(diagnostics.filter(x => x.category === ts.DiagnosticCategory.Error).length, 0, path);
  }
});
