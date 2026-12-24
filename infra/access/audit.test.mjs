import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  checkAccess,
  googleSelector,
  parseDeclaration,
  review,
} from "./run-declaration.mjs";
import { lookup, verified } from "./worker.mjs";

const id = (n) => `00000000-0000-4000-8000-00000000000${n}`;

test("CI validates the checked-in Access declaration with the workflow parser", () => {
  const raw = readFileSync(new URL("./access.json", import.meta.url), "utf8");
  const declared = JSON.parse(raw);
  assert.deepEqual(parseDeclaration(raw), declared);
  const duplicateVersion = `{\n  "version": 1,${raw.slice(1)}`;
  assert.deepEqual(JSON.parse(duplicateVersion), declared);
  const edited = (patch) =>
    `${JSON.stringify({ ...declared, ...patch }, null, 2)}\n`;
  for (const text of [
    edited({ email_aliases: ["owner"] }),
    edited({ auto_redirect: false }),
    edited({ email_aliases: ["owner", "partner", "guest"] }),
    JSON.stringify(declared),
    duplicateVersion,
    edited({ google_idp_selector: "invalid" }),
    edited({ app_hours: 0 }),
    edited({ policy_hours: 745 }),
    edited({ extra: true }),
  ])
    assert.throws(() => parseDeclaration(text));
});

test("Google selector matches the basketball-news fixture for the same account and IdP", () => {
  assert.equal(
    googleSelector("a".repeat(32), id(3)),
    "64152f691957b11a1909ab6b382eb5264441023ed0c85255e8bec23281d24a39",
  );
});

const partnerEmail = "partner@example.test";
const ownerEmail = "demo@example.org";
const runContext = {
  GITHUB_RUN_ID: "123",
  GITHUB_RUN_ATTEMPT: "1",
  GITHUB_SHA: "c".repeat(40),
};
const metadata = {
  name: "supermarket-flyers",
  id: "b".repeat(32),
  subdomain: {
    enabled: true,
    url: "https://supermarket-flyers.demo.workers.dev",
  },
};
async function proof(result = metadata, status = 200) {
  const account = "a".repeat(32);
  let called = 0;
  const value = await lookup(
    {
      ...runContext,
      ACCESS_ACCOUNT_ID: account,
      CLOUDFLARE_API_TOKEN: "fake",
    },
    async (url, opts) => {
      called++;
      assert.equal(
        url,
        `https://api.cloudflare.com/client/v4/accounts/${account}/workers/workers/supermarket-flyers`,
      );
      assert.equal(opts.method, "GET");
      assert.equal(opts.redirect, "error");
      return { status, json: () => ({ success: true, errors: [], result }) };
    },
  );
  assert.equal(called, 1);
  assert.equal(value.tag, metadata.id);
  assert.match(value.proof, /^[a-f0-9]{64}$/);
  return value.proof;
}
test("proof is bound to account, Worker, root, hostname, run, SHA and time", async () => {
  const env = {
    ...runContext,
    ACCESS_ACCOUNT_ID: "a".repeat(32),
    WORKER_PROOF: await proof(),
  };
  const expected = {
    worker_id: metadata.id,
    hostname: new URL(metadata.subdomain.url).hostname,
    path: "/",
  };
  assert.equal(verified(env, expected), true);
  for (const change of [
    { ACCESS_ACCOUNT_ID: "d".repeat(32) },
    { GITHUB_RUN_ID: "124" },
    { GITHUB_SHA: "e".repeat(40) },
    { WORKER_PROOF: "" },
  ])
    assert.equal(verified({ ...env, ...change }, expected), false);
  for (const change of [
    { worker_id: "e".repeat(32) },
    { hostname: "supermarket-flyers.other.workers.dev" },
    { path: "/sub" },
  ])
    assert.equal(verified(env, { ...expected, ...change }), false);
  assert.equal(
    verified(env, expected, Math.floor(Date.now() / 60000) + 10),
    false,
  );
});
test("disabled, unexpected or unavailable Worker cannot issue proof", async () => {
  await assert.rejects(proof(metadata, 403));
  for (const change of [
    { name: "other" },
    { id: "invalid" },
    { subdomain: { ...metadata.subdomain, enabled: false } },
    ...[
      "http://supermarket-flyers.demo.workers.dev",
      "https://supermarket-flyers.demo.workers.dev/x",
      "https://bad.invalid",
    ].map((url) => ({ subdomain: { enabled: true, url } })),
  ])
    await assert.rejects(proof({ ...metadata, ...change }));
});

