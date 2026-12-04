export const ACCESS_ROLES = ["Owner / Admin", "Location Licensee", "Employee"] as const;

export type AccessRole = (typeof ACCESS_ROLES)[number];

export const EMPLOYEE_PERMISSION_OPTIONS = [
  {key:"maintenance_view",label:"Maintenance — view only",description:"See maintenance tickets, assignments, priorities, due dates and completion updates for assigned locations. Cannot create or change tickets."},
  {key:"maintenance_manage",label:"Maintenance — manage tickets",description:"Update and complete existing maintenance tickets at assigned locations. New issues go through the licensee or administration. Does not grant access to child records or schedule approvals."},
  {
    key: "children_basic",
    label: "Children & care alerts",
    description: "View assigned-location child names, schedules, allergies, and care instructions needed for supervision.",
  },
  {
    key: "daily_care",
    label: "Daily Care",
    description: "Record meals, bottles, diaper changes, potty progress, rest, and daily notes.",
  },
  {
    key: "meals",
    label: "Meals & Menus",
    description: "Record what was served and what children ate at assigned locations.",
  },
  {
    key: "shift_reports",
    label: "Opening & Closing Reports",
    description: "Complete internal opening, closing, and shift-handoff reports.",
  },
  {
    key: "work_plans",
    label: "Work Plans",
    description: "View assigned tasks and add staff initials as tasks are completed.",
  },
  {
    key: "schedules",
    label: "Schedules & Attendance",
    description: "View child schedules and attendance. Only licensees, Danielle and Jennifer approve or change child care schedules.",
  },
  {
    key: "ratios",
    label: "Ratios",
    description: "View daily ratio plans and printable ratio images for assigned locations.",
  },
  {
    key: "transportation",
    label: "Transportation",
    description: "View routes, schools, vehicles, and complete vehicle-readiness tasks.",
  },
  {
    key: "health_safety",
    label: "Health & Safety",
    description: "View care alerts and create incident, illness, medication, and safety entries.",
  },
  {
    key: "student_store",
    label: "Student Store & Gator Cash",
    description: "Open assigned-location Gator Profiles, award Gator Cash, help children complete job applications, assign jobs, and ring up store purchases.",
  },
  {
    key: "printables",
    label: "Printable Studio",
    description: "Create approved printable ratio, menu, work-plan, notice, and transportation graphics from accessible records.",
  },
  {
    key: "ai_assistant",
    label: "TCS AI Assistant",
    description: "Use the private AI workspace with only the records and locations already included in the employee’s access.",
  },
] as const;

export type EmployeePermission = (typeof EMPLOYEE_PERMISSION_OPTIONS)[number]["key"];

export const DEFAULT_EMPLOYEE_PERMISSIONS: EmployeePermission[] = [
  "children_basic",
  "daily_care",
  "meals",
  "shift_reports",
  "work_plans",
  "schedules",
  "ratios",
  "transportation",
  "health_safety",
];

const ownerRoleNames = new Set([
  "owner / admin",
  "owner/admin",
  "owner / director",
  "administrator",
  "admin",
  "director",
  "corporate / admin",
  "corporate admin",
  "operations admin",
]);

const licenseeRoleNames = new Set([
  "location licensee",
  "licensee",
  "licensee/admin",
  "licensee / admin",
]);

const employeeRoleNames = new Set([
  "employee",
  "teacher",
  "driver",
  "teacher in training",
  "scanning support",
]);

export function normalizeAccessRole(role = "") {
  return role.trim().toLowerCase();
}

export function isOwnerAccessRole(role = "") {
  return ownerRoleNames.has(normalizeAccessRole(role));
}

export function isLicenseeAccessRole(role = "") {
  return licenseeRoleNames.has(normalizeAccessRole(role));
}

export function isEmployeeAccessRole(role = "") {
  return employeeRoleNames.has(normalizeAccessRole(role));
}

export function isSupportedAccessRole(role = "") {
  return isOwnerAccessRole(role) || isLicenseeAccessRole(role) || isEmployeeAccessRole(role);
}

export function canonicalAccessRole(role = ""): AccessRole {
  if (isOwnerAccessRole(role)) return "Owner / Admin";
  if (isLicenseeAccessRole(role)) return "Location Licensee";
  return "Employee";
}

export function sanitizeEmployeePermissions(values: string[] | undefined | null): EmployeePermission[] {
  const allowed = new Set<EmployeePermission>(EMPLOYEE_PERMISSION_OPTIONS.map((item) => item.key));
  return [...new Set<EmployeePermission>([...(values ?? []).filter((value): value is EmployeePermission => allowed.has(value as EmployeePermission)), "transportation"])];
}

