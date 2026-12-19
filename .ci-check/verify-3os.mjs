// Standalone validation for this fork only. Replace external services with local, deterministic fixtures.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { spawnSync, execFileSync } from "node:child_process";
import { evaluateV5Gates } from "../apps/computer/benchmarks/real-app-eval/lib/stats.mjs";

const base = process.env.BASE;
const bench = "apps/computer/benchmarks/real-app-eval";
assert.match(base, /^[a-f0-9]{40}$/);
const json = (file) => JSON.parse(fs.readFileSync(file, "utf8"));
const checks = [
  {"id":"win-dev","rounds":5,"miss":"windows:W1-r1","failed":["windows"],"pooled":true},
  {"id":"mac-dev","rounds":5,"miss":"macos:S1-r1","failed":[],"pooled":true},
  {"id":"linux-dev","rounds":5,"miss":"linux:L1-r1","failed":["linux"],"pooled":true},
  {"id":"all-pass","rounds":5,"failed":[],"pooled":true},
  {"id":"default-perfect","rounds":3,"failed":["linux","windows"],"pooled":true},
  {"id":"e4-miss","rounds":5,"miss":"windows:N1-r1","failed":["windows"],"pooled":false},
  {"id":"parallel","rounds":5,"parallel":true,"miss":"windows:W1-r1","failed":["windows"],"pooled":true},
  {"id":"holdout-pass","rounds":5,"split":"holdout","miss":"windows:W2-r1","failed":[],"pooled":true},
  {"id":"holdout-fail","rounds":1,"split":"holdout","miss":"windows:W2-r1","failed":["windows"],"pooled":true},
  {"id":"dry","rounds":3,"dry":true,"failed":[],"pooled":null},
  {"id":"late-error","rounds":5,"late":true,"failed":[],"pooled":true},
  {"id":"missing","rounds":5,"missing":true,"failed":[],"pooled":true}
];
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "linger-scorecards-"));
const platforms = ["macos", "windows", "linux"];
const other = process.platform === "win32" ? "linux" : "windows";
const variants = ["before","after"];
const results = [];

