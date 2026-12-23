import { isDeepStrictEqual as equal } from "node:util";
import { knownWorkerShape } from "./application-payload.mjs";
import { checked } from "./preserve.mjs";
import { verified } from "./worker.mjs";

const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const hostname =
  /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;
const one = (values) =>
  Array.isArray(values) && values.length === 1 ? values[0] : undefined;
const text = (value, re) => typeof value === "string" && re.test(value);

function target(app, e, env) {
  const d = one(app.destinations);
  const uri = e.hostname + (e.path === "/" ? "" : e.path);
  if (app.domain !== undefined && app.domain !== uri) return false;
  if (
    app.self_hosted_domains !== undefined &&
    !equal(app.self_hosted_domains, [uri])
  )
    return false;
  // A worker binding alone doesn't establish the public hostname.
  return (
    (app.domain === uri ||
      equal(app.self_hosted_domains, [uri]) ||
      (app.domain === undefined &&
        app.self_hosted_domains === undefined &&
        verified(env, e))) &&
    (equal(d, { type: "worker", worker_id: e.worker_id }) ||
      equal(d, { type: "worker", worker_id: e.worker_id, uri }))
  );
}

function unrelated(app, e, account, workerIds) {
  if (
    app.type !== "self_hosted" ||
    !Array.isArray(app.destinations) ||
    !app.destinations.length ||
    !Array.isArray(app.policies) ||
    !app.policies.every(
      (p) =>
        text(p?.id, uuid) && p.id.toLowerCase() !== e.policy_id.toLowerCase(),
    )
  )
    return false;
  // Only an exact single-Worker binding is disjoint by ID alone.
  const dest = one(app.destinations);
  if (dest?.type === "worker") {
    const id = dest.worker_id;
    const link = one(app.policies);
    if (
      !text(id, /^[a-f0-9]{32}$/) ||
      workerIds.has(id) ||
      !equal(dest, { type: "worker", worker_id: id }) ||
      Object.hasOwn(app, "domain") ||
      Object.hasOwn(app, "self_hosted_domains") ||
      (app.uid !== undefined && app.uid !== app.id) ||
      !link ||
      (link.uid !== undefined && link.uid !== link.id) ||
      (link.account_id !== undefined && link.account_id !== account) ||
      (link.app_count !== undefined && link.app_count !== 1) ||
      !knownWorkerShape(app, link)
    )
      return false;
    workerIds.add(id);
    return true;
  }
  const separate = (uri) =>
    typeof uri === "string" &&
    hostname.test(uri.split("/")[0]) &&
    uri.split("/")[0] !== e.hostname;
  return (
    app.destinations.every((d) => d?.type === "public" && separate(d.uri)) &&
    (app.domain === undefined || separate(app.domain)) &&
    (app.self_hosted_domains === undefined ||
      app.self_hosted_domains.every(separate))
  );
}

function checkBinding(app, policy, e, env) {
  const binding = one(app.policies);
  checked(
    app.id === e.application_id &&
      app.name === e.app_name &&
      app.type === "self_hosted" &&
      target(app, e, env) &&
      equal(app.allowed_idps, [e.google_idp_id]) &&
      app.auto_redirect_to_identity === e.auto_redirect &&
      app.session_duration === e.session_duration &&
      (app.options_preflight_bypass === undefined ||
        app.options_preflight_bypass === false) &&
      binding?.id === e.policy_id &&
      binding.precedence === e.precedence &&
      [binding, policy].every((p) =>
        [
          "approval_required",
          "isolation_required",
          "purpose_justification_required",
        ].every((key) => p[key] === undefined || p[key] === false),
      ) &&
      [
        "decision",
        "name",
        "include",
        "require",
        "exclude",
        "reusable",
        "app_count",
      ].every((k) => !(k in binding) || equal(binding[k], policy[k])),
  );
}