function fixture() {
  const hostname = "supermarket-flyers.tadatoshi-tokutake.workers.dev";
  const expected = { hostname, policy_id: id(2), google_idp_id: id(3) };
  const env = {
    ...runContext,
    ACCESS_ACCOUNT_ID: "a".repeat(32),
    ACCESS_ALLOWED_EMAILS_JSON: JSON.stringify([ownerEmail, partnerEmail]),
    GITHUB_REPOSITORY: "ttokutake/supermarket-flyers",
    GITHUB_REF: "refs/heads/main",
    GITHUB_REF_PROTECTED: "true",
    GITHUB_REPOSITORY_ID: "1505105855",
    CLOUDFLARE_API_TOKEN: "fake-example-cloudflare-secret-at-least-24",
  };
  const app = {
    id: id(1),
    name: "demo",
    type: "self_hosted",
    destinations: [{ type: "worker", worker_id: metadata.id }],
    allowed_idps: [id(3)],
    auto_redirect_to_identity: true,
    http_only_cookie_attribute: true,
    tags: ["demo"],
    session_duration: "24h",
    policies: [{ id: id(2), precedence: 1 }],
  };
  const policy = {
    id: id(2),
    name: "single",
    decision: "allow",
    reusable: true,
    app_count: 1,
    include: [ownerEmail, partnerEmail].map((email) => ({ email: { email } })),
    require: [{ login_method: { id: expected.google_idp_id } }],
    exclude: [],
  };
  const usage = { apps: [{ id: app.id }], cross_account: [] };
  const apps = [app];
  const info = { page: 1, total_pages: 1, count: 1, total_count: 1 };
  const f = { expected, env, app, policy, apps, info, usage };
  f.policy.session_duration = "24h";
  f.policy.connection_rules = {
    rdp: { allowed_clipboard_local_to_remote_formats: ["text"] },
  };
  const requests = [];
  async function request(url, options = {}) {
    requests.push([url, options.method]);
    assert.equal(options.method, "GET");
    assert.equal(options.body, undefined);
    const u = new URL(url);
    if (u.hostname === hostname) {
      assert.equal(options.redirect, "manual");
      assert.equal(options.headers, undefined);
      assert.ok(
        [
          "/",
          "/listing/yaoko",
          "/listing/fuji",
          "/fuji-reader/pdf.min.mjs",
          "/fuji-reader/pdf.worker.min.mjs",
        ].includes(u.pathname),
      );
      return {
        status: 302,
        headers: new Headers({
          location:
            "https://example.cloudflareaccess.com/cdn-cgi/access/login/check",
        }),
      };
    }
    assert.equal(u.origin, "https://api.cloudflare.com");
    assert.ok(
      u.pathname.startsWith(`/client/v4/accounts/${env.ACCESS_ACCOUNT_ID}/`),
    );
    assert.equal(options.redirect, "error");
    assert.equal(
      options.headers.Authorization,
      `Bearer ${env.CLOUDFLARE_API_TOKEN}`,
    );
    let value;
    if (u.pathname.endsWith("/workers/workers/supermarket-flyers")) {
      value = {
        ...metadata,
        subdomain: { enabled: true, url: `https://${hostname}` },
      };
    } else if (u.pathname.endsWith(`/policies/${id(2)}/usage`)) value = f.usage;
    else if (u.pathname.endsWith("/access/apps")) value = f.apps;
    else if (u.pathname.endsWith(`/apps/${id(1)}`)) value = f.app;
    else if (u.pathname.endsWith(`/policies/${id(2)}`)) value = f.policy;
    else assert.fail("unexpected endpoint");
    return {
      status: 200,
      json: () => ({
        success: true,
        errors: [],
        result: structuredClone(value),
        result_info:
          value === f.usage
            ? { page: 1, count: 1, total_count: 1, per_page: 50 }
            : f.info,
      }),
    };
  }
  const baseline = {
    version: 1,
    worker: "supermarket-flyers",
    path: "/",
    admission: "google-email-allowlist",
    precedence: 1,
    auto_redirect: true,
    app_hours: 24,
    policy_hours: 24,
    email_aliases: ["owner", "partner"],
    google_idp_selector: googleSelector(env.ACCESS_ACCOUNT_ID, id(3)),
  };
  const raw = (d) => `${JSON.stringify(d, null, 2)}\n`;
  return Object.assign(f, { requests, request, baseline, raw });
}

