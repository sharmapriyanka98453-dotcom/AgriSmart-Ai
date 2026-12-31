/*
# SHEild AI — core schema (multi-user, auth-scoped)

1. Migration Type
- Drops legacy single-tenant tables (farms, crops, activities) from the
  previous project that used this database.

2. New Tables (all user-owned, RLS-scoped to auth.uid())
- `profiles`: one row per user, auto-created on signup via trigger.
  - id uuid PK = auth.users.id
  - full_name, phone (text), emergency_note (text)
  - created_at, updated_at
- `trusted_contacts`: the people to notify in an emergency.
  - id uuid PK, owner uuid -> auth.users
  - name, phone, relationship, is_primary bool, notes
- `emergency_alerts`: SOS activations.
  - id uuid PK, user_id -> auth.users
  - status: 'active' | 'resolved' | 'cancelled'
  - latitude/longitude (numeric), location_text, message
  - delivery: 'simulated' | 'sent' — honest flag of what actually happened
  - activated_at, resolved_at
- `journeys`: safe-journey tracking sessions.
  - id uuid PK, user_id -> auth.users
  - destination, dest_lat/dest_lng, contact_id -> trusted_contacts
  - status: 'active' | 'completed' | 'cancelled'
  - eta timestamptz, started_at, ended_at, sharing_enabled bool
- `journey_checkins`: check-in events on journeys.
  - id uuid PK, journey_id -> journeys cascade, user_id
  - checkin_type: 'started' | 'reminder' | 'arrived' | 'cancelled'
  - latitude/longitude, note, checked_in_at
- `safety_activity`: generic activity feed for insights.
  - id uuid PK, user_id, kind (alert/journey/checkin/profile),
    title, detail jsonb, occurred_at
- `user_preferences`: one row per user (trigger-created).
  - share_location_default bool, reminder_minutes int,
    notify_email bool, notify_sms_simulated bool, theme text

3. Security
- RLS enabled on every table. All policies scope to auth.uid() = owner
  column; anonymous (anon) users can do nothing.
- Grants: SELECT/INSERT/UPDATE/DELETE for authenticated only.
- Trigger `on_auth_user_created` creates profile + preferences rows
  after signup so the app always has them.

4. Notes
- No public exposure: anon has zero grants, satisfying "never expose
  sensitive user information through public queries".
- `service_role` (used by edge functions) bypasses RLS but still needs
  GRANTs; included for the tables server-side code may touch.
*/

DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema='public' AND table_name='farms') THEN
    DROP TABLE farms CASCADE;
  END IF;
END $$;

-- ---------- profiles ----------
CREATE TABLE IF NOT EXISTS profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  full_name text NOT NULL DEFAULT '',
  phone text NOT NULL DEFAULT '',
  emergency_note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- ---------- trusted contacts ----------
CREATE TABLE IF NOT EXISTS trusted_contacts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name text NOT NULL,
  phone text NOT NULL,
  relationship text NOT NULL DEFAULT 'Family',
  is_primary boolean NOT NULL DEFAULT false,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- ---------- emergency alerts ----------
CREATE TABLE IF NOT EXISTS emergency_alerts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','resolved','cancelled')),
  latitude numeric(9,6),
  longitude numeric(9,6),
  location_text text,
  message text NOT NULL DEFAULT 'I need help. This is my live location.',
  delivery text NOT NULL DEFAULT 'simulated' CHECK (delivery IN ('simulated','sent')),
  activated_at timestamptz NOT NULL DEFAULT now(),
  resolved_at timestamptz
);

-- ---------- journeys ----------
CREATE TABLE IF NOT EXISTS journeys (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  destination text NOT NULL,
  dest_lat numeric(9,6),
  dest_lng numeric(9,6),
  contact_id uuid REFERENCES trusted_contacts(id) ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','completed','cancelled')),
  eta timestamptz,
  sharing_enabled boolean NOT NULL DEFAULT true,
  started_at timestamptz NOT NULL DEFAULT now(),
  ended_at timestamptz
);

-- ---------- journey check-ins ----------
CREATE TABLE IF NOT EXISTS journey_checkins (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  journey_id uuid NOT NULL REFERENCES journeys(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  checkin_type text NOT NULL CHECK (checkin_type IN ('started','reminder','arrived','cancelled')),
  latitude numeric(9,6),
  longitude numeric(9,6),
  note text,
  checked_in_at timestamptz NOT NULL DEFAULT now()
);

-- ---------- safety activity ----------
CREATE TABLE IF NOT EXISTS safety_activity (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('alert','journey','checkin','profile')),
  title text NOT NULL,
  detail jsonb,
  occurred_at timestamptz NOT NULL DEFAULT now()
);

