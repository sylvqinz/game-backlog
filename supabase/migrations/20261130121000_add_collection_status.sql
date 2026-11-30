alter table public.games
add column if not exists collection_status text not null default 'none';

do $$
begin
  if exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'games'
      and column_name = 'to_buy'
  ) then
    execute $migration$
      update public.games
      set collection_status = 'wanted'
      where to_buy = true and collection_status = 'none'
    $migration$;
  end if;
end
$$;

alter table public.games
drop constraint if exists games_collection_status_check;

alter table public.games
add constraint games_collection_status_check
check (collection_status in ('none', 'wanted', 'owned'));