test("daily results invalidate ordinary heads and admit only independently verified repairs", async () => {
  const f = fixture();
  const original = f.raw(f.baseline);
  const repair = f.raw({ ...f.baseline, app_hours: 25 });
  const ordinary = "1".repeat(40);
  const fix = "2".repeat(40);
  const daily = {
    ...f.env,
    GITHUB_EVENT_NAME: "schedule",
    HEADS: JSON.stringify([ordinary, fix, "3".repeat(40)]),
  };
  const read = (sha) =>
    new Map([
      [ordinary, original],
      [fix, repair],
    ]).get(sha);
  const run = (request = f.request) => review(daily, original, read, request);
  assert.deepEqual(await run(), { main: "match", passed: [ordinary] });
  f.app.session_duration = "25h";
  assert.deepEqual(await run(), { main: "APP_DURATION", passed: [fix] });
  const denied = () => ({ status: 403 });
  assert.deepEqual(await run(denied), {
    main: "WORKER_READ_DENIED",
    passed: [],
  });
  const exposed = (url, opts) =>
    url.endsWith("/listing/fuji")
      ? { status: 200, headers: new Headers() }
      : f.request(url, opts);
  assert.deepEqual((await run(exposed)).passed, []);
  f.app.session_duration = "24h";
  assert.deepEqual(await run(exposed), { main: "PUBLIC_LOGIN", passed: [] });
  assert.deepEqual(await run(), { main: "match", passed: [ordinary] });
});

test("a PR needs its own declaration and trusted event, even after a passing daily audit", async () => {
  const f = fixture();
  const current = f.raw(f.baseline);
  const sha = "a".repeat(40);
  const env = {
    ...f.env,
    GITHUB_EVENT_NAME: "workflow_run",
    HEADS: JSON.stringify([sha]),
  };
  const run = (patch, raw = current) =>
    review({ ...env, ...patch }, current, () => raw, f.request);
  for (const patch of [
    { GITHUB_EVENT_NAME: "push" },
    { GITHUB_RUN_ATTEMPT: "2" },
    { GITHUB_REF_PROTECTED: "false" },
    { HEADS: JSON.stringify([sha, "b".repeat(40)]) },
    { HEADS: '["../file"]' },
  ])
    await assert.rejects(run(patch));
  assert.deepEqual((await run({}, null)).passed, []);
  assert.deepEqual((await run({}, "invalid")).passed, []);
  assert.equal(f.requests.length, 0);
  assert.deepEqual((await run({})).passed, [sha]);
  assert.equal(f.requests.length, 10);
});

test("failed reads only report a fixed stage, with no response data", async () => {
  for (const [stage, status] of [
    ["LIST_READ_DENIED", 403],
    ["LIST_READ", 500],
    ["WORKER_BINDING", 200],
  ]) {
    const f = fixture();
    const base = f.raw(f.baseline);
    addPeer(f).destinations[0].worker_id = "invalid";
    const reports = [];
    const request = (url, opts) =>
      status !== 200 && url.includes("/access/apps?")
        ? {
            status,
            statusText: "private",
            json: () => {
              throw Error("private");
            },
          }
        : f.request(url, opts);
    const result = await checkAccess(f.env, base, base, request, (label) =>
      reports.push(label),
    );
    assert.deepEqual(result, { status: "STOP: ACCESS_SCOPE_OR_SCHEMA" });
    assert.deepEqual(reports, [stage]);
    assert.ok(f.requests.every(([, method]) => method === "GET"));
  }
});

