-- v0.8: content ideas carry an angle, and products can be saved from the page you are on (extension) or pasted by link.
-- Additive and safe to run more than once. Changes no existing rows.

-- The angle a creator takes on an idea (who it's for, why they'd buy); shown on the Week plan and the pipeline
alter table pipeline_items add column if not exists angle text check (length(angle) <= 500);

-- The price exactly as the shop showed it ("$19.99", "A$24.95 – A$29.95"), next to the number when one could be read
alter table products add column if not exists price_text text check (length(price_text) <= 60);

-- Looking a product up by its link (the same product saved twice becomes one)
create index if not exists products_library_url on products (library_id, lower(url)) where url is not null;

-- Saves a product, or finds the one already in the library with the same link (or, with no link, the same name),
-- fills in what was missing, and links it to a saved video when one is given. Runs as the member (security invoker),
-- so the row rules decide: owners and editors can, viewers and outsiders can't. Answers the product id and whether it
-- was new.
create or replace function save_product(p jsonb) returns jsonb
language plpgsql security invoker set search_path = public as $$
declare
  lib uuid := nullif(p->>'library_id', '')::uuid;
  nm text := left(nullif(btrim(regexp_replace(coalesce(p->>'name', ''), '\s+', ' ', 'g')), ''), 200);
  link text := nullif(btrim(coalesce(p->>'url', '')), '');
  ptext text := left(nullif(btrim(coalesce(p->>'price_text', '')), ''), 60);
  pnum numeric := case when coalesce(p->>'price', '') ~ '^\d{1,9}(\.\d{1,4})?$' then (p->>'price')::numeric end;
  cur text := upper(left(nullif(btrim(coalesce(p->>'currency', '')), ''), 3));
  shop text := left(nullif(btrim(coalesce(p->>'shop_name', '')), ''), 120);
  vid uuid := nullif(p->>'video_id', '')::uuid;
  pid uuid; is_new boolean := false;
begin
  if auth.uid() is null then raise exception 'login required' using errcode = 'VL401'; end if;
  if lib is null or nm is null then raise exception 'A product needs a library and a name' using errcode = 'VL400'; end if;
  if not coalesce(can_write(lib), false) then raise exception 'You can only view or are not in this library' using errcode = 'VL403'; end if;
  if link is not null and (link !~* '^https?://' or length(link) > 2048) then raise exception 'The product link must start with http:// or https://' using errcode = 'VL400'; end if;
  if cur is not null and cur !~ '^[A-Z]{3}$' then cur := null; end if;

  if link is not null then
    select id into pid from products where library_id = lib and lower(url) = lower(link) order by updated_at desc limit 1;
  else
    select id into pid from products where library_id = lib and url is null and lower(name) = lower(nm) order by updated_at desc limit 1;
  end if;

  if pid is null then
    insert into products (library_id, name, url, price, currency, price_text, shop_name)
    values (lib, nm, link, pnum, cur, ptext, shop) returning id into pid;
    is_new := true;
  else
    -- Only fill gaps: a name, price or shop someone typed is never overwritten by what a page shows later
    update products set price = coalesce(price, pnum), currency = coalesce(currency, cur), price_text = coalesce(price_text, ptext),
      shop_name = coalesce(shop_name, shop), updated_at = now()
    where id = pid;
  end if;

  if vid is not null then
    insert into video_products (library_id, video_id, product_id) values (lib, vid, pid) on conflict do nothing;
  end if;
  return jsonb_build_object('product_id', pid, 'created', is_new, 'linked', vid is not null);
end $$;
revoke all on function save_product(jsonb) from public;
grant execute on function save_product(jsonb) to authenticated;
