import { useCallback, useEffect, useState } from 'react';
import { supabase } from './supabase';
import type { Profile, UserPreferences } from './auth';

export interface TrustedContact {
  id: string;
  owner: string;
  name: string;
  phone: string;
  relationship: string;
  is_primary: boolean;
  notes: string | null;
  created_at: string;
}

export interface EmergencyAlert {
  id: string;
  user_id: string;
  status: 'active' | 'resolved' | 'cancelled';
  latitude: number | null;
  longitude: number | null;
  location_text: string | null;
  message: string;
  delivery: 'simulated' | 'sent';
  activated_at: string;
  resolved_at: string | null;
}

export interface Journey {
  id: string;
  user_id: string;
  destination: string;
  dest_lat: number | null;
  dest_lng: number | null;
  contact_id: string | null;
  status: 'active' | 'completed' | 'cancelled';
  eta: string | null;
  sharing_enabled: boolean;
  started_at: string;
  ended_at: string | null;
}

export interface JourneyCheckin {
  id: string;
  journey_id: string;
  user_id: string;
  checkin_type: 'started' | 'reminder' | 'arrived' | 'cancelled';
  latitude: number | null;
  longitude: number | null;
  note: string | null;
  checked_in_at: string;
}

export interface SafetyActivity {
  id: string;
  user_id: string;
  kind: 'alert' | 'journey' | 'checkin' | 'profile';
  title: string;
  detail: Record<string, unknown> | null;
  occurred_at: string;
}

export interface NewContact {
  name: string;
  phone: string;
  relationship: string;
  is_primary: boolean;
  notes: string | null;
}

function msg(err: unknown): string {
  return err instanceof Error ? err.message : 'Something went wrong. Please try again.';
}

/* ---------- trusted contacts ---------- */

