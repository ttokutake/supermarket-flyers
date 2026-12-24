import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { appendFileSync, readFileSync } from "node:fs";
import { isDeepStrictEqual as equal } from "node:util";
import { audit } from "./audit.mjs";
import { checked } from "./validation.mjs";
import { lookup } from "./worker.mjs";

const repo = "ttokutake/supermarket-flyers";
const host = "supermarket-flyers.tadatoshi-tokutake.workers.dev";
const hex = (v, n) =>
  typeof v === "string" && v.length === n && /^[a-f0-9]+$/.test(v);
const hours = (n) => Number.isInteger(n) && n >= 1 && n <= 744;

export function parseDeclaration(raw) {
  checked(typeof raw === "string" && raw.length <= 1024);
  const d = JSON.parse(raw);
  const canonical = {
    version: 1,
    worker: "supermarket-flyers",
    path: "/",
    admission: "google-email-allowlist",
    precedence: d.precedence,
    auto_redirect: true,
    app_hours: d.app_hours,
    policy_hours: d.policy_hours,
    email_aliases: ["owner", "partner"],
    google_idp_selector: d.google_idp_selector,
  };
  checked(
    hours(d.app_hours) &&
      hours(d.policy_hours) &&
      Number.isSafeInteger(d.precedence) &&
      d.precedence >= 0 &&
      hex(d.google_idp_selector, 64) &&
      raw.replaceAll("\r\n", "\n") ===
        `${JSON.stringify(canonical, null, 2)}\n`,
  );
  return d;
}

// Keep the selector namespace so the pinned Google IdP stays valid.
export function googleSelector(account, googleIdp) {
  return createHash("sha256")
    .update(
      JSON.stringify([
        "basketball-news/access/google-selector/v1",
        account,
        googleIdp,
      ]),
    )
    .digest("hex");
}

