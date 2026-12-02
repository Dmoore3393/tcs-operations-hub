import { locationFromSlug, normalizeLocation } from "@/lib/location-config";
import { requireStaff, staffErrorResponse } from "@/lib/server/require-staff";
import { normalizeTourLead } from "@/lib/tour-board";

const pacificClock = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "America/Los_Angeles",
  year: "numeric", month: "2-digit", day: "2-digit",
  hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});

export async function GET(request: Request) {
  try {
    const { admin, profile, isOwner } = await requireStaff(request);
    const { data: sites, error: sitesError } = await admin.from("locations")
      .select("id,slug,name")
      .eq("organization_id", profile.organization_id)
      .eq("is_active", true);
    if (sitesError) throw sitesError;

    const allowed = new Set(profile.locations.map(normalizeLocation));
    const allSites = isOwner || profile.locations.includes("All Locations");
    const visibleSites = new Map(sites.filter(site => {
      const key = locationFromSlug(site.slug) ?? normalizeLocation(site.name);
      return allSites || (key !== "All Locations" && allowed.has(key));
    }).map(site => [site.id, site.name]));

    const tours: { location: string; scheduledAt: string }[] = [];
    const now = pacificClock.format(new Date()).replace(" ", "T");
    const pageSize = 200;
    for (let offset = 0; visibleSites.size; offset += pageSize) {
      const { data: leads, error } = await admin.from("enrollment_leads")
        .select("location_id,record_data")
        .eq("organization_id", profile.organization_id)
        .in("location_id", [...visibleSites.keys()])
        .order("id")
        .range(offset, offset + pageSize - 1);
      if (error) throw error;
      for (const row of leads) {
        const location = visibleSites.get(row.location_id);
        if (!location) continue;
        const lead = normalizeTourLead((row.record_data ?? {}) as Parameters<typeof normalizeTourLead>[0]);
        for (const visit of lead.tourHistory) {
          const scheduledAt = visit.scheduledAt.slice(0, 16);
          if (visit.status === "Scheduled" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(scheduledAt) && scheduledAt >= now) {
            tours.push({ location, scheduledAt });
          }
        }
      }
      if (leads.length < pageSize) break;
    }
    tours.sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt) || a.location.localeCompare(b.location));
    return Response.json({ tours }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    if (error instanceof Response) return staffErrorResponse(error);
    return Response.json({ error: "Could not load upcoming tours." }, { status: 500 });
  }
}
