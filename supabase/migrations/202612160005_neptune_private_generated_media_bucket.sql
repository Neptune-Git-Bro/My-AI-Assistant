insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('neptune-generated-media', 'neptune-generated-media', false, 10485760, array['image/png','image/jpeg'])
on conflict (id) do update
set public = false,
    file_size_limit = 10485760,
    allowed_mime_types = array['image/png','image/jpeg'];