-- ---------- user preferences ----------
CREATE TABLE IF NOT EXISTS user_preferences (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  share_location_default boolean NOT NULL DEFAULT false,
  reminder_minutes integer NOT NULL DEFAULT 15 CHECK (reminder_minutes BETWEEN 1 AND 240),
  notify_email boolean NOT NULL DEFAULT true,
  notify_sms_simulated boolean NOT NULL DEFAULT true,
  theme text NOT NULL DEFAULT 'system' CHECK (theme IN ('light','dark','system')),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- ---------- indexes ----------
CREATE INDEX IF NOT EXISTS idx_contacts_owner ON trusted_contacts(owner);
CREATE INDEX IF NOT EXISTS idx_alerts_user ON emergency_alerts(user_id, activated_at DESC);
CREATE INDEX IF NOT EXISTS idx_journeys_user ON journeys(user_id, started_at DESC);
CREATE INDEX IF NOT EXISTS idx_checkins_journey ON journey_checkins(journey_id);
CREATE INDEX IF NOT EXISTS idx_activity_user ON safety_activity(user_id, occurred_at DESC);

-- ---------- RLS ----------
ALTER TABLE profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE trusted_contacts ENABLE ROW LEVEL SECURITY;
ALTER TABLE emergency_alerts ENABLE ROW LEVEL SECURITY;
ALTER TABLE journeys ENABLE ROW LEVEL SECURITY;
ALTER TABLE journey_checkins ENABLE ROW LEVEL SECURITY;
ALTER TABLE safety_activity ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_preferences ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE, DELETE ON profiles, trusted_contacts, emergency_alerts, journeys, journey_checkins, safety_activity, user_preferences TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON profiles, trusted_contacts, emergency_alerts, journeys, journey_checkins, safety_activity, user_preferences TO service_role;

-- profiles
DROP POLICY IF EXISTS "own profile select" ON profiles;
CREATE POLICY "own profile select" ON profiles FOR SELECT TO authenticated USING (auth.uid() = id);
DROP POLICY IF EXISTS "own profile insert" ON profiles;
CREATE POLICY "own profile insert" ON profiles FOR INSERT TO authenticated WITH CHECK (auth.uid() = id);
DROP POLICY IF EXISTS "own profile update" ON profiles;
CREATE POLICY "own profile update" ON profiles FOR UPDATE TO authenticated USING (auth.uid() = id) WITH CHECK (auth.uid() = id);

-- trusted contacts
DROP POLICY IF EXISTS "own contacts select" ON trusted_contacts;
CREATE POLICY "own contacts select" ON trusted_contacts FOR SELECT TO authenticated USING (auth.uid() = owner);
DROP POLICY IF EXISTS "own contacts insert" ON trusted_contacts;
CREATE POLICY "own contacts insert" ON trusted_contacts FOR INSERT TO authenticated WITH CHECK (auth.uid() = owner);
DROP POLICY IF EXISTS "own contacts update" ON trusted_contacts;
CREATE POLICY "own contacts update" ON trusted_contacts FOR UPDATE TO authenticated USING (auth.uid() = owner) WITH CHECK (auth.uid() = owner);
DROP POLICY IF EXISTS "own contacts delete" ON trusted_contacts;
CREATE POLICY "own contacts delete" ON trusted_contacts FOR DELETE TO authenticated USING (auth.uid() = owner);

-- emergency alerts
DROP POLICY IF EXISTS "own alerts select" ON emergency_alerts;
CREATE POLICY "own alerts select" ON emergency_alerts FOR SELECT TO authenticated USING (auth.uid() = user_id);
DROP POLICY IF EXISTS "own alerts insert" ON emergency_alerts;
CREATE POLICY "own alerts insert" ON emergency_alerts FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "own alerts update" ON emergency_alerts;
CREATE POLICY "own alerts update" ON emergency_alerts FOR UPDATE TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "own alerts delete" ON emergency_alerts;
CREATE POLICY "own alerts delete" ON emergency_alerts FOR DELETE TO authenticated USING (auth.uid() = user_id);

-- journeys
DROP POLICY IF EXISTS "own journeys select" ON journeys;
CREATE POLICY "own journeys select" ON journeys FOR SELECT TO authenticated USING (auth.uid() = user_id);
DROP POLICY IF EXISTS "own journeys insert" ON journeys;
CREATE POLICY "own journeys insert" ON journeys FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "own journeys update" ON journeys;
CREATE POLICY "own journeys update" ON journeys FOR UPDATE TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "own journeys delete" ON journeys;
CREATE POLICY "own journeys delete" ON journeys FOR DELETE TO authenticated USING (auth.uid() = user_id);

-- journey check-ins
DROP POLICY IF EXISTS "own checkins select" ON journey_checkins;
CREATE POLICY "own checkins select" ON journey_checkins FOR SELECT TO authenticated USING (auth.uid() = user_id);
DROP POLICY IF EXISTS "own checkins insert" ON journey_checkins;
CREATE POLICY "own checkins insert" ON journey_checkins FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "own checkins delete" ON journey_checkins;
CREATE POLICY "own checkins delete" ON journey_checkins FOR DELETE TO authenticated USING (auth.uid() = user_id);

-- safety activity
DROP POLICY IF EXISTS "own activity select" ON safety_activity;
CREATE POLICY "own activity select" ON safety_activity FOR SELECT TO authenticated USING (auth.uid() = user_id);
DROP POLICY IF EXISTS "own activity insert" ON safety_activity;
CREATE POLICY "own activity insert" ON safety_activity FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "own activity delete" ON safety_activity;
CREATE POLICY "own activity delete" ON safety_activity FOR DELETE TO authenticated USING (auth.uid() = user_id);

-- user preferences
DROP POLICY IF EXISTS "own prefs select" ON user_preferences;
CREATE POLICY "own prefs select" ON user_preferences FOR SELECT TO authenticated USING (auth.uid() = user_id);
DROP POLICY IF EXISTS "own prefs insert" ON user_preferences;
CREATE POLICY "own prefs insert" ON user_preferences FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "own prefs update" ON user_preferences;
CREATE POLICY "own prefs update" ON user_preferences FOR UPDATE TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

-- ---------- triggers: auto profile + prefs ----------
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.profiles (id, full_name, phone)
  VALUES (
    NEW.id,
    COALESCE(NEW.raw_user_meta_data->>'full_name', ''),
    COALESCE(NEW.raw_user_meta_data->>'phone', '')
  )
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.user_preferences (user_id)
  VALUES (NEW.id)
  ON CONFLICT (user_id) DO NOTHING;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
AFTER INSERT ON auth.users
FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

REVOKE EXECUTE ON FUNCTION public.handle_new_user() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.handle_new_user() TO service_role;