export async function audit(env, input, request, progress = {}) {
  const { ACCESS_ACCOUNT_ID: account, CLOUDFLARE_API_TOKEN: token } = env;
  checked(
    input.path === "/" &&
      text(input.hostname, hostname) &&
      text(input.worker_id, /^[a-f0-9]{32}$/) &&
      typeof input.auto_redirect === "boolean" &&
      Number.isSafeInteger(input.precedence) &&
      input.precedence >= 0 &&
      verified(env, input) &&
      text(account, /^[a-f0-9]{32}$/) &&
      text(token, /^\S+$/) &&
      text(
        env.ACCESS_OWNER_EMAIL,
        /^[a-zA-Z0-9._+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/,
      ),
  );
  async function get(path) {
    const response = await request(
      `https://api.cloudflare.com/client/v4/accounts/${account}/access/${path}`,
      {
        method: "GET",
        redirect: "error",
        signal: AbortSignal.timeout(15000),
        headers: { Authorization: `Bearer ${token}` },
      },
    );
    if (response.status !== 200) {
      if (response.status === 401 || response.status === 403)
        progress.stage += "_DENIED";
      throw new Error();
    }
    const body = await response.json();
    if (body.success !== true || !equal(body.errors, []) || !body.result)
      throw new Error();
    return body;
  }
  progress.stage = "LIST_READ";
  const page = (n) => get(`apps?page=${n}&per_page=50`);
  const { result: apps, result_info: info = {} } = await page(1);
  progress.stage = "LIST_RESPONSE";
  checked(Array.isArray(apps) && apps.length > 0 && apps.length <= 50);
  function validPage(meta, number, count) {
    return (
      meta &&
      typeof meta === "object" &&
      !Array.isArray(meta) &&
      (meta.page === undefined || meta.page === number) &&
      (meta.total_pages === undefined || meta.total_pages === 1) &&
      (meta.count === undefined || meta.count === count) &&
      (meta.per_page === undefined || meta.per_page === 50) &&
      (meta.total_count === undefined || meta.total_count === apps.length)
    );
  }
  progress.stage = "LIST_PAGINATION";
  checked(validPage(info, 1, apps.length));
  // Without a total, a short first page alone cannot prove completeness.
  // Require an empty next page, with no contradictory metadata.
  if (info.total_count === undefined) {
    progress.stage = "LIST_NEXT_READ";
    checked(apps.length < 50);
    const { result: next, result_info: meta = {} } = await page(2);
    progress.stage = "LIST_NEXT_CONTENT";
    checked(Array.isArray(next) && next.length === 0);
    progress.stage = "LIST_NEXT_METADATA";
    checked(validPage(meta, 2, 0));
  }
  progress.stage = "LIST_IDS";
  checked(
    apps.every((a) => text(a?.id, uuid)) &&
      new Set(apps.map((a) => a.id.toLowerCase())).size === apps.length,
  );

  // Discover identifiers only within the verified Worker binding.
  progress.stage = "WORKER_BINDING";
  const listed = one(
    apps.filter((a) =>
      a.destinations?.some?.(
        (d) => d?.type === "worker" && d.worker_id === input.worker_id,
      ),
    ),
  );
  checked(listed);
  const expected = {
    hostname: input.hostname,
    path: input.path,
    worker_id: input.worker_id,
    precedence: input.precedence,
    auto_redirect: input.auto_redirect,
    google_idp_id: one(listed.allowed_idps),
    app_name: listed.name,
    application_id: listed.id,
    policy_id: one(listed.policies)?.id,
    session_duration: listed.session_duration,
  };
  progress.stage = "GOOGLE_IDP";
  const workerIds = new Set([expected.worker_id]);
  checked(
    text(expected.google_idp_id, uuid) &&
      input.confirmGoogleIdp(expected.google_idp_id),
  );
  progress.stage = "APP_SUMMARY";
  checked(
    text(expected.policy_id, uuid) &&
      text(expected.app_name, /^\S.{0,254}$/) &&
      text(expected.session_duration, /^(?:\d+(?:ms|s|m|h))+$/) &&
      target(listed, expected, env),
  );
  progress.stage = "OTHER_APPS";
  checked(
    apps.every(
      (a) =>
        a.id === expected.application_id ||
        unrelated(a, expected, account, workerIds),
    ),
  );
  progress.stage = "APP_READ";
  const { result: app } = await get(`apps/${expected.application_id}`);
  progress.stage = "APP_DETAILS";
  checked(
    app.id === expected.application_id &&
      one(app.policies)?.id === expected.policy_id &&
      target(app, expected, env),
  );
  progress.stage = "POLICY_READ";
  const { result: policy } = await get(`policies/${expected.policy_id}`);
  progress.stage = "POLICY_SCOPE";
  checked(
    policy.id === expected.policy_id &&
      text(policy.name, /^\S.{0,254}$/) &&
      policy.decision === "allow" &&
      policy.reusable === true &&
      policy.app_count === 1,
  );
  progress.stage = "POLICY_RULES";
  checked(
    input.acceptedIncludes(policy.include) &&
      equal(policy.require, [
        { login_method: { id: expected.google_idp_id } },
      ]) &&
      equal(policy.exclude, []),
  );
  progress.stage = "POLICY_BINDING";
  checkBinding(app, policy, expected, env);
  checkBinding(listed, policy, expected, env);
  return { policy, expected, listed, app };
}
