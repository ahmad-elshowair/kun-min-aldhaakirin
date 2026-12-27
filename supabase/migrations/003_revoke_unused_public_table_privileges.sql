-- Revoke unused DDL/maintenance table privileges from public roles.
-- Neither anon nor authenticated needs foreign-key creation, trigger
-- attachment, or VACUUM/ANALYZE maintenance on read-only v2 tables.
-- SELECT and RLS policies stay untouched.

REVOKE REFERENCES, TRIGGER, MAINTAIN
  ON TABLE public.adhkar, public.types, public.adhkar_types
  FROM PUBLIC, anon, authenticated;