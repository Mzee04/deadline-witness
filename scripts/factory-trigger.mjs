#!/usr/bin/env node
/**
 * DeadlineWitness factory trigger.
 *
 * Polls this repository for open issues labeled ready-for-agent, reads
 * AGENTS.md and the issue body, uses a branch for the work, runs
 * `npm run verify`, opens a pull request that says `Closes #<n>`, waits
 * for a Qodo review, and stops for a human to decide whether to merge.
 *
 * It does not merge. If a Qodo review still has valid High or Medium
 * findings after MAX_RETRIES fix rounds, it stops and reports the blocker.
 *
 * Usage:
 *   node scripts/factory-trigger.mjs poll
 *   node scripts/factory-trigger.mjs watch [--interval 15] [--once]
 *   node scripts/factory-trigger.mjs run [--issue N] [--branch NAME]
 *   node scripts/factory-trigger.mjs watch-pr --pr N
 *
 * Environment:
 *   FACTORY_REPO          default Mzee04/deadline-witness
 *   FACTORY_LABEL         default ready-for-agent
 *   FACTORY_MAX_RETRIES   default 2
 *   FACTORY_INTERVAL      default 15 (seconds, watch mode)
 *   FACTORY_STATE_DIR     default .factory (gitignored)
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

export const MAX_RETRIES = Number.parseInt(process.env.FACTORY_MAX_RETRIES || "2", 10);
export const LABEL = process.env.FACTORY_LABEL || "ready-for-agent";
const REPO = process.env.FACTORY_REPO || "Mzee04/deadline-witness";
const INTERVAL = Number.parseInt(process.env.FACTORY_INTERVAL || "15", 10);
const STATE_DIR = resolve(process.env.FACTORY_STATE_DIR || ".factory");

function log(message) {
  const when = new Date().toISOString();
  console.log(`[factory ${when}] ${message}`);
}

function run(cmd, args, options = {}) {
  const result = spawnSync(cmd, args, {
    encoding: "utf8",
    stdio: options.stdio ?? ["ignore", "pipe", "pipe"],
    cwd: options.cwd,
  });
  if (result.status !== 0 && !options.allowFail) {
    const err = (result.stderr || result.stdout || "").trim();
    throw new Error(`${cmd} ${args.join(" ")} failed (${result.status}): ${err}`);
  }
  return (result.stdout || "").trim();
}

function gh(args, options = {}) {
  return run("gh", args, options);
}

function parseArgs(argv) {
  const args = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--once") args.once = true;
    else if (a.startsWith("--") && i + 1 < argv.length && !argv[i + 1].startsWith("--")) {
      args[a.slice(2)] = argv[++i];
    } else if (a.startsWith("--")) {
      args[a.slice(2)] = true;
    } else {
      args._.push(a);
    }
  }
  return args;
}

function statePath(name) {
  mkdirSync(STATE_DIR, { recursive: true });
  return resolve(STATE_DIR, name);
}

function readState(name, fallback) {
  const file = statePath(name);
  if (!existsSync(file)) return fallback;
  return JSON.parse(readFileSync(file, "utf8"));
}

function writeState(name, value) {
  writeFileSync(statePath(name), `${JSON.stringify(value, null, 2)}\n`);
}

function listReadyIssues() {
  const raw = gh([
    "issue",
    "list",
    "--repo",
    REPO,
    "--state",
    "open",
    "--label",
    LABEL,
    "--json",
    "number,title,url,labels,createdAt,updatedAt,body",
  ]);
  return JSON.parse(raw || "[]");
}

function readProjectRules() {
  return readFileSync(new URL("../AGENTS.md", import.meta.url), "utf8");
}

function branchNameFromTitle(title, fallbackNumber) {
  const match = title.match(/DW-(\d+)/i);
  const slug = title
    .toLowerCase()
    .replace(/dw-\d+:\s*/i, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 40);
  if (match) return `feat/dw-${match[1]}-${slug || "ticket"}`;
  return `feat/issue-${fallbackNumber}-${slug || "ticket"}`;
}

function existingPrForIssue(number, branch) {
  const raw = gh([
    "pr",
    "list",
    "--repo",
    REPO,
    "--state",
    "open",
    "--search",
    `${number} in:body`,
    "--json",
    "number,title,url,headRefName,headRefOid,body,headRepositoryOwner",
  ]);
  const prs = JSON.parse(raw || "[]");
  const [owner] = REPO.split("/");
  return (
    prs.find((pr) => {
      const closes = new RegExp(`Closes #${number}\\b`).test(pr.body || "");
      const sameBranch = pr.headRefName === branch;
      const sameRepo = !pr.headRepositoryOwner || pr.headRepositoryOwner.login === owner;
      return closes && sameBranch && sameRepo;
    }) || null
  );
}

