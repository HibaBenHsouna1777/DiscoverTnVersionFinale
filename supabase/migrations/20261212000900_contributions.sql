-- Community contributions with moderation.
-- Locals and guides propose places as drafts and may edit their own drafts.
-- Only admins publish (status = 'published'). Photos can be attached to
-- one's own drafts.

create policy contributor_read on app.places for select to authenticated
  using (created_by = (select auth.uid()));

create policy contributor_insert on app.places for insert to authenticated
  with check (
    created_by = (select auth.uid())
    and status in ('draft', 'in_review')
    and owner_account_id is null
    and ((select private.has_role('local')) or (select private.has_role('guide'))));

create policy contributor_edit on app.places for update to authenticated
  using (created_by = (select auth.uid()) and status in ('draft', 'in_review'))
  with check (created_by = (select auth.uid()) and status in ('draft', 'in_review'));

-- Column guard, now aware of contributors: on their own drafts they may edit
-- everything except ownership fields; owners of claimed listings keep the
-- narrower set; admins and server code are not limited.
create or replace function private.guard_place_update() returns trigger
language plpgsql
set search_path = ''
as $$
declare
  owner_editable constant text[] := array['description', 'phone', 'website', 'opening_hours',
                                          'avg_price_tnd', 'attributes', 'updated_at', 'search'];
  locked constant text[] := array['owner_account_id', 'created_by', 'rating_avg', 'rating_count', 'quality_score'];
begin
  if current_user <> 'authenticated' or private.is_admin() then
    return new;
  end if;
  if old.created_by = auth.uid() and old.status in ('draft', 'in_review') then
    if exists (select 1 from unnest(locked) c where to_jsonb(new)->c is distinct from to_jsonb(old)->c) then
      raise exception 'contributors cannot change ownership or ratings' using errcode = '42501';
    end if;
    return new;
  end if;
  if (to_jsonb(new) - owner_editable) is distinct from (to_jsonb(old) - owner_editable) then
    raise exception 'owners may only edit description, contact details, hours, price and attributes'
      using errcode = '42501';
  end if;
  return new;
end $$;

-- The embedding queue trigger must run with its own rights: callers write
-- places, never the job queue itself (without this, any non-admin insert or
-- rename of a place failed with "permission denied for table embedding_jobs").
alter function private.enqueue_embedding() security definer;

-- Photos: contributors on their own drafts.
grant insert, delete on app.media to authenticated;
create policy contributor_media on app.media for insert to authenticated
  with check (
    uploaded_by = (select auth.uid())
    and place_id is not null
    and exists (select 1 from app.places p
                where p.id = place_id and p.created_by = (select auth.uid()) and p.status in ('draft', 'in_review')));
create policy contributor_media_delete on app.media for delete to authenticated
  using (uploaded_by = (select auth.uid())
         and exists (select 1 from app.places p
                     where p.id = place_id and p.created_by = (select auth.uid()) and p.status in ('draft', 'in_review')));

-- Moderation queue for admins, newest first.
create index places_review_queue on app.places (created_at desc) where status = 'in_review';