const doubles = {
  "lib/harness_lib.mjs": String.raw`export * from "./original_harness.mjs";
// No desktop access, including on macOS.
export function startFocusMonitor() {
  return { stop: () => ({ stolenSamples: 0 }) };
}
export function getMacScreenLockState() { return { checked: false }; }
`,
  "suites/index.mjs": String.raw`import fs from "node:fs";
import { filterCasesBySplit } from "../lib/stats.mjs";

// Input records are the id, tier and holdout flags from the upstream dry run.
export function loadSuiteCatalog({ platform }) {
  const rows = JSON.parse(fs.readFileSync(new URL("./" + platform + ".json", import.meta.url)));
  return rows.map((row) => ({
    ...row, useLiveHost: false, prompt: "Synthetic trial",
    verify(reply) {
      if (!reply.startsWith(row.id + "-r")) throw new Error("Unexpected trial " + reply);
      const missed = process.env.OFFLINE_MISS === platform + ":" + reply;
      return { passed: !missed, detail: missed ? "synthetic miss" : "ok" };
    },
  }));
}
export function selectScenarios(catalog, { selector, split }) {
  if (selector !== "ALL") throw new Error("Only ALL is supported in this fixture");
  return filterCasesBySplit(catalog, split);
}
`,
  "lib/product_chain.mjs": String.raw`export class ProductChainConfigError extends Error {}
export function loadRealPromptBundle() { return null; }
export function runScenario() { throw new Error("Product chain disabled in offline replay"); }
`,
  "lib/remote_lib.mjs": String.raw`// Offline double. Run the real child CLI in a local process, including for remote legs.
import { spawnSync } from "node:child_process";
import path from "node:path";

export function ensureLlamaServer() {
  return { llamaBase: "offline", async stop() {} };
}
export function loadRepoToolGuides() {
  return { guide: "" };
}
export function startLocalBenchHost() {
  throw new Error("Unexpected request for a live desktop");
}
export function runLocalPiAgainstMcp({ platform, name }) {
  return {
    platform, reply: name, elapsedMs: 1, tools: [],
    shellClassification: { hasAnyShellViolation: false, hasMutationCheat: false },
  };
}
export async function runRemoteEvalLeg({
  targetOs, evalRootDir, runnerRelPath, runnerArgs, localOutJson,
}) {
  if (targetOs === process.env.OFFLINE_NO_REPORT) return { exitCode: 9 };
  const res = spawnSync(process.execPath, [
    path.join(evalRootDir, runnerRelPath), ...runnerArgs, "--out", localOutJson,
  ], { timeout: 15000, encoding: "utf8" });
  if (res.error) throw res.error;
  if (res.stderr) process.stderr.write(res.stderr);
  // A runner can fail after writing a passing report.
  return { exitCode: targetOs === process.env.OFFLINE_LATE_ERROR ? 9 : res.status };
}
`,
};
// Case IDs and splits from the pinned benchmark dry run. No prompts or live model data.
const fixtures = {
  linux: [
    {"id": "L1", "tier": "E3", "holdout": false},
    {"id": "L2", "tier": "E3", "holdout": false},
    {"id": "L3", "tier": "E3", "holdout": true},
    {"id": "L4", "tier": "E3", "holdout": false},
    {"id": "L5", "tier": "E3", "holdout": false},
    {"id": "L6", "tier": "E3", "holdout": true},
    {"id": "L7", "tier": "E3", "holdout": false},
    {"id": "L8", "tier": "E3", "holdout": false},
    {"id": "S6", "tier": "E3", "holdout": false},
    {"id": "S7", "tier": "E4", "holdout": false},
    {"id": "S8", "tier": "E4", "holdout": false},
    {"id": "S11", "tier": "E3", "holdout": true},
    {"id": "S12", "tier": "E3", "holdout": false},
    {"id": "N1", "tier": "E4", "holdout": false},
    {"id": "N2", "tier": "E4", "holdout": false},
    {"id": "N4", "tier": "E4", "holdout": false},
    {"id": "N5", "tier": "E4", "holdout": false},
    {"id": "N6", "tier": "E4", "holdout": false},
    {"id": "N7", "tier": "E4", "holdout": false},
    {"id": "N8", "tier": "E4", "holdout": false},
    {"id": "N9", "tier": "E4", "holdout": false},
    {"id": "N10", "tier": "E4", "holdout": false},
  ],
  macos: [
    {"id": "S1", "tier": "E3", "holdout": false},
    {"id": "S2", "tier": "E3", "holdout": true},
    {"id": "S3", "tier": "E3", "holdout": false},
    {"id": "S4", "tier": "E3", "holdout": false},
    {"id": "S5", "tier": "E3", "holdout": true},
    {"id": "S6", "tier": "E3", "holdout": false},
    {"id": "S7", "tier": "E4", "holdout": false},
    {"id": "S8", "tier": "E4", "holdout": false},
    {"id": "S9", "tier": "E3", "holdout": true},
    {"id": "S10", "tier": "E3", "holdout": false},
    {"id": "S11", "tier": "E3", "holdout": true},
    {"id": "S12", "tier": "E3", "holdout": false},
    {"id": "S13", "tier": "E3", "holdout": false},
    {"id": "S14", "tier": "E3", "holdout": false},
    {"id": "M1", "tier": "E3", "holdout": false},
    {"id": "M2", "tier": "E3", "holdout": false},
    {"id": "M3", "tier": "E3", "holdout": false},
    {"id": "M4", "tier": "E3", "holdout": true},
    {"id": "M5", "tier": "E3", "holdout": false},
    {"id": "M6", "tier": "E3", "holdout": false},
    {"id": "M7", "tier": "E3", "holdout": false},
    {"id": "M8", "tier": "E3", "holdout": true},
    {"id": "M9", "tier": "E3", "holdout": true},
    {"id": "M10", "tier": "E3", "holdout": false},
    {"id": "M11", "tier": "E3", "holdout": true},
    {"id": "M12", "tier": "E3", "holdout": false},
    {"id": "N1", "tier": "E4", "holdout": false},
    {"id": "N2", "tier": "E4", "holdout": false},
    {"id": "N3", "tier": "E4", "holdout": false},
    {"id": "N4", "tier": "E4", "holdout": false},
    {"id": "N5", "tier": "E4", "holdout": false},
    {"id": "N6", "tier": "E4", "holdout": false},
    {"id": "N7", "tier": "E4", "holdout": false},
    {"id": "N8", "tier": "E4", "holdout": false},
    {"id": "N9", "tier": "E4", "holdout": false},
    {"id": "N10", "tier": "E4", "holdout": false},
  ],
  windows: [
    {"id": "S6", "tier": "E3", "holdout": false},
    {"id": "S7", "tier": "E4", "holdout": false},
    {"id": "S8", "tier": "E4", "holdout": false},
    {"id": "S11", "tier": "E3", "holdout": true},
    {"id": "S12", "tier": "E3", "holdout": false},
    {"id": "N1", "tier": "E4", "holdout": false},
    {"id": "N2", "tier": "E4", "holdout": false},
    {"id": "N4", "tier": "E4", "holdout": false},
    {"id": "N5", "tier": "E4", "holdout": false},
    {"id": "N6", "tier": "E4", "holdout": false},
    {"id": "N7", "tier": "E4", "holdout": false},
    {"id": "N8", "tier": "E4", "holdout": false},
    {"id": "N9", "tier": "E4", "holdout": false},
    {"id": "N10", "tier": "E4", "holdout": false},
    {"id": "W1", "tier": "E3", "holdout": false},
    {"id": "W2", "tier": "E3", "holdout": true},
    {"id": "W3", "tier": "E3", "holdout": true},
    {"id": "W4", "tier": "E3", "holdout": false},
    {"id": "W5", "tier": "E3", "holdout": false},
    {"id": "W6", "tier": "E3", "holdout": false},
    {"id": "W7", "tier": "E3", "holdout": false},
    {"id": "W8", "tier": "E3", "holdout": true},
    {"id": "W9", "tier": "E3", "holdout": true},
    {"id": "W10", "tier": "E4", "holdout": false},
  ],
};
function stage(variant) {
  const work = path.join(tmp, variant);
  for (const dir of ["runners", "lib", "suites"]) fs.mkdirSync(path.join(work, dir), { recursive: true });
  for (const file of ["lib/env.mjs", "lib/harness_lib.mjs", "lib/stats.mjs", "lib/taxonomy.mjs",
      "runners/run_3os.mjs", "runners/run_small_model.mjs", "runners/summarize_3os.mjs"]) {
    const source = bench + "/" + file;
    const code = variant === "before"
      ? execFileSync("git", ["show", base + ":" + source])
      : fs.readFileSync(source);
    fs.writeFileSync(path.join(work, file), code);
  }
  fs.renameSync(path.join(work,"lib","harness_lib.mjs"), path.join(work,"lib","original_harness.mjs"));
  for (const [name, code] of Object.entries(doubles)) fs.writeFileSync(path.join(work, name), code);
  for (const platform of platforms) {
    fs.writeFileSync(path.join(work,"suites",platform+".json"), JSON.stringify(fixtures[platform]));
  }
  return work;
}
function run(work, variant, data) {
  const output = path.join(work, "reports-out", data.id);
  const env = { HOME: tmp, USERPROFILE: tmp, LINGER_TOOLS_DIR: work, LINGER_EVAL_OUT_DIR: output,
    OFFLINE_MISS: data.miss ?? "", OFFLINE_LATE_ERROR: data.late ? other : "",
    OFFLINE_NO_REPORT: data.missing ? other : "" };
  for (const key of ["PATH","SystemRoot","WINDIR","TEMP","TMP","TMPDIR"]) {
    if (process.env[key]) env[key] = process.env[key];
  }
  const args = ["--runtime", "small-model", "--no-live-cua", "--rounds", String(data.rounds),
    "--suites", "ALL", "--split", data.split ?? "all", "--model", "offline-synthetic",
    "--m5-host", "offline", "--win-host", "offline", "--linux-host", "offline"];
  if (data.parallel) args.push("--parallel");
  if (data.dry) args.push("--dry-run");
  const execute = (bin, flags) => {
    const res = spawnSync(process.execPath, [path.join(work,"runners",bin), ...flags],
      {cwd: work, env, encoding: "utf8", timeout: 30000, maxBuffer: 4000000});
    if (res.error) throw res.error;
    assert.equal(res.stderr, "", bin + " " + res.stderr);
    return res;
  };
  const child = execute("run_3os.mjs",args);
  const reports = path.join(output,"reports");
  const dirs = fs.readdirSync(reports);
  assert.equal(dirs.length,1);
  const dir = path.join(reports,dirs[0]);
  const card = json(path.join(dir,"3os-scorecard.json"));
  const md = fs.readFileSync(path.join(dir, "3os-scorecard.md"), "utf8");
  const available = platforms.filter(p => !data.missing || p !== other);
  const files = available.map(p => path.join(dir,p+"-small-model.json"));
  const legs = files.map(json);
  const failed = legs.filter(r=>r.gate?.passed === false).map(r=>r.meta.platform).sort();
  assert.deepEqual(failed, data.failed, data.id);
  assert.equal(card.rows.length,3);
  assert.deepEqual(card.rows.map(r=>r.platform).sort(), [...platforms].sort());
  const misses = legs.flatMap(r=>(r.trials??[]).filter(t=>!t.strictPass)
    .map(t=>r.meta.platform+":"+t.caseId+"-r"+t.round));
  assert.deepEqual(misses,data.miss?[data.miss]:[]);
  const pooled = data.dry ? null : evaluateV5Gates(legs.flatMap(r=>r.caseStats),{mode:"small"});
  assert.equal(pooled?.passed ?? null, data.pooled, data.id);
  const exit = failed.length > 0 || data.late || data.missing || data.pooled === false ? 1 : 0;
  assert.equal(child.status,exit,data.id);
  const score = data.dry ? null : variant === "before" ? data.pooled && !data.missing : exit === 0;
  assert.equal(card.gate?.passed ?? null, score, data.id);
  assert.ok(md.includes(score === null ? "DRY-RUN VALIDATED" : score ? "GO (PASS)" : "NO-GO (FAIL)"));
  assert.ok(child.stdout.endsWith(md), "stdout differs from the written scorecard");
  if (score === false) assert.ok(!md.includes("GO (PASS)"));
  if (!data.dry) {
    for (const k of ["dev","holdout","e4"]) assert.deepEqual(card.gate[k], pooled[k]);
    if (variant === "after") {
      const reported = card.rows.filter(r=>r.runnerFailed).map(r=>r.platform).sort();
      assert.deepEqual(reported, data.late ? [other] : data.failed);
      for (const p of reported) {
        assert.ok(card.gate.reasons.some(s=>s.includes(p+":small-model")));
        assert.equal(card.rows.find(r=>r.platform===p).status,"RUNNER_FAILED");
        assert.ok(md.split("\n").some(line=>line.includes("`"+p+"`")&&line.includes("RUNNER_FAILED")));
      }
      if (data.id === "win-dev") assert.match(md, /windows:small-model.*Wilson/);
      if (data.missing) assert.match(md, /Blocked leg/);
    }
  }
  // A separate, manual rescore receives reports only, not the original runner exits.
  const flat = path.join(output,"standalone.json");
  const manual = execute("summarize_3os.mjs", ["--gate-mode","small","--json",flat,
    ...files.flatMap((f,i)=>["--input",available[i]+":small-model:"+f])]);
  assert.equal(manual.status, data.pooled === false ? 1 : 0);
  assert.equal(json(flat).gate?.passed ?? null, data.pooled);
  const vals = Object.fromEntries(legs.map(r=>[r.meta.platform,{
    passed:r.gate?.passed??null, dev:r.gate?.dev?.wilson95.lower??null,
    holdout:r.gate?.holdout.passAt1??null, reasons:r.gate?.reasons??[],
  }]));
  const line = {id:data.id,variant,exit:child.status,standaloneExit:manual.status,pooled:data.pooled,
    scorecard:score,dev:pooled?[pooled.dev.passed,pooled.dev.rounds,pooled.dev.wilson95.lower]:null,
    failed,legs:vals,blockers:card.gate?.reasons??[]};
  console.log([data.id.padEnd(17),variant.padEnd(7),"run="+child.status,
    "summary="+(score===null?"dry":score?"GO":"NO-GO"),"standalone="+manual.status].join("  "));
  return line;
}
try {
  for (const variant of variants) {
    const work = stage(variant);
    for (const data of checks) results.push(run(work, variant, data));
  }
  if (variants.length === 2) {
    for (const a of results.filter(x=>x.variant==="after")) {
      const b = results.find(x=>x.id===a.id && x.variant==="before");
      for (const k of ["exit","standaloneExit","dev","legs","pooled"]) assert.deepEqual(a[k],b[k]);
    }
    const mismatches = (v) => results.filter(x => x.variant===v && x.scorecard!==null &&
      x.scorecard !== (x.exit===0)).map(x=>x.id);
    assert.deepEqual(mismatches("before"), ["win-dev","linux-dev","default-perfect","parallel","holdout-fail","late-error"]);
    assert.deepEqual(mismatches("after"), []);
    console.log("Run/scorecard mismatches (dry run excluded):",mismatches("before").length,"->",mismatches("after").length);
  }
  console.log(results.length+" orchestrated runs and "+results.length+" standalone rescoring checks passed.");
} finally {
  fs.rmSync(tmp,{recursive:true,force:true});
}
