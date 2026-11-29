-- One boolean query per line; each must return t. Replace with your own tables and bounds.
select count(*) >= 1 from users
select max(created_at) > now() - interval '2 days' from users
select not exists (select 1 from orders o left join users u on u.id = o.user_id where u.id is null)
