import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import { fields, valid } from "./inspect-workers-builds.mjs";
import declaration from "./workers-builds.json" with { type: "json" };

function complete(page, count) {
  if (page === undefined) return true;
  if (!page || typeof page !== "object" || Array.isArray(page)) return false;
  return (
    (page.page === undefined || page.page === 1) &&
    (page.total_pages === undefined || page.total_pages === 1) &&
    (page.count === undefined || page.count === count) &&
    (page.total_count === undefined || page.total_count === count) &&
    (page.total_pages === 1 ||
      page.total_count === count ||
      (Number.isInteger(page.per_page) && page.per_page > count))
  );
}

export function pushBaseline(env, cwd) {
  const before = env.BUILDS_BEFORE_SHA;
  const after = env.GITHUB_SHA;
  if (
    ![before, after].every(
      (sha) =>
        typeof sha === "string" &&
        /^[0-9a-f]{40}$/.test(sha) &&
        !/^0+$/.test(sha),
    ) ||
    before === after
  )
    throw new Error();
  const git = (...args) =>
    execFileSync("git", args, {
      cwd,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    });
  if (git("rev-parse", "HEAD").trim() !== after) throw new Error();
  git("merge-base", "--is-ancestor", before, after);
  const path = "infra/workers-builds/workers-builds.json";
  const previous = JSON.parse(git("show", `${before}:${path}`));
  // The original offline plan was never an applied baseline.
  if (previous?.enabled === false)
    return { repository: previous.repository, expected: null };
  return previous;
}

const unknown = (reason) => ({
  code: 2,
  message: `indeterminate: ${reason}`,
});
const httpError = (status) =>
  unknown(
    Number.isInteger(status) && status >= 100 && status <= 599
      ? `HTTP ${status}`
      : "invalid response",
  );
const previewFields = { ...fields, previews_enabled: "boolean" };

async function readPreviews(request, account, token, tag) {
  const response = await request(
    `https://api.cloudflare.com/client/v4/accounts/${account}/builds/workers/${tag}`,
    {
      method: "GET",
      headers: { Authorization: `Bearer ${token}` },
      redirect: "error",
      signal: AbortSignal.timeout(20000),
    },
  );
  if (response.status !== 200) return httpError(response.status);
  const { success, errors, result } = await response.json();
  const repo = result?.git_repository;
  if (
    success !== true ||
    (errors !== undefined && (!Array.isArray(errors) || errors.length)) ||
    typeof result?.previews_enabled !== "boolean" ||
    (result.script_tag !== undefined && result.script_tag !== tag) ||
    repo?.provider_type !== "github" ||
    repo.deleted_on != null ||
    `${repo.provider_account_name}/${repo.repo_name}` !== declaration.repository
  )
    return unknown("invalid Worker preview settings or repository");
  return result.previews_enabled;
}

export function validDeclaration(config, schema = previewFields) {
  return (
    config?.repository === "ttokutake/supermarket-flyers" &&
    Object.keys(config).length === 2 &&
    (config.expected === null ||
      (!!config.expected &&
        Object.keys(config.expected).length === Object.keys(schema).length &&
        Object.entries(schema).every(([key, type]) =>
          valid(config.expected[key], type),
        )))
  );
}