export const ROLE_PERMISSION_SUMMARIES: Record<AccessRole, string[]> = {
  "Owner / Admin": [
    "Full access to every Hub page and every location",
    "Invite Owner/Admin, Licensee, and Employee accounts by email",
    "Change roles, assigned locations, employee permissions, and account status",
    "Manage location colors, capacities, settings, and security controls",
    "Complete every step of the Timesheet workflow",
  ],
  "Location Licensee": [
    "Main location remains the priority; switch to other open TCS locations when providing backup",
    "Children, schedules, ratios, meals, KidKare, internal reports, employee/child files, transportation fees, enrollment, digital forms, compliance, work plans, Student Store, and location Team Store rewards",
    "Create maintenance tickets and support day-to-day operations at open TCS locations",
    "No Team Access, global Settings, role management or company training setup",
  ],
  Employee: [
    "Usual work locations stay recorded; switch to any open TCS location when covering there",
    "Only sees the operational tools individually approved by an Owner/Admin, plus the Team Store, Training Center, Employee Lounge, and Bulletin Board",
    "No Team Access, global Settings, role management, security controls, or company-wide administration",
    "No KidKare or Timesheet access; those tools are limited to Owner/Admin and Location Licensee accounts",
    "No transportation billing, confidential employee files, or confidential child files",
    "No parent or family portal access",
  ],
};

const routePermissionMap: Record<string, EmployeePermission> = {
  "/children": "children_basic",
  "/children/import-brightwheel": "children_basic",
  "/attendance": "schedules",
  "/child-schedules": "schedules",
  "/child-schedules/regular": "schedules",
  "/family-care-calendar": "schedules",
  "/weekly-checkins": "daily_care",
  "/child-photos": "daily_care",
  "/daily-care": "daily_care",
  "/meals": "meals",
  "/shift-reports": "shift_reports",
  "/work-plans": "work_plans",
  "/ratios": "ratios",
  "/transportation": "transportation",
  "/transportation-v2": "transportation",
  "/health-safety": "health_safety",
  "/maintenance": "health_safety",
  "/student-store": "student_store",
  "/print-studio": "printables",
  "/ai-director": "ai_assistant",
};

const employeeAlwaysAllowedRoutes = new Set(["/", "/communications", "/employee-lounge", "/employee-bulletin", "/team-store", "/training-center", "/notifications", "/time-clock", "/time-clock/scan", "/time-off", "/my-schedule", "/employee-checkins", "/staff-onboarding", "/organization", "/login", "/accept-invite"]);

export function employeeCanAccessRoute(permissions: string[], pathname: string) {
  if (employeeAlwaysAllowedRoutes.has(pathname)) return true;
  if(pathname==="/transportation-arrivals")return hasAnyPermission(permissions,["transportation","children_basic","daily_care","schedules","ratios"]);
  if(pathname==="/maintenance")return hasAnyPermission(permissions,["maintenance_view","maintenance_manage","health_safety"]);
  if (pathname === "/family-care-calendar") {
    return hasAnyPermission(permissions, ["schedules", "ratios"]);
  }
  if (pathname === "/weekly-checkins" || pathname === "/child-photos") {
    return hasAnyPermission(permissions, ["daily_care", "children_basic"]);
  }
  if (pathname === "/emergency-cards") {
    return hasAnyPermission(permissions, ["children_basic", "transportation", "health_safety"]);
  }
  const required = routePermissionMap[pathname];
  return required ? permissions.includes(required) : false;
}

function hasAnyPermission(permissions: string[], required: EmployeePermission[]) {
  return required.some((permission) => permissions.includes(permission));
}