test("optional page metadata can be absent only with a verified total", async () => {
  for (const info of [
    { total_count: 1 },
    { page: 1, per_page: 50, count: 1, total_count: 1 },
  ]) {
    const f = fixture();
    f.info = info;
    const base = f.raw(f.baseline);
    assert.deepEqual(await checkAccess(f.env, base, base, f.request), {
      status: "MATCH: DECLARED",
    });
    assert.ok(f.requests.every(([, method]) => method === "GET"));
  }
});

test("without a total, only an empty and consistent second page proves completeness", async () => {
  for (const [ok, next] of [
    [true, { result: [] }],
    [
      true,
      {
        result: [],
        result_info: { page: 2, per_page: 50, count: 0, total_count: 1 },
      },
    ],
    [false, { result: [{}] }],
    [false, { result: [], result_info: { page: 1 } }],
    [false, { result: [], result_info: { total_count: 3 } }],
    [false, { result: [], result_info: { count: 1 } }],
    [false, { result: [], result_info: { total_pages: 2 } }],
    [false, { result: {} }],
    [false, null],
  ]) {
    const f = fixture();
    f.info = undefined;
    let reads = 0;
    const request = (url, opts) => {
      assert.equal(opts.method, "GET");
      if (!url.endsWith("/access/apps?page=2&per_page=50"))
        return f.request(url, opts);
      reads++;
      return {
        status: next ? 200 : 403,
        json: () => ({ success: true, errors: [], ...next }),
      };
    };
    const base = f.raw(f.baseline);
    const result = await checkAccess(f.env, base, base, request);
    assert.equal(reads, 1);
    assert.equal(
      result.status,
      ok ? "MATCH: DECLARED" : "STOP: ACCESS_SCOPE_OR_SCHEMA",
    );
  }
});

test("partial pages and contradictory metadata stop the audit", async () => {
  for (const info of [
    null,
    [],
    { total_count: 0 },
    { total_count: 2 },
    { total_count: "2" },
    { total_count: 1, page: 2 },
    { total_count: 1, total_pages: 2 },
    { total_count: 1, count: 2 },
    { total_count: 1, per_page: 1 },
    { total_count: 1, page: null },
  ]) {
    const f = fixture();
    f.info = info;
    const base = f.raw(f.baseline);
    const reports = [];
    const result = await checkAccess(f.env, base, base, f.request, (stage) =>
      reports.push(stage),
    );
    assert.deepEqual(result, { status: "STOP: ACCESS_SCOPE_OR_SCHEMA" });
    assert.match(reports[0], /^LIST_PAGINATION$/);
    assert.ok(f.requests.every(([, method]) => method === "GET"));
  }
});

function addPeer(f) {
  const peer = {
    ...f.app,
    id: id(5),
    destinations: [{ type: "worker", worker_id: "c".repeat(32) }],
    policies: [{ id: id(6), precedence: 1 }],
  };
  f.apps.push(peer);
  f.info.count = f.info.total_count = f.apps.length;
  return peer;
}

test("a separate Worker-only app leaves the verified target unchanged", async () => {
  const f = fixture();
  const base = f.raw(f.baseline);
  const before = await checkAccess(f.env, base, base, f.request);
  assert.deepEqual(before, { status: "MATCH: DECLARED" });
  const calls = f.requests.splice(0);
  addPeer(f);
  assert.deepEqual(await checkAccess(f.env, base, base, f.request), before);
  assert.deepEqual(f.requests, calls);
  assert.ok(f.requests.every(([, method]) => method === "GET"));
});