export function useContacts() {
  const [contacts, setContacts] = useState<TrustedContact[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    const { data, error: err } = await supabase
      .from('trusted_contacts')
      .select('*')
      .order('is_primary', { ascending: false })
      .order('created_at', { ascending: false });
    if (err) {
      setError(err.message);
      setContacts([]);
    } else {
      setContacts((data ?? []) as TrustedContact[]);
      setError(null);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const add = useCallback(
    async (c: NewContact): Promise<string | null> => {
      if (c.is_primary) {
        await supabase.from('trusted_contacts').update({ is_primary: false }).eq('is_primary', true);
      }
      const { error: err } = await supabase.from('trusted_contacts').insert(c);
      if (err) return msg(err);
      await load();
      return null;
    },
    [load],
  );

  const update = useCallback(
    async (id: string, c: NewContact): Promise<string | null> => {
      if (c.is_primary) {
        await supabase.from('trusted_contacts').update({ is_primary: false }).eq('is_primary', true);
      }
      const { error: err } = await supabase.from('trusted_contacts').update(c).eq('id', id);
      if (err) return msg(err);
      await load();
      return null;
    },
    [load],
  );

  const remove = useCallback(
    async (id: string): Promise<string | null> => {
      const { error: err } = await supabase.from('trusted_contacts').delete().eq('id', id);
      if (err) return msg(err);
      await load();
      return null;
    },
    [load],
  );

  return { contacts, loading, error, reload: load, add, update, remove };
}

/* ---------- emergency alerts ---------- */

export function useAlerts() {
  const [alerts, setAlerts] = useState<EmergencyAlert[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    const { data, error: err } = await supabase
      .from('emergency_alerts')
      .select('*')
      .order('activated_at', { ascending: false })
      .limit(100);
    if (err) {
      setError(err.message);
      setAlerts([]);
    } else {
      setAlerts((data ?? []) as EmergencyAlert[]);
      setError(null);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const activate = useCallback(
    async (a: {
      latitude: number | null;
      longitude: number | null;
      location_text: string | null;
      message: string;
      delivery: 'simulated' | 'sent';
    }): Promise<string | null> => {
      const { data, error: err } = await supabase
        .from('emergency_alerts')
        .insert({ ...a, status: 'active' })
        .select()
        .maybeSingle();
      if (err) return msg(err);
      await supabase.from('safety_activity').insert({
        kind: 'alert',
        title: 'Emergency SOS activated',
        detail: { delivery: a.delivery, location_text: a.location_text },
      });
      if (data) setAlerts((prev) => [data as EmergencyAlert, ...prev]);
      return null;
    },
    [],
  );

  const resolve = useCallback(
    async (id: string, status: 'resolved' | 'cancelled'): Promise<string | null> => {
      const { error: err } = await supabase
        .from('emergency_alerts')
        .update({ status, resolved_at: new Date().toISOString() })
        .eq('id', id);
      if (err) return msg(err);
      await supabase.from('safety_activity').insert({
        kind: 'alert',
        title: status === 'resolved' ? 'Emergency marked resolved' : 'Emergency cancelled',
      });
      await load();
      return null;
    },
    [load],
  );

  return { alerts, loading, error, reload: load, activate, resolve };
}

/* ---------- journeys + checkins ---------- */

export function useJourneys() {
  const [journeys, setJourneys] = useState<Journey[]>([]);
  const [checkins, setCheckins] = useState<JourneyCheckin[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    const [jRes, cRes] = await Promise.all([
      supabase.from('journeys').select('*').order('started_at', { ascending: false }).limit(100),
      supabase.from('journey_checkins').select('*').order('checked_in_at', { ascending: false }).limit(200),
    ]);
    if (jRes.error) setError(jRes.error.message);
    else setError(null);
    setJourneys((jRes.data ?? []) as Journey[]);
    setCheckins((cRes.data ?? []) as JourneyCheckin[]);
    setLoading(false);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const start = useCallback(
    async (j: {
      destination: string;
      dest_lat: number | null;
      dest_lng: number | null;
      contact_id: string | null;
      eta: string | null;
      sharing_enabled: boolean;
      startLat: number | null;
      startLng: number | null;
    }): Promise<string | null> => {
      const { data, error: err } = await supabase
        .from('journeys')
        .insert({
          destination: j.destination,
          dest_lat: j.dest_lat,
          dest_lng: j.dest_lng,
          contact_id: j.contact_id,
          eta: j.eta,
          sharing_enabled: j.sharing_enabled,
          status: 'active',
        })
        .select()
        .maybeSingle();
      if (err) return msg(err);
      if (data) {
        const journey = data as Journey;
        await supabase.from('journey_checkins').insert({
          journey_id: journey.id,
          checkin_type: 'started',
          latitude: j.startLat,
          longitude: j.startLng,
          note: `Journey to ${j.destination} started`,
        });
        await supabase.from('safety_activity').insert({
          kind: 'journey',
          title: `Journey started: ${j.destination}`,
        });
      }
      await load();
      return null;
    },
    [load],
  );

  const checkin = useCallback(
    async (journeyId: string, type: JourneyCheckin['checkin_type'], lat: number | null, lng: number | null, note: string | null): Promise<string | null> => {
      const { error: err } = await supabase.from('journey_checkins').insert({
        journey_id: journeyId,
        checkin_type: type,
        latitude: lat,
        longitude: lng,
        note,
      });
      if (err) return msg(err);
      await supabase.from('safety_activity').insert({
        kind: 'checkin',
        title:
          type === 'arrived'
            ? 'Checked in — arrived safely'
            : type === 'reminder'
              ? 'Arrival reminder sent'
              : 'Journey check-in',
      });
      await load();
      return null;
    },
    [load],
  );

  const end = useCallback(
    async (journeyId: string, status: 'completed' | 'cancelled'): Promise<string | null> => {
      const { error: err } = await supabase
        .from('journeys')
        .update({ status, ended_at: new Date().toISOString(), sharing_enabled: false })
        .eq('id', journeyId);
      if (err) return msg(err);
      await supabase.from('journey_checkins').insert({
        journey_id: journeyId,
        checkin_type: status === 'completed' ? 'arrived' : 'cancelled',
        note: status === 'completed' ? 'Arrived and ended sharing' : 'Journey cancelled',
      });
      await supabase.from('safety_activity').insert({
        kind: 'journey',
        title: status === 'completed' ? 'Journey completed' : 'Journey cancelled',
      });
      await load();
      return null;
    },
    [load],
  );

  return { journeys, checkins, loading, error, reload: load, start, checkin, end };
}

/* ---------- safety activity ---------- */

export function useActivity() {
  const [activity, setActivity] = useState<SafetyActivity[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    const { data, error: err } = await supabase
      .from('safety_activity')
      .select('*')
      .order('occurred_at', { ascending: false })
      .limit(60);
    if (err) {
      setError(err.message);
      setActivity([]);
    } else {
      setActivity((data ?? []) as SafetyActivity[]);
      setError(null);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  return { activity, loading, error, reload: load };
}

/* ---------- re-export types used elsewhere ---------- */
export type { Profile, UserPreferences };