function memberCheck(raw) {
  const emails = JSON.parse(raw);
  checked(
    Array.isArray(emails) &&
      emails.length === 2 &&
      emails.every(
        (address) =>
          typeof address === "string" &&
          address.length <= 254 &&
          /^[a-zA-Z0-9._+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/.test(address),
      ) &&
      emails[0].toLowerCase() !== emails[1].toLowerCase(),
  );
  const [a, b] = emails.map((email) => ({ email: { email } }));
  return (rules) => equal(rules, [a, b]) || equal(rules, [b, a]);
}

async function checkLogin(request) {
  for (const path of [
    "/",
    "/listing/yaoko",
    "/listing/fuji",
    "/fuji-reader/pdf.min.mjs",
    "/fuji-reader/pdf.worker.min.mjs",
  ]) {
    const response = await request(`https://${host}${path}`, {
      method: "GET",
      redirect: "manual",
      cache: "no-store",
      signal: AbortSignal.timeout(8000),
    });
    await response.body?.cancel();
    const location = new URL(response.headers.get("location"));
    checked(
      [302, 303, 307, 308].includes(response.status) &&
        location.protocol === "https:" &&
        location.hostname.endsWith(".cloudflareaccess.com") &&
        location.pathname.startsWith("/cdn-cgi/access/login/"),
    );
  }
}

function credentials(env) {
  return (
    env.GITHUB_REPOSITORY === repo &&
    env.GITHUB_REPOSITORY_ID === "1505105855" &&
    env.GITHUB_REF === "refs/heads/main" &&
    env.GITHUB_REF_PROTECTED === "true" &&
    env.GITHUB_RUN_ATTEMPT === "1" &&
    /^[a-f0-9]{40}$/.test(env.GITHUB_SHA) &&
    /^[1-9]\d{0,19}$/.test(env.GITHUB_RUN_ID) &&
    /^[a-f0-9]{32}$/.test(env.ACCESS_ACCOUNT_ID) &&
    typeof env.CLOUDFLARE_API_TOKEN === "string" &&
    /^\S{24,512}$/.test(env.CLOUDFLARE_API_TOKEN)
  );
}

// Only fixed stage names may leave the audit. Never print API bodies or addresses.
export async function checkAccess(
  env,
  trustedRaw,
  proposedRaw,
  request = fetch,
  onFailure,
) {
  const progress = { stage: "CONTEXT" };
  try {
    checked(credentials(env));
    const trusted = parseDeclaration(trustedRaw);
    const proposed = parseDeclaration(proposedRaw);
    checked(
      trusted.google_idp_selector === proposed.google_idp_selector &&
        trusted.precedence === proposed.precedence,
    );
    const acceptedIncludes = memberCheck(env.ACCESS_ALLOWED_EMAILS_JSON);
    const meta = await lookup(env, request, progress);
    checked(meta.host === host);
    progress.stage = "AUDIT_INPUT";
    await audit(
      { ...env, WORKER_PROOF: meta.proof },
      {
        ...proposed,
        hostname: host,
        worker_id: meta.tag,
        acceptedIncludes,
        confirmGoogleIdp: (id) =>
          googleSelector(env.ACCESS_ACCOUNT_ID, id) ===
          trusted.google_idp_selector,
      },
      request,
      progress,
    );
    progress.stage = "PUBLIC_LOGIN";
    await checkLogin(request);
    return { status: "MATCH: DECLARED" };
  } catch {
    onFailure?.(progress.stage);
    return { status: "STOP: ACCESS_SCOPE_OR_SCHEMA" };
  }
}

// Only a fresh comparison against the individual PR can approve its SHA.
// Duration differences are the only drift the declaration alone can repair.
export async function review(env, current, proposal, request = fetch) {
  const heads = JSON.parse(env.HEADS);
  const daily = env.GITHUB_EVENT_NAME === "schedule";
  checked(
    credentials(env) && (daily || env.GITHUB_EVENT_NAME === "workflow_run"),
  );
  checked(
    Array.isArray(heads) &&
      heads.every((h) => hex(h, 40)) &&
      (daily || heads.length <= 1),
  );
  let main = "unchecked";
  const passed = [];
  if (daily) {
    let reason;
    const result = await checkAccess(
      env,
      current,
      current,
      request,
      (stage) => {
        reason = stage;
      },
    );
    main = result.status === "MATCH: DECLARED" ? "match" : reason;
    console.log("main", result.status, reason ?? "");
    if (!["match", "APP_DURATION", "POLICY_DURATION"].includes(main))
      return { main, passed };
  }
  for (const sha of heads) {
    const raw = proposal(sha);
    if (!raw) {
      console.error(sha, "STOP: MISSING_DECLARATION");
      continue;
    }
    const result = await checkAccess(env, current, raw, request, (stage) =>
      console.error(sha, "Access check stopped at", stage),
    );
    console.log(sha, result.status);
    if (result.status === "MATCH: DECLARED") passed.push(sha);
  }
  return { main, passed };
}

async function run() {
  const {
    GITHUB_EVENT_NAME,
    GITHUB_SHA,
    GITHUB_EVENT_PATH,
    RUNNER_TEMP,
    GITHUB_OUTPUT,
  } = process.env;
  const path = "infra/access/access.json";
  const git = (...args) =>
    execFileSync("git", args, {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    });
  checked(
    hex(GITHUB_SHA, 40) && git("rev-parse", "HEAD").trim() === GITHUB_SHA,
  );
  checked(process.argv.length === 3);
  const mode = process.argv[2];
  const current = readFileSync(path, "utf8");
  if (mode === "review") {
    const { main, passed } = await review(process.env, current, (sha) => {
      try {
        return readFileSync(`${RUNNER_TEMP}/${sha}.json`, "utf8");
      } catch {
        return null;
      }
    });
    appendFileSync(
      GITHUB_OUTPUT,
      `main=${main}\npassed=${JSON.stringify(passed)}\n`,
    );
    return;
  }
  checked(mode === "main" && GITHUB_EVENT_NAME === "push");
  const { before } = JSON.parse(readFileSync(GITHUB_EVENT_PATH, "utf8"));
  checked(hex(before, 40) && before !== GITHUB_SHA);
  git("merge-base", "--is-ancestor", before, GITHUB_SHA);
  const result = await checkAccess(
    process.env,
    git("show", `${before}:${path}`),
    current,
    fetch,
    (stage) => console.error(`Access check stopped at ${stage}`),
  );
  console.log(result.status);
  process.exitCode = result.status === "MATCH: DECLARED" ? 0 : 1;
}

if (import.meta.main) {
  try {
    await run();
  } catch {
    console.error("STOP: ACCESS_AUDIT_CONTEXT");
    process.exitCode = 1;
  }
}