export async function check(
  env,
  request = fetch,
  apply = false,
  loadBaseline = pushBaseline,
  config = declaration,
  proposal,
  { plan = false, verifyId } = {},
) {
  if (!validDeclaration(config) || !config.expected)
    return unknown("missing or invalid declaration");
  if (
    proposal !== undefined &&
    (apply || plan || !validDeclaration(proposal) || !proposal.expected)
  )
    return unknown("invalid proposal");
  const {
    CLOUDFLARE_ACCOUNT_ID: account,
    CLOUDFLARE_WORKER_TAG: tag,
    CLOUDFLARE_API_TOKEN: token,
  } = env;
  if (
    ![account, tag].every(
      (id) => typeof id === "string" && /^[a-f0-9]{32}$/.test(id),
    ) ||
    !token
  )
    return unknown("invalid input");
  if (
    apply &&
    (env.BUILDS_EVENT_NAME !== "push" ||
      env.BUILDS_REF_PROTECTED !== "true" ||
      env.BUILDS_JOB !== "apply" ||
      env.BUILDS_WORKFLOW_REF !==
        "ttokutake/supermarket-flyers/.github/workflows/builds-apply.yml@refs/heads/main" ||
      env.BUILDS_REF !== "refs/heads/main")
  )
    return unknown("untrusted apply context");
  try {
    const baseline = apply || plan ? loadBaseline(env) : null;
    const enrolling =
      plan &&
      !apply &&
      validDeclaration(baseline, fields) &&
      baseline.expected &&
      isDeepStrictEqual(config.expected, {
        ...baseline.expected,
        previews_enabled: false,
      });
    if (
      (apply || plan) &&
      !enrolling &&
      (!validDeclaration(baseline) || !baseline.expected)
    )
      return unknown("invalid baseline");
    const response = await request(
      `https://api.cloudflare.com/client/v4/accounts/${account}/builds/workers/${tag}/triggers`,
      {
        headers: { Authorization: `Bearer ${token}` },
        redirect: "error",
        signal: AbortSignal.timeout(20000),
      },
    );
    if (response.status !== 200) return httpError(response.status);
    const {
      success,
      errors: readErrors,
      result,
      result_info,
    } = await response.json();
    if (
      success !== true ||
      (readErrors !== undefined &&
        (!Array.isArray(readErrors) || readErrors.length)) ||
      !Array.isArray(result) ||
      !complete(result_info, result.length)
    )
      return unknown("invalid response or configuration");
    const matches = result.filter((row) => {
      const repo = row.repo_connection;
      return (
        row.deleted_on == null &&
        row.external_script_id === tag &&
        row.trigger_name === tag &&
        repo?.deleted_on == null &&
        repo?.provider_type === "github" &&
        `${repo.provider_account_name}/${repo.repo_name}` === config.repository
      );
    });
    if (matches.length !== 1) return unknown("target mismatch");
    const id = matches[0].trigger_uuid;
    if (verifyId && id !== verifyId) return unknown("trigger changed");
    const actual = {};
    const drift = [];
    for (const [field, type] of Object.entries(previewFields)) {
      const expected = config.expected[field];
      const value =
        field === "previews_enabled"
          ? await readPreviews(request, account, token, tag)
          : matches[0][field];
      if (field === "previews_enabled" && typeof value !== "boolean")
        return value;
      actual[field] = value;
      if (!valid(expected, type) || !valid(value, type))
        return unknown("invalid response or configuration");
      if (
        !isDeepStrictEqual(expected, value) &&
        (field === "previews_enabled" ||
          proposal === undefined ||
          !isDeepStrictEqual(proposal.expected[field], value))
      ) {
        if (
          (apply || plan) &&
          !isDeepStrictEqual(baseline.expected[field], value)
        )
          return unknown("unexpected drift");
        drift.push(field);
      }
    }
    if (enrolling && drift.length)
      return unknown("initial registration must match live settings");
    if (apply && drift.length) {
      if (
        typeof id !== "string" ||
        !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)
      )
        return unknown("invalid response or configuration");
      const triggerPatch = Object.fromEntries(
        drift
          .filter((key) => Object.hasOwn(fields, key))
          .map((key) => [key, config.expected[key]]),
      );
      const patches = [];
      if (Object.keys(triggerPatch).length)
        patches.push([`builds/triggers/${id}`, triggerPatch]);
      if (drift.includes("previews_enabled"))
        patches.push([
          `builds/workers/${tag}`,
          {
            previews_enabled: config.expected.previews_enabled,
          },
        ]);

      // Verify both resources after each write. Stop on any partial or ambiguous result.
      const expected = { ...actual };
      for (const [path, patch] of patches) {
        const updated = await request(
          `https://api.cloudflare.com/client/v4/accounts/${account}/${path}`,
          {
            method: "PATCH",
            redirect: "error",
            signal: AbortSignal.timeout(20000),
            headers: {
              Authorization: `Bearer ${token}`,
              "Content-Type": "application/json",
            },
            body: JSON.stringify(patch),
          },
        );
        if (updated.status !== 200) return httpError(updated.status);
        const { success, errors } = await updated.json();
        if (
          success !== true ||
          (errors !== undefined && (!Array.isArray(errors) || errors.length))
        )
          return unknown("invalid response or configuration");
        Object.assign(expected, patch);
        const verified = await check(
          env,
          request,
          false,
          undefined,
          { repository: config.repository, expected },
          undefined,
          { verifyId: id },
        );
        if (verified.code !== 0) return verified;
      }
      return { code: 0, message: `applied and verified: ${drift.join(", ")}` };
    }
    return drift.length
      ? { code: 1, message: `drift: ${drift.join(", ")}` }
      : {
          code: 0,
          message:
            proposal === undefined
              ? `match: 9 fields; previews_enabled=${actual.previews_enabled}`
              : `no undeclared drift: 9 fields; previews_enabled=${actual.previews_enabled}`,
        };
  } catch (error) {
    if (error?.name === "TimeoutError") return unknown("timeout");
    if (error instanceof SyntaxError) return unknown("invalid JSON");
    return unknown("request or response error");
  }
}

async function cli(args) {
  if (args.length === 0 || (args.length === 1 && args[0] === "--apply"))
    return check(process.env, fetch, args[0] === "--apply");
  if (args.length === 1 && args[0] === "--plan") {
    return check(
      process.env,
      fetch,
      false,
      pushBaseline,
      declaration,
      undefined,
      { plan: true },
    );
  }
  if (args.length === 2 && args[0] === "--proposal") {
    try {
      const proposal = JSON.parse(readFileSync(args[1], "utf8"));
      return check(process.env, fetch, false, undefined, declaration, proposal);
    } catch {
      return { code: 2, message: "indeterminate: proposal unreadable" };
    }
  }
  return { code: 2, message: "invalid arguments" };
}

if (import.meta.main) {
  const { code, message } = await cli(process.argv.slice(2));
  console.log(message);
  process.exitCode = code;
}