function foreignPrForIssue(number, branch) {
  const raw = gh([
    "pr",
    "list",
    "--repo",
    REPO,
    "--state",
    "open",
    "--search",
    `${number} in:body`,
    "--json",
    "number,title,url,headRefName,body",
  ]);
  const prs = JSON.parse(raw || "[]");
  return prs.find((pr) => new RegExp(`Closes #${number}\\b`).test(pr.body || "") && pr.headRefName !== branch) || null;
}

function prHead(prNumber) {
  return JSON.parse(gh(["pr", "view", String(prNumber), "--repo", REPO, "--json", "headRefOid,url,number,headRefName"]));
}

function reviewCoversHead(body, headOid) {
  if (!headOid) return false;
  return body.includes(headOid) || body.includes(headOid.slice(0, 7));
}

function ensureBranch(branch) {
  const current = run("git", ["rev-parse", "--abbrev-ref", "HEAD"]);
  const local = run("git", ["branch", "--list", branch]);
  if (current === branch) return;
  if (local) {
    run("git", ["checkout", branch]);
    return;
  }
  const remote = run("git", ["ls-remote", "--heads", "origin", branch], { allowFail: true });
  if (remote) {
    run("git", ["checkout", "-b", branch, `origin/${branch}`]);
    return;
  }
  run("git", ["checkout", "main"]);
  run("git", ["pull", "--ff-only", "origin", "main"], { allowFail: true });
  run("git", ["checkout", "-b", branch]);
  log(`Created branch ${branch} from main`);
}

function branchHasWork(branch) {
  const ahead = run("git", ["rev-list", "--count", `main..${branch}`], { allowFail: true });
  const dirty = run("git", ["status", "--porcelain"]);
  return Number.parseInt(ahead || "0", 10) > 0 || dirty.length > 0;
}

function verify() {
  log("Running npm run verify");
  const result = spawnSync("npm", ["run", "verify"], { encoding: "utf8", stdio: "inherit" });
  if (result.status !== 0) {
    throw new Error(`npm run verify failed with status ${result.status}`);
  }
  log("npm run verify passed");
}

function openPr(issue, branch) {
  const current = run("git", ["rev-parse", "--abbrev-ref", "HEAD"]);
  if (current !== branch) run("git", ["checkout", branch]);
  run("git", ["push", "-u", "origin", branch]);
  const existing = existingPrForIssue(issue.number, branch);
  if (existing) {
    const head = run("git", ["rev-parse", "HEAD"]);
    log(`PR already open: ${existing.url} (pushed ${head.slice(0, 7)})`);
    return { ...existing, number: existing.number, url: existing.url, headRefName: branch, headRefOid: head };
  }
  const foreign = foreignPrForIssue(issue.number, branch);
  if (foreign) {
    throw new Error(
      `Issue #${issue.number} already has open PR ${foreign.url} on branch ${foreign.headRefName}, not ${branch}. The factory will not reuse it.`,
    );
  }
  const body = [
    issue.body || "",
    "",
    `Closes #${issue.number}`,
    "",
    "Opened by the factory trigger after `npm run verify` passed. This pull request is left open so a human can decide whether to merge, after Qodo review.",
  ].join("\n");
  const url = gh([
    "pr",
    "create",
    "--repo",
    REPO,
    "--base",
    "main",
    "--head",
    branch,
    "--title",
    issue.title,
    "--body",
    body,
  ]);
  log(`Opened ${url}`);
  return { url, number: Number(url.trim().split("/").pop()), headRefName: branch };
}

function qodoReviews(prNumber) {
  const raw = gh(["api", "--paginate", `repos/${REPO}/issues/${prNumber}/comments`]);
  const comments = JSON.parse(raw || "[]");
  return comments
    .filter((c) => (c.user || {}).login === "qodo-code-review[bot]")
    .map((c) => ({
      id: c.id,
      url: c.html_url,
      createdAt: c.created_at,
      updatedAt: c.updated_at,
      busy: /Qodo is busy working/.test(c.body || "") && !/Code Review by Qodo/.test(c.body || ""),
      complete: /Code Review by Qodo/.test(c.body || ""),
      body: c.body || "",
    }));
}

