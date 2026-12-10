import { readAccessCheck } from "@/lib/access-check";
import { withRequestTimeout } from "@/lib/request-timeout";

export class StaffAccessUnavailable extends Error {
  constructor(cause?: unknown) {
    super("Staff verification is temporarily unavailable. Please retry in a moment.", { cause });
  }
}

/** Bound the response headers and body together. */
export async function requestStaffProfile<T>(token: string, timeoutMs = 30_000): Promise<{ profile: T }> {
  let responseStatus: number | undefined;
  try {
    return await withRequestTimeout(async signal => {
      const response = await fetch("/api/auth/profile", {
        method: "POST",
        cache: "no-store",
        signal,
        headers: { Accept: "application/json", Authorization: `Bearer ${token}`, "Cache-Control": "no-cache" },
      });
      responseStatus = response.status;
      return readAccessCheck<{ profile: T }>(response, "Staff access check", data => Boolean(
        data.profile && typeof data.profile === "object" &&
        "user_id" in data.profile && typeof data.profile.user_id === "string"
      ));
    }, timeoutMs);
  } catch (error) {
    const stalledSuccess = responseStatus === 200 && error instanceof Error &&
      error.message.startsWith("The connection is taking too long.");
    if (responseStatus === undefined || responseStatus === 408 || responseStatus === 429 ||
        responseStatus >= 500 || stalledSuccess) {
      throw new StaffAccessUnavailable(error);
    }
    throw error;
  }
}

export async function retryStaffProfile<T>(
  check: () => Promise<T>,
  isCurrent: () => boolean,
  onRetry: () => void,
): Promise<T | undefined> {
  for (const delay of [750, 2_000, null]) {
    if (!isCurrent()) return;
    try {
      return await check();
    } catch (error) {
      if (!isCurrent()) return;
      if (!(error instanceof StaffAccessUnavailable) || delay === null) throw error;
      onRetry();
      await new Promise(resolve => setTimeout(resolve, delay));
    }
  }
}
