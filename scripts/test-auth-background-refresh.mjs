import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";

const compile = path => ts.transpileModule(readFileSync(path, "utf8"), {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
}).outputText;
const flush = () => new Promise(setImmediate);

function fixture() {
  const scheduled = [];
  const retryTimers = [];
  const states = [];
  const refs = [];
  const effects = [];
  const checks = [];
  const provider = Symbol("AuthProvider");
  const loading = Symbol("Loading");
  const session = { user: { id: "staff" }, access_token: "token" };
  const profile = { user_id: "staff", role: "Employee", accepted_at: "today", permissions: [], locations: [] };
  const child = { draft: "keep my work" };
  let onChange, stateIndex, refIndex;
  const replies = new Map();
  const profileClient = {
    exports: {},
    Error,
    setTimeout: (fn, delay) => retryTimers.push({ fn, delay }),
    require: name => name.endsWith("request-timeout")
      ? { withRequestTimeout: operation => operation(new AbortController().signal) }
      : { readAccessCheck: async response => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.error);
        return data;
      } },
    fetch: async (_path, options) => {
      const token = options.headers.Authorization.slice(7);
      checks.push(token);
      const reply = replies.get(token)?.shift() ?? [200, { profile }];
      if (reply instanceof Promise) return reply;
      if (reply instanceof Error) throw reply;
      return Response.json(reply[1], { status: reply[0] });
    },
  };
  vm.runInNewContext(compile("src/lib/staff-profile-request.ts"), profileClient);
  const context = {
    exports: {}, Error, window: { setTimeout: fn => scheduled.push(fn), sessionStorage: {} },
    require(name) {
      if (name === "react") return {
        createContext: () => ({ Provider: provider }),
        useState(initial) {
          const i = stateIndex++;
          if (!(i in states)) states[i] = initial;
          return [states[i], value => { states[i] = value; }];
        },
        useRef: initial => refs[refIndex++] ?? (refs[refIndex - 1] = { current: initial }),
        useEffect: fn => effects.push(fn),
        useCallback: fn => fn,
        useMemo: fn => fn(),
      };
      if (name === "react/jsx-runtime") {
        const node = (type, props) => ({ type, props });
        return { jsx: node, jsxs: node };
      }
      if (name.endsWith("/supabase/client")) return {
        isSupabaseConfigured: true,
        supabase: { auth: {
          getSession: () => new Promise(() => {}),
          onAuthStateChange: fn => { onChange = fn; return { data: { subscription: { unsubscribe() {} } } }; },
        } },
      };
      if (name.endsWith("/staff-profile-request")) return profileClient.exports;
      if (name.endsWith("/team-access")) return {
        normalizeAccessRole: role => role, isSupportedAccessRole: () => true,
        isEmployeeAccessRole: () => true, isOwnerAccessRole: () => false, isLicenseeAccessRole: () => false,
      };
      if (name.endsWith("/useHubPathname")) return { useHubPathname: () => "/" };
      if (name === "next/navigation") return { useRouter: () => ({ replace() {} }) };
      if (name.endsWith("/AppLoadingScreen")) return { default: loading };
      if (name.endsWith("/brightwheel-import-draft")) return { clearImportDrafts() {} };
      return {};
    },
  };
  vm.runInNewContext(compile("src/components/providers/AuthProvider.tsx"), context);
  function render() {
    stateIndex = 0;
    refIndex = 0;
    return context.exports.AuthProvider({ children: child });
  }
  render();
  effects[0]();
  function event(name, active = session) { onChange(name, active); }
  async function check() {
    for (const run of scheduled.splice(0)) run();
    await flush();
  }
  async function retry(delay) {
    const timer = retryTimers.shift();
    assert.equal(timer?.delay, delay);
    timer.fn();
    await flush();
  }
  return { session, profile, child, provider, loading, checks, replies, render, event, check, retry, retryTimers };
}

const unavailable = [503, { error: "unavailable" }];
const denied = [403, { error: "This TCS staff account is paused." }];

test("transient staff failures preserve a verified same-account workspace and coalesce duplicate checks", async () => {
  const f = fixture();
  f.event("INITIAL_SESSION");
  await f.check();
  const refreshed = { ...f.session, access_token: "refresh" };
  f.replies.set("refresh", [unavailable, [200, { profile: f.profile }]]);
  f.event("TOKEN_REFRESHED", refreshed);
  f.event("SIGNED_IN", refreshed);
  await f.check();
  const recovering = f.render();
  assert.equal(recovering.type, f.provider);
  assert.equal(recovering.props.children.at(-1), f.child);
  assert.equal(recovering.props.children[0].props.role, "status");
  assert.deepEqual(f.checks, ["token", "refresh"]);
  await f.retry(750);
  assert.equal(f.render().props.children[0], false);
});

test("an explicit denial immediately clears staff access without retrying", async () => {
  const f = fixture();
  f.event("INITIAL_SESSION");
  await f.check();
  f.replies.set("token", [denied]);
  f.event("TOKEN_REFRESHED");
  await f.check();
  assert.equal(f.render().type, "main");
  assert.equal(f.retryTimers.length, 0);
});

test("new sessions remain blocked and a persistent outage stops after the bounded retry window", async () => {
  const f = fixture();
  f.replies.set("token", [unavailable, unavailable, unavailable]);
  f.event("INITIAL_SESSION");
  await f.check();
  assert.equal(f.render().type, f.loading);
  await f.retry(750);
  await f.retry(2_000);
  assert.deepEqual(f.checks, ["token", "token", "token"]);
  assert.equal(f.render().type, "main");
  assert.equal(f.retryTimers.length, 0);
});

test("an older in-flight check cannot restore staff access after signing out", async () => {
  const f = fixture();
  let finish;
  f.replies.set("token", [new Promise(resolve => { finish = resolve; })]);
  f.event("INITIAL_SESSION");
  await f.check();
  f.event("SIGNED_OUT", null);
  finish(Response.json({ profile: f.profile }));
  await flush();
  assert.equal(f.render(), null);
});