export function summarizeFindings(body) {
  const resolvedAt = body.search(/Resolved findings/i);
  const active = resolvedAt === -1 ? body : body.slice(0, resolvedAt);
  const high = /badge\/High-/.test(active) || /alt="Action required"/.test(active);
  const medium = /badge\/Medium-/.test(active) || /alt="Remediation recommended"/.test(active);
  const low = /badge\/Low-/.test(active) || /alt="Informational"/.test(active);
  return { high, medium, low, resolved: resolvedAt !== -1, blocking: high || medium };
}

function latestCompleteReviewForHead(prNumber, headOid) {
  const reviews = qodoReviews(prNumber).filter((r) => r.complete && reviewCoversHead(r.body, headOid));
  reviews.sort((a, b) => a.updatedAt.localeCompare(b.updatedAt));
  return reviews.at(-1) || null;
}

function sleep(ms) {
  return new Promise((resolvePromise) => setTimeout(resolvePromise, ms));
}

async function watchPr(prNumber, { timeoutSec = 600, headOid } = {}) {
  const deadline = Date.now() + timeoutSec * 1000;
  let expected = headOid;
  log(`Watching PR #${prNumber} for a complete Qodo review of the current head`);
  while (Date.now() < deadline) {
    const pr = prHead(prNumber);
    expected = pr.headRefOid || expected;
    const reviews = qodoReviews(prNumber);
    const busy = reviews.some((r) => r.busy);
    const complete = latestCompleteReviewForHead(prNumber, expected);
    if (complete && !busy && reviewCoversHead(complete.body, expected)) {
      const findings = summarizeFindings(complete.body);
      log(
        `Qodo review ready: ${complete.url} head=${expected.slice(0, 7)} high=${findings.high} medium=${findings.medium} low=${findings.low}`,
      );
      return { review: complete, findings, headOid: expected, pr };
    }
    await sleep(INTERVAL * 1000);
  }
  throw new Error(`Timed out waiting for Qodo review of PR #${prNumber} head ${expected || ""}`);
}

async function runIssue(issue, { branch: requestedBranch } = {}) {
  const agents = readProjectRules();
  const branch = requestedBranch || branchNameFromTitle(issue.title, issue.number);
  const key = `issue-${issue.number}.json`;
  const prior = readState(key, { retries: 0 });
  log(`Starting work on issue #${issue.number} (${issue.title})`);
  log(`Rules: AGENTS.md has ${agents.split("\n").length} lines; quality gate and Rule 5 apply`);
  writeState(key, {
    ...prior,
    issue: { number: issue.number, title: issue.title, url: issue.url },
    branch,
    startedAt: prior.startedAt || new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  });

  ensureBranch(branch);
  writeState("current.json", {
    issue: issue.number,
    title: issue.title,
    url: issue.url,
    branch,
    body: issue.body,
    agentsExcerpt: agents.slice(0, 2000),
    retries: prior.retries || 0,
    maxRetries: MAX_RETRIES,
    at: new Date().toISOString(),
  });

  if (!branchHasWork(branch)) {
    log(
      `No implementation on ${branch} yet. Factory agent should implement the ticket, then re-run: node scripts/factory-trigger.mjs run --issue ${issue.number} --branch ${branch}`,
    );
    writeState(key, { ...readState(key, {}), status: "waiting_for_implementation" });
    return { status: "waiting_for_implementation", issue, branch, exitCode: 10 };
  }

  verify();

  const status = run("git", ["status", "--porcelain"]);
  if (status) {
    log("Uncommitted implementation is present. Commit it before opening the PR, then re-run.");
    return { status: "uncommitted_work", issue, branch, exitCode: 11 };
  }

  const pr = openPr(issue, branch);
  const prNumber = pr.number || Number(String(pr.url).split("/").pop());
  const watched = await watchPr(prNumber, { headOid: pr.headRefOid });
  let retries = prior.retries || 0;
  if (watched.findings.blocking) {
    if (prior.blockedHead === watched.headOid) {
      log(
        `Blocking findings remain on the same head ${watched.headOid.slice(0, 7)}. Retry count stays ${retries} of ${MAX_RETRIES}.`,
      );
      writeState(key, {
        ...readState(key, {}),
        status: "findings_open",
        pr: pr.url,
        review: watched.review.url,
        blockedHead: watched.headOid,
        retries,
      });
      return { status: "fix_findings", issue, branch, pr, review: watched, retries, exitCode: 20 };
    }
    if (prior.blockedHead) retries += 1;
    writeState(key, {
      ...readState(key, {}),
      retries,
      status: "findings_open",
      pr: pr.url,
      review: watched.review.url,
      blockedHead: watched.headOid,
    });
    if (retries >= MAX_RETRIES) {
      log(`Still have blocking findings after ${MAX_RETRIES} fix rounds. Stopping for a human.`);
      return { status: "blocked", issue, branch, pr, review: watched, retries, exitCode: 21 };
    }
    log(
      `Blocking Qodo findings remain on ${watched.headOid.slice(0, 7)}. Fix confirmed issues, then re-run (fix rounds used: ${retries} of ${MAX_RETRIES}).`,
    );
    return { status: "fix_findings", issue, branch, pr, review: watched, retries, exitCode: 20 };
  }

  writeState(key, { ...readState(key, {}), status: "waiting_for_human_merge", pr: pr.url, review: watched.review.url, retries });
  log(`Checks passed and Qodo review has no High or Medium findings. Stopping for a human to decide whether to merge ${pr.url}`);
  return { status: "waiting_for_human_merge", issue, branch, pr, review: watched, exitCode: 0 };
}

