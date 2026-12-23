import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { workerPreserveDraft } from "./application-payload.mjs";
import {
  applyAccess,
  googleSelector,
  planAccess,
  stageAccess,
  threeWay,
} from "./reconcile.mjs";
import { parseDeclaration, previousDeclaration } from "./run-declaration.mjs";
import { lookup, verified } from "./worker.mjs";

const id = (n) => `00000000-0000-4000-8000-00000000000${n}`;

test("CI validates the checked-in Access declaration with the workflow parser", () => {
  const raw = readFileSync(new URL("./access.json", import.meta.url), "utf8");
  const head = parseDeclaration(raw);
  const declared = JSON.parse(raw);
  assert.equal(head.selector, declared.google_idp_selector);
  assert.equal(
    Object.hasOwn(JSON.parse(head.raw), "google_idp_selector"),
    false,
  );
  assert.deepEqual(previousDeclaration(head.raw, head), head);
  assert.deepEqual(previousDeclaration(raw, head), head);
  assert.throws(() =>
    previousDeclaration(
      head.raw.replace(
        /"app_hours": \d+/,
        declared.app_hours === 24 ? '"app_hours": 48' : '"app_hours": 24',
      ),
      head,
    ),
  );
  const duplicateVersion = `{\n  "version": 1,${raw.slice(1)}`;
  assert.deepEqual(JSON.parse(duplicateVersion), declared);
  const edited = (patch) =>
    `${JSON.stringify({ ...declared, ...patch }, null, 2)}\n`;
  for (const text of [
    head.raw,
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

function reconcileFixture() {
  const hostname = "supermarket-flyers.tadatoshi-tokutake.workers.dev";
  const expected = {
    application_id: id(1),
    policy_id: id(2),
    google_idp_id: id(3),
    app_name: "demo",
    policy_name: "single",
    worker_id: metadata.id,
    hostname,
    path: "/",
    auto_redirect: true,
    precedence: 1,
    session_duration: "24h",
  };
  const env = {
    ...runContext,
    ACCESS_ACCOUNT_ID: "a".repeat(32),
    ACCESS_OWNER_EMAIL: "demo@example.org",
    GITHUB_REPOSITORY: "ttokutake/supermarket-flyers",
    GITHUB_REF: "refs/heads/main",
    GITHUB_REF_PROTECTED: "true",
    GITHUB_EVENT_NAME: "push",
    GITHUB_BEFORE: "d".repeat(40),
    GITHUB_REPOSITORY_ID: "1505105855",
    ACCESS_GOOGLE_IDP_SELECTOR: googleSelector("a".repeat(32), id(3)),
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
    app_count: 2,
    include: [{ email: { email: env.ACCESS_OWNER_EMAIL } }],
    require: [{ login_method: { id: expected.google_idp_id } }],
    exclude: [],
  };
  const peerWorker = {
    id: "e".repeat(32),
    name: "basketball-news",
    subdomain: {
      enabled: true,
      url: `https://${hostname.replace("supermarket-flyers", "basketball-news")}`,
    },
  };
  const peer = {
    ...structuredClone(app),
    id: id(9),
    name: "news",
    destinations: [{ type: "worker", worker_id: peerWorker.id }],
  };
  const usage = { apps: [{ id: peer.id }, { id: app.id }], cross_account: [] };
  const apps = [app, peer];
  const info = { page: 1, total_pages: 1, count: 2, total_count: 2 };
  const f = { expected, env, app, policy, apps, info, peer, peerWorker, usage };
  f.policy.session_duration = "24h";
  f.policy.connection_rules = {
    rdp: { allowed_clipboard_local_to_remote_formats: ["text"] },
  };
  const requests = [];
  async function request(url, options = {}) {
    requests.push([url, options.method ?? "GET"]);
    const u = new URL(url);
    if (
      u.hostname === hostname ||
      u.hostname === hostname.replace("supermarket-flyers", "basketball-news")
    ) {
      assert.equal(options.redirect, "manual");
      assert.equal(options.headers, undefined);
      assert.ok(["/", "/listing/yaoko"].includes(u.pathname));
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
    } else if (u.pathname.endsWith("/workers/workers/basketball-news"))
      value = f.peerWorker;
    else if (u.pathname.endsWith(`/apps/${id(9)}`)) value = f.peer;
    else if (u.pathname.endsWith(`/policies/${id(2)}/usage`)) value = f.usage;
    else if (u.pathname.endsWith("/access/apps")) value = f.apps;
    else if (u.pathname.endsWith(`/apps/${id(1)}`)) value = f.app;
    else if (u.pathname.endsWith(`/policies/${id(2)}`)) value = f.policy;
    else assert.fail("unexpected endpoint");
    if (options.method === "PUT") {
      const patch = JSON.parse(options.body);
      assert.ok(!("uid" in patch) && !("id" in patch));
      assert.equal(value, f.app);
      assert.equal(patch.allowed_idps[0], id(3));
      assert.deepEqual(patch.destinations, f.app.destinations);
      assert.equal(patch.policies[0].id, f.policy.id);
      value.session_duration = patch.session_duration;
    }
    return {
      status: 200,
      json: () => ({
        success: true,
        errors: [],
        result: structuredClone(value),
        result_info:
          value === f.usage
            ? { page: 1, count: 2, total_count: 2, per_page: 50 }
            : f.info,
      }),
    };
  }
  const baseline = {
    version: 1,
    worker: "supermarket-flyers",
    path: "/",
    admission: "owner-google-only",
    precedence: 1,
    auto_redirect: true,
    app_hours: 24,
    policy_hours: 24,
  };
  const raw = (d) => `${JSON.stringify(d, null, 2)}\n`;
  return Object.assign(f, { requests, request, baseline, raw });
}

test("failed reads only report a fixed stage, with no response data", async () => {
  for (const [stage, status] of [
    ["LIST_READ_DENIED", 403],
    ["LIST_READ", 500],
    ["WORKER_BINDING", 200],
  ]) {
    const f = reconcileFixture();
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
    const plan = await planAccess(f.env, base, base, request, (label) =>
      reports.push(label),
    );
    assert.deepEqual(plan, { status: "STOP: ACCESS_SCOPE_OR_SCHEMA" });
    assert.deepEqual(reports, [stage]);
    assert.ok(f.requests.every(([, method]) => method === "GET"));
  }
});

test("optional page metadata can be absent only with a verified total", async () => {
  for (const info of [
    { total_count: 2 },
    { page: 1, per_page: 50, count: 2, total_count: 2 },
  ]) {
    const f = reconcileFixture();
    f.info = info;
    const base = f.raw(f.baseline);
    assert.deepEqual(await planAccess(f.env, base, base, f.request), {
      status: "MATCH: DECLARED",
      field: null,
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
        result_info: { page: 2, per_page: 50, count: 0, total_count: 2 },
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
    const f = reconcileFixture();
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
    const result = await planAccess(f.env, base, base, request);
    assert.equal(reads, 1);
    assert.equal(
      result.status,
      ok ? "MATCH: DECLARED" : "STOP: ACCESS_SCOPE_OR_SCHEMA",
    );
  }
});

test("partial pages and contradictory metadata stop the plan", async () => {
  for (const info of [
    null,
    [],
    { total_count: 1 },
    { total_count: 3 },
    { total_count: "2" },
    { total_count: 2, page: 2 },
    { total_count: 2, total_pages: 2 },
    { total_count: 2, count: 1 },
    { total_count: 2, per_page: 1 },
    { total_count: 2, page: null },
  ]) {
    const f = reconcileFixture();
    f.info = info;
    const base = f.raw(f.baseline);
    const reports = [];
    const plan = await planAccess(
      f.env,
      base,
      f.raw({ ...f.baseline, app_hours: 23 }),
      f.request,
      (stage) => reports.push(stage),
    );
    assert.deepEqual(plan, { status: "STOP: ACCESS_SCOPE_OR_SCHEMA" });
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
  const f = reconcileFixture();
  const base = f.raw(f.baseline);
  const before = await planAccess(f.env, base, base, f.request);
  assert.deepEqual(before, { status: "MATCH: DECLARED", field: null });
  const calls = f.requests.splice(0);
  addPeer(f);
  assert.deepEqual(await planAccess(f.env, base, base, f.request), before);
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
    const f = reconcileFixture();
    mutate(addPeer(f), f);
    const base = f.raw(f.baseline);
    const change = f.raw({ ...f.baseline, app_hours: 23 });
    const plan = await planAccess(f.env, base, change, f.request);
    assert.deepEqual(plan, { status: "STOP: ACCESS_SCOPE_OR_SCHEMA" });
    assert.ok(f.requests.every(([, method]) => method === "GET"));
  });
}

for (const [name, mutate] of Object.entries({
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
    f.policy.app_count = 1;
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
    const f = reconcileFixture();
    mutate(f);
    const base = f.raw(f.baseline);
    const result = await planAccess(f.env, base, base, f.request);
    assert.match(result.status, /^STOP:/);
    assert.ok(f.requests.every(([, method]) => method === "GET"));
  });
}

test("only the declared pair can use the policy, with matching Worker and Google evidence", async () => {
  for (const mutate of [
    (f) => {
      f.peerWorker.subdomain.enabled = false;
    },
    (f) => {
      f.peerWorker.subdomain.url = "https://basketball-news.other.workers.dev";
    },
    (f) => {
      f.peerWorker.name = "other";
    },
    (f) => {
      f.peerWorker.id = metadata.id;
    },
    (f) => {
      f.peer.destinations[0].worker_id = "a".repeat(32);
    },
    (f) => {
      f.peer.allowed_idps = [id(4)];
    },
    (f) => {
      f.peer.auto_redirect_to_identity = false;
    },
    (f) => {
      f.peer.policies[0].id = id(6);
    },
    (f) => {
      f.peer.policies[0].precedence = 2;
    },
    (f) => {
      f.peer.policies[0].account_id = "e".repeat(32);
    },
    (f) => {
      f.peer.options_preflight_bypass = true;
    },
    (f) => {
      f.peer.policies.push({ id: id(4) });
    },
    (f) => {
      f.apps[1] = { ...f.peer, tags: [] };
    },
    (f) => {
      f.usage.apps[0].id = id(1);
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
    (f) => {
      const p = addPeer(f);
      p.destinations = [
        {
          type: "public",
          uri: `${new URL(f.peerWorker.subdomain.url).hostname}/nested`,
        },
      ];
    },
  ]) {
    const f = reconcileFixture();
    mutate(f);
    const plan = await planAccess(
      f.env,
      f.raw(f.baseline),
      f.raw({ ...f.baseline, policy_hours: 12 }),
      f.request,
    );
    assert.deepEqual(plan, { status: "STOP: ACCESS_SCOPE_OR_SCHEMA" });
    assert.ok(f.requests.every(([, method]) => method === "GET"));
  }
});

test("Access app and policy read failures remain distinguishable and never authorize a write", async () => {
  for (const [path, expected] of [
    ["/access/apps?", "LIST_READ_DENIED"],
    [`/policies/${id(2)}/usage`, "POLICY_USAGE_READ_DENIED"],
    [`/policies/${id(2)}`, "POLICY_READ_DENIED"],
    [`/apps/${id(1)}`, "APP_DETAILS_DENIED"],
    [`/apps/${id(9)}`, "PEER_DETAILS_DENIED"],
    [null, "LIST_EMPTY"],
  ]) {
    const f = reconcileFixture();
    if (!path) f.apps.length = 0;
    const stages = [];
    const request = (url, opts) =>
      path && url.includes(path) ? { status: 403 } : f.request(url, opts);
    const base = f.raw(f.baseline);
    const result = await planAccess(f.env, base, base, request, (s) =>
      stages.push(s),
    );
    assert.deepEqual(stages, [expected]);
    assert.deepEqual(result, { status: "STOP: ACCESS_SCOPE_OR_SCHEMA" });
    assert.ok(f.requests.every(([, method]) => method === "GET"));
  }
});

test("the shared policy is compared on both Workers but only the Flyers app can be written", async () => {
  const f = reconcileFixture();
  const base = f.raw(f.baseline);
  assert.deepEqual(await planAccess(f.env, base, base, f.request), {
    status: "MATCH: DECLARED",
    field: null,
  });
  const changed = f.raw({ ...f.baseline, policy_hours: 25 });
  assert.deepEqual(await planAccess(f.env, base, changed, f.request), {
    status: "STOP: SHARED_POLICY_OWNER",
  });
  f.env.ACCESS_ALLOWED_EMAILS_JSON = '[["guest","guest@example.test"]]';
  const members = f.raw({
    ...f.baseline,
    admission: "google-email-allowlist",
    email_aliases: ["guest", "owner"],
  });
  assert.deepEqual(await planAccess(f.env, base, members, f.request), {
    status: "STOP: SHARED_POLICY_OWNER",
  });
  const owner = structuredClone(f.policy.include);
  f.policy.include.push({ email: { email: "guest@example.test" } });
  assert.deepEqual(await planAccess(f.env, base, members, f.request), {
    status: "MATCH: DECLARED",
    field: null,
  });
  f.policy.include = owner;
  f.policy.session_duration = "25h";
  assert.deepEqual(await planAccess(f.env, base, changed, f.request), {
    status: "MATCH: DECLARED",
    field: null,
  });
  f.policy.session_duration = "24h";
  assert.ok(f.requests.every(([, method]) => method === "GET"));
  const desired = f.raw({ ...f.baseline, app_hours: 23 });
  const { reference } = await planAccess(f.env, base, desired, f.request);
  const capsule = await stageAccess(f.env, base, desired, {
    reference,
    request: f.request,
  });
  assert.equal(
    await applyAccess(f.env, base, desired, {
      reference,
      capsule,
      request: f.request,
      confirmMain: async () => {},
    }),
    "MATCH: ACCESS_DECLARED_APPLIED",
  );
  const writes = f.requests.filter(([, method]) => method !== "GET");
  assert.equal(writes.length, 1);
  assert.ok(writes[0][0].endsWith(`/apps/${id(1)}`));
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
    const f = reconcileFixture();
    const base = f.raw(f.baseline);
    const methods = [];
    const plan = await planAccess(f.env, base, base, (url, options) => {
      methods.push(options.method);
      return methods.length === 2 ? failure() : f.request(url, options);
    });
    assert.deepEqual(plan, { status: "STOP: ACCESS_SCOPE_OR_SCHEMA" });
    assert.deepEqual(methods, ["GET", "GET"]);
  }
});

test("Worker draft omits only validated embedded policy timestamps", async () => {
  const f = reconcileFixture();
  const link = f.app.policies[0];
  link.created_at = "2026-12-16T23:20:00.123456789Z";
  link.updated_at = "2026-12-17T08:20:01+09:00";
  const draft = workerPreserveDraft(
    f.app,
    f.app,
    f.expected,
    f.env.ACCESS_ACCOUNT_ID,
    f.policy,
  );
  assert.deepEqual(draft?.policies, [
    { id: f.policy.id, precedence: f.expected.precedence },
  ]);
  for (const invalid of ["2026-02-30T10:00:00Z", "2026-12-16", null]) {
    link.updated_at = invalid;
    const notes = [];
    assert.equal(
      workerPreserveDraft(
        f.app,
        f.app,
        f.expected,
        f.env.ACCESS_ACCOUNT_ID,
        f.policy,
        (reason) => notes.push(reason),
      ),
      null,
    );
    assert.match(notes[0], /POLICY_LINK_TIMESTAMP/);
  }
});

test("Access PR accepts an allowed change's base or proposed value; all other fields must equal base", async () => {
  const { baseline: b } = reconcileFixture();
  const d = { ...b, app_hours: 12 };
  assert.equal(threeWay(b, d, b).field, "app_hours");
  assert.equal(threeWay(b, d, d).status, "MATCH: DECLARED");
  assert.equal(
    threeWay(b, d, { ...b, app_hours: 13 }).status,
    "STOP: BASE_DRIFT",
  );
  assert.equal(
    threeWay(b, d, { ...d, policy_hours: 12 }).status,
    "STOP: BASE_DRIFT",
  );
  assert.equal(
    threeWay(b, d, { ...d, auto_redirect: false }).status,
    "STOP: ACCESS_CONDITION_DRIFT",
  );
  assert.equal(
    threeWay(b, { ...d, policy_hours: 12 }, b).status,
    "STOP: MULTI_TARGET",
  );
  assert.equal(
    threeWay(b, { ...d, app_hours: 48 }, b).status,
    "PLAN: DURATION_CHANGE",
  );
});

test("declaration changes and Git reversions preserve every other writable field", async () => {
  const f = reconcileFixture();
  const original = f.raw(f.baseline);
  const changed = f.raw({ ...f.baseline, app_hours: 12 });
  for (const [base, desired, duration] of [
    [original, changed, "12h"],
    [changed, original, "24h"],
  ]) {
    const { status, reference } = await planAccess(
      f.env,
      base,
      desired,
      f.request,
    );
    assert.equal(status, "PLAN: DURATION_CHANGE");
    const capsule = await stageAccess(f.env, base, desired, {
      reference,
      request: f.request,
    });
    assert.ok(Buffer.isBuffer(capsule));
    assert.ok(!capsule.includes(f.env.ACCESS_OWNER_EMAIL));
    assert.ok(f.requests.every(([, method]) => method === "GET"));
    const { id: target, ...body } = f.app;
    let sent;
    const result = await applyAccess(f.env, base, desired, {
      reference,
      capsule,
      confirmMain: async () => {},
      request: async (url, options) => {
        if (options.method === "PUT")
          sent = [url.split("/").at(-1), JSON.parse(options.body)];
        return f.request(url, options);
      },
    });
    assert.equal(result, "MATCH: ACCESS_DECLARED_APPLIED");
    assert.deepEqual(sent, [target, { ...body, session_duration: duration }]);
    assert.equal(f.requests.filter(([, method]) => method === "PUT").length, 1);
    assert.deepEqual(
      f.requests
        .filter(([url]) => url.startsWith(`https://${f.expected.hostname}`))
        .map(([url]) => new URL(url).pathname),
      ["/", "/listing/yaoko", "/", "/listing/yaoko", "/", "/listing/yaoko"],
    );
    assert.equal(
      (await planAccess(f.env, base, desired, f.request)).status,
      "MATCH: DECLARED",
    );
    f.requests.length = 0;
  }
});

test("failed public redirect, stale main or changed app state blocks the write", async () => {
  const f = reconcileFixture();
  const base = f.raw(f.baseline);
  const desired = f.raw({ ...f.baseline, app_hours: 12 });
  const { reference } = await planAccess(f.env, base, desired, f.request);
  const capsule = await stageAccess(f.env, base, desired, {
    reference,
    request: f.request,
  });
  for (const path of ["/", "/listing/yaoko"]) {
    const request = (url, options) =>
      new URL(url).pathname === path
        ? { status: 200, headers: new Headers() }
        : f.request(url, options);
    await assert.rejects(
      stageAccess(f.env, base, desired, { reference, request }),
    );
    assert.equal(
      await applyAccess(f.env, base, desired, {
        reference,
        capsule,
        request,
        confirmMain: async () => {},
      }),
      "STOP: ACCESS_WRITE_PREFLIGHT",
    );
  }
  const opts = {
    reference,
    capsule,
    request: f.request,
    confirmMain: async () => {
      throw new Error("stale");
    },
  };
  assert.equal(
    await applyAccess(f.env, base, desired, opts),
    "STOP: ACCESS_WRITE_PREFLIGHT",
  );
  f.app.tags.push("different");
  assert.equal(
    await applyAccess(f.env, base, desired, {
      ...opts,
      confirmMain: async () => {},
    }),
    "STOP: ACCESS_WRITE_PREFLIGHT",
  );
  assert.ok(f.requests.every(([, method]) => method === "GET"));
});

test("unexpected readback stops after one PUT", async () => {
  const f = reconcileFixture();
  const base = f.raw(f.baseline);
  const desired = f.raw({ ...f.baseline, app_hours: 12 });
  const { reference } = await planAccess(f.env, base, desired, f.request);
  const capsule = await stageAccess(f.env, base, desired, {
    reference,
    request: f.request,
  });
  const status = await applyAccess(f.env, base, desired, {
    reference,
    capsule,
    confirmMain: async () => {},
    request: async (url, options) => {
      const response = await f.request(url, options);
      if (options.method === "PUT") f.app.tags.push("different");
      return response;
    },
  });
  assert.equal(status, "STOP: POST_WRITE_DRIFT");
  assert.equal(f.requests.filter(([, method]) => method === "PUT").length, 1);
});

test("redirection, IdP, stale state, a different unmanaged lifetime and no authority cannot trigger a PUT", async () => {
  const f = reconcileFixture();
  const base = f.raw(f.baseline);
  const desired = f.raw({ ...f.baseline, app_hours: 12 });
  const planned = await planAccess(f.env, base, desired, f.request);
  const opts = {
    capsule: await stageAccess(f.env, base, desired, {
      reference: planned.reference,
      request: f.request,
    }),
    reference: planned.reference,
    request: f.request,
    confirmMain: async () => {},
  };
  for (const event of [
    "pull_request",
    "workflow_run",
    "schedule",
    "workflow_dispatch",
  ]) {
    assert.equal(
      await applyAccess(
        { ...f.env, GITHUB_EVENT_NAME: event },
        base,
        desired,
        opts,
      ),
      "STOP: ACCESS_WRITE_PREFLIGHT",
    );
  }
  assert.equal(
    (
      await planAccess(
        { ...f.env, ACCESS_GOOGLE_IDP_SELECTOR: "f".repeat(64) },
        base,
        desired,
        f.request,
      )
    ).status,
    "STOP: ACCESS_SCOPE_OR_SCHEMA",
  );
  const tampered = Buffer.from(opts.capsule);
  tampered[100] ^= 1;
  assert.equal(
    await applyAccess(f.env, base, desired, { ...opts, capsule: tampered }),
    "STOP: ACCESS_WRITE_PREFLIGHT",
  );
  assert.equal(
    await applyAccess({ ...f.env, GITHUB_RUN_ID: "888" }, base, desired, opts),
    "STOP: ACCESS_WRITE_PREFLIGHT",
  );
  f.policy.session_duration = "13h";
  assert.equal(
    await applyAccess(f.env, base, desired, opts),
    "STOP: BASE_DRIFT",
  );
  assert.ok(f.requests.every(([, method]) => method === "GET"));
});

test("an uncertain response is followed by GET only, with no blind retry", async () => {
  const f = reconcileFixture();
  const base = f.raw(f.baseline);
  const desired = f.raw({ ...f.baseline, app_hours: 12 });
  const planned = await planAccess(f.env, base, desired, f.request);
  const request = async (url, options) => {
    const observed = await f.request(url, options);
    if (options?.method === "PUT") throw new Error();
    return observed;
  };
  const result = await applyAccess(f.env, base, desired, {
    reference: planned.reference,
    request,
    confirmMain: async () => {},
    capsule: await stageAccess(f.env, base, desired, {
      reference: planned.reference,
      request: f.request,
    }),
  });
  assert.equal(result, "STOP: WRITE_UNCERTAIN_STATE_MATCHES");
  assert.equal(f.requests.filter(([, method]) => method === "PUT").length, 1);
});

test("Owner-only declarations ignore unused mappings but still require the exact single owner", async () => {
  const f = reconcileFixture();
  const before = f.raw(f.baseline);
  const explicit = f.raw({
    ...f.baseline,
    admission: "google-email-allowlist",
    email_aliases: ["owner"],
  });
  for (const value of [
    undefined,
    "",
    "{",
    '[["owner","other@example.test"]]',
  ]) {
    f.env.ACCESS_ALLOWED_EMAILS_JSON = value;
    for (const desired of [before, explicit]) {
      assert.deepEqual(await planAccess(f.env, before, desired, f.request), {
        status: "MATCH: DECLARED",
        field: null,
      });
    }
  }
  for (const addresses of [
    [f.env.ACCESS_OWNER_EMAIL.toUpperCase()],
    [f.env.ACCESS_OWNER_EMAIL, "other@example.test"],
    [f.env.ACCESS_OWNER_EMAIL, f.env.ACCESS_OWNER_EMAIL],
  ]) {
    f.policy.include = addresses.map((email) => ({ email: { email } }));
    assert.match(
      (await planAccess(f.env, before, before, f.request)).status,
      /^STOP:/,
    );
  }
  assert.ok(f.requests.every(([, method]) => method === "GET"));
});

test("Both addition and removal reject ambiguous, malformed or missing alias registrations", async () => {
  const f = reconcileFixture();
  const owner = f.raw(f.baseline);
  const expanded = f.raw({
    ...f.baseline,
    admission: "google-email-allowlist",
    email_aliases: ["guest", "owner"],
  });
  const pair = ["guest", "Guest@example.test"];
  for (const value of [
    "",
    "{",
    '{"guest":"first@example.test","guest":"second@example.test"}',
    JSON.stringify([pair, ["guest", "second@example.test"]]),
    JSON.stringify([pair, pair]),
    JSON.stringify([pair, ["other", "guest@example.test"]]),
    JSON.stringify([pair, ["owner", "other@example.test"]]),
    JSON.stringify([["guest", f.env.ACCESS_OWNER_EMAIL]]),
    JSON.stringify([["guest", "*@example.test"]]),
    JSON.stringify([[...pair, "unexpected"]]),
    JSON.stringify([pair, [null, "other@example.test"]]),
    "[]",
  ]) {
    f.env.ACCESS_ALLOWED_EMAILS_JSON = value;
    for (const [base, desired] of [
      [owner, expanded],
      [expanded, owner],
    ]) {
      assert.match(
        (await planAccess(f.env, base, desired, f.request)).status,
        /^STOP:/,
      );
    }
  }
  assert.equal(f.requests.length, 0);
});

test("Flat email list matches exactly the declared members without a separate owner secret", async () => {
  const f = reconcileFixture();
  const declared = f.raw({
    ...f.baseline,
    admission: "google-email-allowlist",
    email_aliases: ["owner", "partner"],
  });
  const owner = f.env.ACCESS_OWNER_EMAIL;
  const partner = "partner@example.test";
  delete f.env.ACCESS_OWNER_EMAIL;
  f.policy.include.push({ email: { email: partner } });
  const plan = (addresses) => {
    f.env.ACCESS_ALLOWED_EMAILS_JSON = JSON.stringify(addresses);
    return planAccess(f.env, declared, declared, f.request);
  };
  for (const invalid of [
    [owner],
    [owner, partner, "extra@example.test"],
    [owner, owner.toUpperCase()],
    [owner, "*@example.test"],
    [owner, ["partner", partner]],
  ]) {
    assert.match((await plan(invalid)).status, /^STOP:/);
  }
  assert.equal(f.requests.length, 0);
  assert.match((await plan([owner, "other@example.test"])).status, /^STOP:/);
  for (const list of [
    [owner, partner],
    [partner, owner],
  ]) {
    assert.deepEqual(await plan(list), {
      status: "MATCH: DECLARED",
      field: null,
    });
  }
  assert.ok(f.requests.every(([, method]) => method === "GET"));
});
