drop policy if exists "select_active_public_cards" on public.business_cards;

do $$ begin
  if to_regclass('public.public_business_cards') is not null then
    revoke select on public.public_business_cards from anon, authenticated;
  end if;
end $$;

select policyname from pg_policies
where schemaname = 'public' and tablename = 'business_cards' and cmd = 'SELECT';
