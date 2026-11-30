update public.games
set collection_status = 'wanted'
where upper(trim(support)) in ('PS1', 'PS2', 'PS3')
   or (
     trim(support) = ''
     and upper(trim(platform)) in ('PS1', 'PS2', 'PS3')
   );