for (const [name, mutate] of Object.entries({
  "same Worker": (p) => {
    p.destinations[0].worker_id = metadata.id;
  },
  "invalid ID": (p) => {
    p.destinations[0].worker_id = "other";
  },
  "account-wide": (p) => {
    p.destinations = [{ type: "all_workers" }];
  },
  "unknown field": (p) => {
    p.destinations[0].extra = true;
  },
  "unknown route": (p) => {
    p.routes = ["*"];
  },
  "same host": (p, f) => {
    p.domain = f.expected.hostname;
  },
  "same path": (p, f) => {
    p.destinations[0].uri = `${f.expected.hostname}/admin`;
  },
  wildcard: (p) => {
    p.self_hosted_domains = ["*.workers.dev"];
  },
  mixed: (p) => {
    p.destinations.push({ type: "public", uri: "other.example.org" });
  },
  "duplicate peer": (_, f) => {
    const other = addPeer(f);
    other.id = id(7);
    other.policies = [{ id: id(8) }];
  },
  "unknown policy field": (p) => {
    p.policies[0].unknown = true;
  },
  "shared peer count": (p) => {
    p.policies[0].app_count = 2;
  },
  "conflicting policy alias": (p, f) => {
    p.policies[0].uid = f.expected.policy_id;
  },
  "shared policy": (p, f) => {
    p.policies = f.app.policies;
  },
  "no policy": (p) => {
    p.policies = [];
  },
  "foreign account": (p) => {
    p.policies[0].account_id = "d".repeat(32);
  },
  "additional target count": (_, f) => {
    f.policy.app_count = 3;
  },
  "different login": (_, f) => {
    f.policy.require = [];
  },
})) {
  test(`stop on ambiguous Worker inventory: ${name}`, async () => {
    const f = fixture();
    mutate(addPeer(f), f);
    const base = f.raw(f.baseline);
    const result = await checkAccess(f.env, base, base, f.request);
    assert.deepEqual(result, { status: "STOP: ACCESS_SCOPE_OR_SCHEMA" });
    assert.ok(f.requests.every(([, method]) => method === "GET"));
  });
}

