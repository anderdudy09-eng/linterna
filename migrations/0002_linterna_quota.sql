create table if not exists linterna_quota (
  bucket text not null,
  day text not null,
  used integer not null default 0,
  primary key (bucket, day)
);