function pickReadyIssue(issues, requested) {
  if (requested) {
    const match = issues.find((i) => String(i.number) === String(requested));
    if (match) return match;
    const raw = gh(
      ["issue", "view", String(requested), "--repo", REPO, "--json", "number,title,url,labels,body,state"],
      { allowFail: true },
    );
    if (!raw) return null;
    const issue = JSON.parse(raw);
    const labels = (issue.labels || []).map((l) => l.name || l);
    if (issue.state && String(issue.state).toUpperCase() !== "OPEN") return null;
    if (!labels.includes(LABEL)) return null;
    return issue;
  }
  return issues[0] || null;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const command = args._[0] || "poll";

  if (command === "poll") {
    const issues = listReadyIssues();
    if (issues.length === 0) {
      log(`No open issues with label ${LABEL}`);
      return;
    }
    for (const issue of issues) {
      log(`Ready: #${issue.number} ${issue.title} ${issue.url}`);
    }
    return;
  }

  if (command === "watch") {
    log(`Watching ${REPO} for label ${LABEL} every ${INTERVAL}s`);
    while (true) {
      const issues = listReadyIssues();
      if (issues.length) {
        for (const issue of issues) log(`Detected #${issue.number} ${issue.title} ${issue.url}`);
        writeState("detected.json", {
          at: new Date().toISOString(),
          issues: issues.map((i) => ({ number: i.number, title: i.title, url: i.url })),
        });
        if (args.once) {
          if (args.run) {
            const picked = pickReadyIssue(issues, args.issue);
            if (!picked) {
              log(args.issue ? `Requested issue #${args.issue} is not an open ${LABEL} issue.` : "No labeled issue to run");
              process.exitCode = 1;
              return;
            }
            const result = await runIssue(picked, { branch: args.branch });
            process.exitCode = result.exitCode || 0;
          }
          return;
        }
      } else {
        log("No labeled issues yet");
      }
      await sleep(INTERVAL * 1000);
    }
  }

  if (command === "run") {
    const issues = listReadyIssues();
    const picked = pickReadyIssue(issues, args.issue);
    if (!picked) {
      log(args.issue ? `Requested issue #${args.issue} is not an open ${LABEL} issue.` : "No labeled issue to run");
      process.exitCode = 1;
      return;
    }
    const result = await runIssue(picked, { branch: args.branch });
    process.exitCode = result.exitCode || 0;
    return;
  }

  if (command === "watch-pr") {
    if (!args.pr) throw new Error("watch-pr requires --pr N");
    const watched = await watchPr(Number(args.pr));
    console.log(JSON.stringify({ url: watched.review.url, findings: watched.findings, head: watched.headOid }, null, 2));
    process.exitCode = watched.findings.blocking ? 20 : 0;
    return;
  }

  console.error("Unknown command. Use poll, watch, run, or watch-pr.");
  process.exitCode = 1;
}

const invoked = process.argv[1] && resolve(process.argv[1]) === resolve(import.meta.filename || process.argv[1]);
if (invoked) {
  main().catch((err) => {
    console.error(err.message || err);
    process.exit(1);
  });
}