for (const [name, mutate] of Object.entries({
  "missing policy member": (f) => {
    f.policy.include.pop();
  },
  "duplicate policy member": (f) => {
    f.policy.include[1] = f.policy.include[0];
  },
  "redirect disabled": (f) => {
    f.app.auto_redirect_to_identity = false;
  },
  "different policy ID in detail": (f) => {
    f.apps[0] = structuredClone(f.app);
    f.app.policies[0].id = id(4);
  },
  "wrong policy returned": (f) => {
    f.policy.id = id(4);
  },
  "different Google IdP with matching login rule": (f) => {
    f.app.allowed_idps = [id(4)];
    f.policy.require = [{ login_method: { id: id(4) } }];
  },
  "unexpected policy link timestamp": (f) => {
    f.app.policies[0].updated_at = "2026-02-30T10:00:00Z";
  },
  "ambiguous Worker binding": (f) => {
    f.apps.push({ ...f.app, id: id(5) });
    f.info.count = f.info.total_count = f.apps.length;
  },
  "alternate self-hosted domain": (f) => {
    f.app.self_hosted_domains = ["other.example.org"];
  },
  "list and detail duration mismatch": (f) => {
    f.apps[0] = { ...f.app, session_duration: "12h" };
  },
  "list and detail option mismatch": (f) => {
    f.apps[0] = { ...f.app, tags: [] };
  },
  "unknown app field": (f) => {
    f.app.extra = true;
  },
  "unknown policy field": (f) => {
    f.policy.extra = true;
  },
  "unknown binding field": (f) => {
    f.app.policies[0].extra = true;
  },
  "inconsistent inline duration": (f) => {
    f.app.policies[0].session_duration = "12h";
  },
  "foreign binding account": (f) => {
    f.app.policies[0].account_id = "b".repeat(32);
  },
  "wrong UID": (f) => {
    f.policy.uid = id(5);
  },
  "policy approval required": (f) => {
    f.policy.approval_required = true;
  },
  "unknown connection rule": (f) => {
    f.policy.connection_rules.rdp.other = [];
  },
  "wrong login method": (f) => {
    f.policy.require[0].login_method.id = id(4);
  },
  "duplicate login method": (f) => {
    f.policy.require.push(f.policy.require[0]);
  },
  "conflicting inline filters": (f) => {
    f.app.policies[0].require = [];
  },
  "missing exclude": (f) => {
    delete f.policy.exclude;
  },
  "invalid app duration": (f) => {
    f.app.session_duration = "30m";
  },
  "invalid policy duration": (f) => {
    f.policy.session_duration = "inherit";
  },
  "wrong hostname": (f) => {
    f.app.domain = "other.example.org";
  },
  "missing worker": (f) => {
    delete f.app.destinations;
  },
  "other worker": (f) => {
    f.app.destinations[0].worker_id = "other";
  },
  "wrong path": (f) => {
    f.app.destinations[0].uri = "demo.example.org/other";
  },
  "all IdPs": (f) => {
    f.app.allowed_idps = [];
  },
  "alternate IdP": (f) => {
    f.app.allowed_idps.push(id(4));
  },
  "unexpected policy": (f) => {
    f.app.policies.push({ id: id(4) });
  },
  "binding inconsistent": (f) => {
    f.app.policies[0].decision = "deny";
  },
  precedence: (f) => {
    f.app.policies[0].precedence = 2;
  },
  preflight: (f) => {
    f.app.options_preflight_bypass = true;
  },
  detached: (f) => {
    f.policy.app_count = 0;
  },
  "missing count": (f) => {
    delete f.policy.app_count;
  },
  "non-reusable": (f) => {
    f.policy.reusable = false;
  },
  bypass: (f) => {
    f.policy.decision = "bypass";
  },
  "other email": (f) => {
    f.policy.include[0].email.email = "other@example.org";
  },
  "extra selector": (f) => {
    f.policy.include[0].everyone = {};
  },
  "extra include": (f) => {
    f.policy.include.push({ everyone: {} });
  },
  "missing require": (f) => {
    delete f.policy.require;
  },
  exclude: (f) => {
    f.policy.exclude = [{}];
  },
  "partial inventory": (f) => {
    f.info.total_pages = 2;
  },
  "wildcard overlay": (f) => {
    f.apps.push({
      ...f.app,
      id: id(5),
      policies: [],
      destinations: [{ type: "public", uri: "*.example.org" }],
    });
    f.info.count = f.info.total_count = f.apps.length;
  },
  "nested path": (f) => {
    f.apps.push({
      ...f.app,
      id: id(5),
      policies: [],
      destinations: [{ type: "public", uri: `${f.expected.hostname}/admin` }],
    });
    f.info.count = f.info.total_count = f.apps.length;
  },
})) {
  test(name, async () => {
    const f = fixture();
    mutate(f);
    const base = f.raw(f.baseline);
    const result = await checkAccess(f.env, base, base, f.request);
    assert.match(result.status, /^STOP:/);
    assert.ok(f.requests.every(([, method]) => method === "GET"));
  });
}

test("only the Flyers app may use the policy", async () => {
  for (const mutate of [
    (f) => {
      f.policy.app_count = 2;
    },
    (f) => {
      f.usage.apps = [];
    },
    (f) => {
      f.usage.apps.push({ id: f.app.id });
    },
    (f) => {
      f.usage.apps[0].id = id(7);
    },
    (f) => {
      f.usage.apps.push({ id: id(7) });
    },
    (f) => {
      f.usage.cross_account.push({ app_count: 1 });
    },
    (f) => {
      delete f.usage.cross_account;
    },
  ]) {
    const f = fixture();
    mutate(f);
    const result = await checkAccess(
      f.env,
      f.raw(f.baseline),
      f.raw(f.baseline),
      f.request,
    );
    assert.deepEqual(result, { status: "STOP: ACCESS_SCOPE_OR_SCHEMA" });
    assert.ok(f.requests.every(([, method]) => method === "GET"));
  }
});

