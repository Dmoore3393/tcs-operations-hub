import { isOwnerAccessRole } from "@/lib/team-access";

export const RESPITE_PROVIDERS = { maxim: "Maxim Care", rcc: "RCC Respite" } as const;
export type Provider = keyof typeof RESPITE_PROVIDERS;

export function isRespiteAdministrator(profile: { full_name: string; role: string; is_active: boolean }) {
  return profile.is_active && isOwnerAccessRole(profile.role)
    && ["danielle moore", "jennifer thomason"].includes(profile.full_name.trim().toLowerCase());
}

export type RespiteChild = { id: string; name: string; hub_child_id: string | null };
export type Allocation = { child_id: string; provider: Provider; minutes: number };
export type CareSession = {
  id: string; child_id: string; provider: Provider; day: string; end_day: string | null;
  clock_in: string; clock_out: string | null; verified: boolean; updated_at: string; minutes: number;
};
export type RespiteMonth = {
  children: RespiteChild[];
  roster: { id: string; name: string }[];
  allocations: Allocation[];
  sessions: CareSession[];
  revision: string;
  submission: { prepared_at: string; emailed_on: string | null } | null;
  previousEmail: string | null;
};

export function pacificDate() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}

export function hourLabel(minutes: number) {
  const absolute = Math.abs(minutes);
  const hours = Math.floor(absolute / 60);
  const remainder = absolute % 60;
  return `${minutes < 0 ? "−" : ""}${hours}h${remainder ? ` ${remainder}m` : ""}`;
}