export function employeeCanReadState(permissions: string[], stateKey: string) {
  switch (stateKey) {
    case "tcs-employee-bulletin-v1":
    case "tcs-team-rewards-v1":
    case "tcs-team-reward-orders-v1":
    case "tcs-team-xp-ledger-v1":
    case "tcs-team-trainings-v1":
    case "tcs-team-training-completions-v1":
      return true;
    case "tcs-store-products-v1":
    case "tcs-gator-ledger-v1":
    case "tcs-store-orders-v1":
    case "tcs-student-jobs-v1":
    case "tcs-job-applications-v1":
    case "tcs-job-assignments-v1":
      return permissions.includes("student_store");
    case "tcs-children-v1":
      return hasAnyPermission(permissions, ["children_basic", "daily_care", "meals", "schedules", "ratios", "transportation", "health_safety", "student_store"]);
    case "tcs-child-schedules-v2":
      return hasAnyPermission(permissions, ["schedules", "meals", "ratios", "transportation", "student_store"]);
    case "tcs-daily-care-v1":
      return hasAnyPermission(permissions, ["daily_care", "meals", "shift_reports"]);
    case "tcs-meal-services-v1":
    case "tcs-weekly-menus-v1":
    case "tcs-food-presets-v1":
    case "tcs-nutrition-rules-v1":
      return hasAnyPermission(permissions, ["meals", "daily_care"]);
    case "tcs-shift-handoffs-v1":
    case "tcs-shift-reports-v1":
      return permissions.includes("shift_reports");
    case "tcs-work-tasks":
      return permissions.includes("work_plans");
    case "tcs-routes":
    case "tcs-schools-v2":
    case "tcs-vehicles-v2":
    case "tcs-vehicle-readiness-v2":
      return permissions.includes("transportation");
    case "tcs-health-safety-v1":
      return hasAnyPermission(permissions, ["health_safety", "shift_reports"]);
    case "tcs-maintenance-tickets-v1":
      return hasAnyPermission(permissions,["maintenance_view","maintenance_manage","health_safety"]);
    case "tcs-location-hours-v2":
    case "tcs-shifts":
      return permissions.includes("ratios");
    default:
      return false;
  }
}

export function employeeCanWriteState(permissions: string[], stateKey: string) {
  switch (stateKey) {
    case "tcs-team-reward-orders-v1":
    case "tcs-team-xp-ledger-v1":
    case "tcs-team-training-completions-v1":
      return true;
    case "tcs-team-rewards-v1":
    case "tcs-team-trainings-v1":
      return false;
    case "tcs-store-products-v1":
    case "tcs-gator-ledger-v1":
    case "tcs-store-orders-v1":
    case "tcs-student-jobs-v1":
    case "tcs-job-applications-v1":
    case "tcs-job-assignments-v1":
      return permissions.includes("student_store");
    case "tcs-daily-care-v1":
      return hasAnyPermission(permissions, ["daily_care", "meals"]);
    case "tcs-meal-services-v1":
    case "tcs-weekly-menus-v1":
    case "tcs-food-presets-v1":
    case "tcs-nutrition-rules-v1":
      return permissions.includes("meals");
    case "tcs-child-schedules-v2":
      return false;
    case "tcs-shift-handoffs-v1":
    case "tcs-shift-reports-v1":
      return permissions.includes("shift_reports");
    case "tcs-work-tasks":
      return permissions.includes("work_plans");
    case "tcs-routes":
    case "tcs-vehicle-readiness-v2":
      return permissions.includes("transportation");
    case "tcs-health-safety-v1":
      return permissions.includes("health_safety");
    case "tcs-maintenance-tickets-v1":
      return permissions.includes("maintenance_manage");
    default:
      return false;
  }
}

export type TeamAccessAccount = {
  contact: import("@/lib/staff-contact").StaffContactDetails;
  user_id: string;
  email: string;
  full_name: string;
  role: string;
  lane_profile_id: string | null;
  job_title: string | null;
  secondary_title: string | null;
  lane_level: number | null;
  lane_group: string | null;
  reports_to_label: string | null;
  locations: string[];
  permissions: string[];
  is_active: boolean;
  organization_id: string;
  invited_at: string | null;
  accepted_at: string | null;
  last_sign_in_at: string | null;
  created_at: string | null;
  status: "Invite Pending" | "Active" | "Paused";
};

export function toggleEmployeePermission(permissions:string[],permission:string){
 if(permissions.includes(permission))return permissions.filter(value=>value!==permission);
 const other=permission==='maintenance_view'?'maintenance_manage':permission==='maintenance_manage'?'maintenance_view':'';
 return [...permissions.filter(value=>value!==other),permission];
}

/** Match Transportation's role access when offering active accounts as drivers. */
export function canAssignTransportationAccount(account:{role:string;permissions?:readonly string[]|null;is_active:boolean}){
  return account.is_active&&(isOwnerAccessRole(account.role)||isLicenseeAccessRole(account.role)||Boolean(account.permissions?.includes("transportation")));
}

/** Private pilot: role alone never grants access to unannounced inspection records. */
export function canUsePopUpInspections(profile:{user_id?:string;is_active?:boolean}|null){
 return Boolean(profile?.is_active&&['3b54f183-564a-40fa-87f2-3c515d526623','50abd10b-2b24-47d4-ade2-8b0031530aac','71b134f9-cb66-43ed-8c45-f71d85de21df'].includes(profile.user_id||''));
}