test("Worker, Access app and policy read failures remain distinguishable without leaking details", async () => {
  for (const [path, expected] of [
    ["/workers/workers/", "WORKER_READ_DENIED"],
    ["/access/apps?", "LIST_READ_DENIED"],
    [`/policies/${id(2)}/usage`, "POLICY_USAGE_READ_DENIED"],
    [`/policies/${id(2)}`, "POLICY_READ_DENIED"],
    [`/apps/${id(1)}`, "APP_DETAILS_DENIED"],
    [null, "LIST_EMPTY"],
  ]) {
    const f = fixture();
    if (!path) f.apps.length = 0;
    const stages = [];
    const request = (url, opts) =>
      path && url.includes(path) ? { status: 403 } : f.request(url, opts);
    const base = f.raw(f.baseline);
    const result = await checkAccess(f.env, base, base, request, (s) =>
      stages.push(s),
    );
    assert.deepEqual(stages, [expected]);
    assert.deepEqual(result, { status: "STOP: ACCESS_SCOPE_OR_SCHEMA" });
    assert.ok(f.requests.every(([, method]) => method === "GET"));
  }
});

test("read failures stop at the failed GET without exposing API details", async () => {
  for (const failure of [
    () => ({ status: 403 }),
    () => ({
      status: 200,
      json: () => ({ success: false, errors: ["private"] }),
    }),
    () => {
      throw new Error("private");
    },
  ]) {
    const f = fixture();
    const base = f.raw(f.baseline);
    const methods = [];
    const result = await checkAccess(f.env, base, base, (url, options) => {
      methods.push(options.method);
      return methods.length === 2 ? failure() : f.request(url, options);
    });
    assert.deepEqual(result, { status: "STOP: ACCESS_SCOPE_OR_SCHEMA" });
    assert.deepEqual(methods, ["GET", "GET"]);
  }
});

test("the declared two members are required exactly, regardless of order", async () => {
  const f = fixture();
  const raw = f.raw(f.baseline);
  const run = () => checkAccess(f.env, raw, raw, f.request);
  for (const bad of [
    undefined,
    "",
    "{",
    "null",
    "[]",
    "{}",
    ...[
      [ownerEmail],
      [ownerEmail, partnerEmail, "guest@example.test"],
      [ownerEmail, ownerEmail],
      [ownerEmail, ownerEmail.toUpperCase()],
      [ownerEmail, "*@example.test"],
      [ownerEmail, null],
      [ownerEmail, ["partner", partnerEmail]],
    ].map((x) => JSON.stringify(x)),
  ]) {
    f.env.ACCESS_ALLOWED_EMAILS_JSON = bad;
    assert.match((await run()).status, /^STOP:/);
  }
  assert.equal(f.requests.length, 0);
  f.env.ACCESS_ALLOWED_EMAILS_JSON = JSON.stringify([
    ownerEmail,
    "other@example.test",
  ]);
  assert.match((await run()).status, /^STOP:/);
  f.env.ACCESS_ALLOWED_EMAILS_JSON = JSON.stringify([partnerEmail, ownerEmail]);
  assert.equal((await run()).status, "MATCH: DECLARED");
});

test("a proposal cannot replace the trusted identity or precedence", async () => {
  const f = fixture();
  for (const patch of [
    { google_idp_selector: "0".repeat(64) },
    { precedence: 2 },
    { auto_redirect: false },
  ]) {
    const result = await checkAccess(
      f.env,
      f.raw(f.baseline),
      f.raw({ ...f.baseline, ...patch }),
      f.request,
    );
    assert.match(result.status, /^STOP:/);
  }
  assert.equal(f.requests.length, 0);
});

test("a member mismatch reports only its stage", async () => {
  const f = fixture();
  f.policy.include[1].email.email = "other@example.test";
  const raw = f.raw(f.baseline);
  const stages = [];
  const result = await checkAccess(f.env, raw, raw, f.request, (stage) =>
    stages.push(stage),
  );
  assert.deepEqual(stages, ["POLICY_MEMBERS"]);
  assert.deepEqual(result, { status: "STOP: ACCESS_SCOPE_OR_SCHEMA" });
});

