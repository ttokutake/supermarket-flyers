import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { audit } from "./audit.mjs";
import { checked } from "./validation.mjs";
import { lookup } from "./worker.mjs";

// Only trusted main supplies the pin. Never read it from the declaration or environment.
const trustedPolicyPin =
  "f1d9419e8c306694a83fdb86eaa2afcf99a73396816546bb7ac27611e9082b5e";
const repo = "ttokutake/supermarket-flyers";
const host = "supermarket-flyers.tadatoshi-tokutake.workers.dev";
const hex = (v, n) =>
  typeof v === "string" && v.length === n && /^[a-f0-9]+$/.test(v);
const hours = (n) => Number.isInteger(n) && n >= 1 && n <= 744;

export function parseDeclaration(raw, previous = false) {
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
    // Only the first push after removal has these fields in its parent.
    ...(previous &&
      Object.hasOwn(d, "policy_hours") && {
        policy_hours: 730,
        email_aliases: ["owner", "partner"],
      }),
    google_idp_selector: d.google_idp_selector,
  };
  checked(
    hours(d.app_hours) &&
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

export function policySelector(account, policyId) {
  return createHash("sha256")
    .update(JSON.stringify(["access-policy-v1", account, policyId]))
    .digest("hex");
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
  policyPin,
  env,
  trustedRaw,
  proposedRaw,
  request = fetch,
  onFailure,
) {
  const progress = { stage: "CONTEXT" };
  try {
    checked(credentials(env));
    const trusted = parseDeclaration(trustedRaw, true);
    const proposed = parseDeclaration(proposedRaw);
    checked(
      trusted.google_idp_selector === proposed.google_idp_selector &&
        trusted.precedence === proposed.precedence,
    );
    checked(hex(policyPin, 64));
    const meta = await lookup(env, request, progress);
    checked(meta.host === host);
    progress.stage = "AUDIT_INPUT";
    await audit(
      { ...env, WORKER_PROOF: meta.proof },
      {
        ...proposed,
        hostname: host,
        worker_id: meta.tag,
        confirmPolicy: (id) =>
          policySelector(env.ACCESS_ACCOUNT_ID, id) === policyPin,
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

async function run() {
  const { GITHUB_EVENT_NAME, GITHUB_SHA, GITHUB_EVENT_PATH } = process.env;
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
  let trusted = current;
  if (mode === "main") {
    checked(GITHUB_EVENT_NAME === "push");
    const { before } = JSON.parse(readFileSync(GITHUB_EVENT_PATH, "utf8"));
    checked(hex(before, 40) && before !== GITHUB_SHA);
    git("merge-base", "--is-ancestor", before, GITHUB_SHA);
    trusted = git("show", `${before}:${path}`);
  } else {
    checked(
      mode === "audit" &&
        (GITHUB_EVENT_NAME === "schedule" ||
          GITHUB_EVENT_NAME === "workflow_dispatch"),
    );
  }
  const result = await checkAccess(
    trustedPolicyPin,
    process.env,
    trusted,
    current,
    fetch,
    (stage) => console.error(`Access check stopped at ${stage}`),
  );
  console.log("main", result.status);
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
