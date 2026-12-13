import "server-only";
import { getAuthenticatedRequestClient } from "@/lib/server/authenticated-request";
import { evaluateTiming, validInput } from "@/lib/server/planting-timing.mjs";

export const dynamic = "force-dynamic";

const fields = `
  id, common_name, scientific_name,
  plant_species_aliases(alias_name),
  plant_parameters!inner(edible_part, season_type, best_germ_temp_min, best_germ_temp_max,
    optimal_growth_temp_min, optimal_growth_temp_max, stop_low_temp, stop_high_temp,
    frost_damage_temp, lethal_low_temp, heat_scorch_temp, lethal_high_temp,
    photoperiod_type, critical_day_length_hours, photoperiod_trigger_stage,
    photoperiod_note, special_temperature_points),
  plant_growth_cycle!inner(germination_days, seedling_days, cycle_min, cycle_max, cycle_unit)
`;

function reply(data: unknown, status = 200) {
  return Response.json(data, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
}

export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  if (!validInput(body))
    return reply({ error: "请检查日期、气温及纬度。" }, 400);
  try {
    const session = await getAuthenticatedRequestClient(request);
    if (!session) return reply({ error: "请先登录后使用今日适种。" }, 401);
    const rows = [];
    const size = 100;
    for (let start = 0; ; start += size) {
      const { data, error } = await session.supabase
        .from("plant_species")
        .select(fields)
        .eq("is_active", true)
        .eq("category", "vegetable")
        .order("id")
        .range(start, start + size - 1);
      if (error || !data) throw new Error("guide_read_failed");
      for (const item of data) {
        const p = Array.isArray(item.plant_parameters)
          ? item.plant_parameters[0]
          : item.plant_parameters;
        const c = Array.isArray(item.plant_growth_cycle)
          ? item.plant_growth_cycle[0]
          : item.plant_growth_cycle;
        if (
          !p ||
          !c ||
          ![
            p.optimal_growth_temp_min,
            p.optimal_growth_temp_max,
            c.cycle_min,
            c.cycle_max,
          ].every(Number.isFinite) ||
          !["day", "year"].includes(c.cycle_unit)
        )
          continue;
        rows.push({
          id: item.id,
          n: item.common_name,
          aliases: [
            item.scientific_name,
            ...item.plant_species_aliases.map((a) => a.alias_name),
          ].filter(Boolean),
          e: p.edible_part ?? [],
          season: p.season_type ?? [],
          gm: p.best_germ_temp_min,
          gx: p.best_germ_temp_max,
          lo: p.optimal_growth_temp_min,
          hi: p.optimal_growth_temp_max,
          sl: p.stop_low_temp,
          sh: p.stop_high_temp,
          frost: p.frost_damage_temp,
          ll: p.lethal_low_temp,
          scorch: p.heat_scorch_temp,
          lh: p.lethal_high_temp,
          gd: c.germination_days,
          sd: c.seedling_days,
          d1: c.cycle_min,
          d2: c.cycle_max,
          u: c.cycle_unit,
          photo: p.photoperiod_type,
          crit: p.critical_day_length_hours,
          trigger: p.photoperiod_trigger_stage,
          pn: p.photoperiod_note,
          pts: Array.isArray(p.special_temperature_points)
            ? p.special_temperature_points
            : [],
        });
      }
      if (data.length < size) break;
    }
    if (!rows.length)
      return reply({ error: "当前指引库暂无可评估的蔬菜。" }, 422);
    return reply(evaluateTiming(body, rows));
  } catch {
    return reply({ error: "暂时无法读取种植指引，请稍后重试。" }, 503);
  }
}