test("both live durations must equal the proposed values without planning any changes", async () => {
  for (const [key, object, stage] of [
    ["app_hours", "app", "APP_DURATION"],
    ["policy_hours", "policy", "POLICY_DURATION"],
  ]) {
    const f = fixture();
    const base = f.raw(f.baseline);
    const changed = f.raw({ ...f.baseline, [key]: 25 });
    const stages = [];
    const run = (raw) =>
      checkAccess(f.env, base, raw, f.request, (s) => stages.push(s));
    assert.match((await run(changed)).status, /^STOP:/);
    f[object].session_duration = "25h";
    assert.match((await run(base)).status, /^STOP:/);
    assert.deepEqual(stages, [stage, stage]);
    assert.equal((await run(changed)).status, "MATCH: DECLARED");
    assert.ok(f.requests.every(([, method]) => method === "GET"));
  }
});

test("expanded reusable policy and validated timestamps are accepted", async () => {
  const f = fixture();
  Object.assign(f.app.policies[0], f.policy, {
    account_id: f.env.ACCESS_ACCOUNT_ID,
    created_at: "2026-12-16T23:20:00.123456789Z",
    updated_at: "2026-12-17T08:20:01+09:00",
  });
  const raw = f.raw(f.baseline);
  assert.equal(
    (await checkAccess(f.env, raw, raw, f.request)).status,
    "MATCH: DECLARED",
  );
});

test("every audit request is a GET with no body, including failures at each endpoint", async () => {
  const f = fixture();
  const raw = f.raw(f.baseline);
  const run = (send) => checkAccess(f.env, raw, raw, send);
  assert.equal((await run(f.request)).status, "MATCH: DECLARED");
  const calls = f.requests.slice();
  assert.equal(calls.length, 10);
  assert.ok(calls.every(([, method]) => method === "GET"));
  for (const [index] of calls.entries()) {
    const all = [];
    const result = await run((url, opts) => {
      all.push([url, opts.method, opts.body]);
      if (all.length === index + 1)
        return { status: 403, headers: new Headers() };
      return f.request(url, opts);
    });
    assert.match(result.status, /^STOP:/);
    assert.deepEqual(
      all,
      calls.slice(0, index + 1).map(([url]) => [url, "GET", undefined]),
    );
  }
});

test("fail closed on public content or a non-Access redirect without sending credentials", async () => {
  const f = fixture();
  const raw = f.raw(f.baseline);
  for (const [status, location] of [
    [200, "https://example.cloudflareaccess.com/cdn-cgi/access/login/check"],
    [302, "https://example.invalid/cdn-cgi/access/login/check"],
    [302, "https://example.cloudflareaccess.com/other"],
  ]) {
    const stages = [];
    const result = await checkAccess(
      f.env,
      raw,
      raw,
      (url, opts) => {
        if (!url.endsWith("/listing/fuji")) return f.request(url, opts);
        assert.equal(opts.headers, undefined);
        assert.equal(opts.redirect, "manual");
        return { status, headers: new Headers({ location }) };
      },
      (stage) => stages.push(stage),
    );
    assert.deepEqual(stages, ["PUBLIC_LOGIN"]);
    assert.match(result.status, /^STOP:/);
  }
});

test("missing token or untrusted run never starts a request", async () => {
  const f = fixture();
  const raw = f.raw(f.baseline);
  for (const patch of [
    { CLOUDFLARE_API_TOKEN: "" },
    { GITHUB_REF_PROTECTED: "false" },
    { GITHUB_RUN_ATTEMPT: "2" },
    { GITHUB_REPOSITORY_ID: "1" },
  ]) {
    assert.match(
      (await checkAccess({ ...f.env, ...patch }, raw, raw, f.request)).status,
      /^STOP:/,
    );
  }
  assert.equal(f.requests.length, 0);
});
