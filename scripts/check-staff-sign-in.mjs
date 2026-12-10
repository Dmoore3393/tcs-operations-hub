import { pathToFileURL } from "node:url";

const authOrigin = "https://hzxkjtprweodwbdmatoq.supabase.co";
const hubOrigin = "https://tcs-operations-hub.vercel.app";

async function post(fetcher, phase, url, headers, body) {
  try {
    return await fetcher(url, {
      method: "POST",
      headers,
      body,
      redirect: "error",
      signal: AbortSignal.timeout(12_000),
    });
  } catch {
    throw new Error(phase + ": request failed or timed out");
  }
}

async function result(response, phase) {
  if (!response.ok) throw new Error(phase + ": HTTP " + response.status);
  try {
    return await response.json();
  } catch {
    throw new Error(phase + ": invalid response");
  }
}

export async function checkStaffSignIn(config, fetcher = fetch, report = console.log) {
  const { email, password, publicKey, userId, organizationId } = config;
  if (![email, password, publicKey, userId, organizationId].every(Boolean)) {
    throw new Error("Staff sign-in monitor requires a dedicated synthetic account and its expected organization.");
  }

  const authHeaders = { apikey: publicKey, "Content-Type": "application/json" };
  const signIn = await post(fetcher, "Password sign-in", authOrigin + "/auth/v1/token?grant_type=password",
    authHeaders, JSON.stringify({ email, password }));
  const session = await result(signIn, "Password sign-in");
  if (typeof session?.access_token !== "string" || !session.access_token) {
    throw new Error("Password sign-in: no session received");
  }
  const authorization = { Authorization: "Bearer " + session.access_token };
  try {
    if (session.user?.id !== userId) throw new Error("Password sign-in: unexpected test account");
    report("Password sign-in: OK");

    const check = await post(fetcher, "Staff verification", hubOrigin + "/api/auth/profile", authorization);
    const { profile } = await result(check, "Staff verification") ?? {};
    if (profile?.user_id !== userId || profile.organization_id !== organizationId ||
        profile.role !== "Employee" || profile.is_active !== true || !profile.accepted_at) {
      throw new Error("Staff verification: unexpected test profile");
    }
    report("Staff verification: OK");
  } finally {
    try {
      const logout = await post(fetcher, "Test session cleanup", authOrigin + "/auth/v1/logout?scope=local",
        { ...authHeaders, ...authorization });
      if (!logout.ok) report("Test session cleanup: HTTP " + logout.status);
    } catch {
      report("Test session cleanup: request failed");
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    await checkStaffSignIn({
      email: process.env.HUB_MONITOR_EMAIL,
      password: process.env.HUB_MONITOR_PASSWORD,
      publicKey: process.env.HUB_MONITOR_SUPABASE_PUBLIC_KEY,
      userId: process.env.HUB_MONITOR_USER_ID,
      organizationId: process.env.HUB_MONITOR_ORGANIZATION_ID,
    });
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
