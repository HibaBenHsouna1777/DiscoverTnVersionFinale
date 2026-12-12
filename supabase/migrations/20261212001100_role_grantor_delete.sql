-- Deleting an admin must not be blocked by the roles they once granted:
-- keep the grant, forget who made it.
alter table app.user_roles
  drop constraint user_roles_granted_by_fkey,
  add constraint user_roles_granted_by_fkey
    foreign key (granted_by) references auth.users (id) on delete set null;
