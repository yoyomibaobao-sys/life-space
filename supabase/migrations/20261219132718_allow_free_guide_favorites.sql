-- Saving an available guide is a personal preference, independent of paid storage.
-- Keep existing read/delete policies and all full-guide access checks unchanged.
alter policy user_plant_interests_insert_own on public.user_plant_interests
  to authenticated
  with check (
    user_id = (select auth.uid())
    and exists (
      select 1 from public.plant_species as plant
      where plant.id = user_plant_interests.species_id and plant.is_active
    )
  );

alter policy "guide interests owner add" on public.user_guide_interests
  to authenticated
  with check (
    user_id = (select auth.uid())
    and exists (
      select 1 from public.guide_entries as guide
      where guide.id = user_guide_interests.guide_id and guide.is_active
        and guide.source in ('preset', 'approved')
    )
  );
