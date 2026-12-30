-- Add an optional district to the existing coarse project JSON.
-- Existing city values are kept verbatim: no inferred city/district splits.
-- Legacy city-only JSON remains valid. The new picker always sends district_name
-- (possibly empty), and that shape must contain a first-level region and city.
begin;

create or replace function private.is_valid_planting_region(p_region jsonb)
returns boolean language plpgsql immutable security invoker set search_path = ''
as $$
declare pair record;
begin
  if p_region is null or jsonb_typeof(p_region) <> 'object' then return false; end if;
  if p_region - array['country_code','country_name','region_name','city_name','district_name'] <> '{}'::jsonb then return false; end if;
  for pair in select key, value from jsonb_each(p_region) loop
    if jsonb_typeof(pair.value) <> 'string' or length(pair.value #>> '{}') > 80
      or (pair.value #>> '{}') ~ '[[:cntrl:]]' then return false; end if;
  end loop;
  return coalesce((p_region->>'country_code') ~ '^([A-Z]{2}|OTHER)$'
    and length(trim(p_region->>'city_name')) > 0
    and (not (p_region ? 'district_name') or length(trim(p_region->>'region_name')) > 0)
    and ((p_region->>'country_code') <> 'OTHER' or length(trim(p_region->>'country_name')) > 0), false);
end;
$$;

comment on column public.archives.planting_region is 'Coarse country/state/city and optional district. New picker requires the first three fields; legacy city-only JSON stays valid. Globe aggregation stops at the city level. Follows archive visibility; never contains record GPS or street addresses.';
commit;
