export interface ActiveGuestProfile {
  id: string;
  guest_name: string;
  host_member_id: string;
  added_on: string;
  active: boolean;
}

const GUEST_PROFILES_KEY = 'messflow_active_guest_profiles_v1';

export function loadGuestProfiles(): ActiveGuestProfile[] {
  try {
    const raw = window.localStorage.getItem(GUEST_PROFILES_KEY);
    return raw ? (JSON.parse(raw) as ActiveGuestProfile[]) : [];
  } catch {
    return [];
  }
}

export function saveGuestProfiles(list: ActiveGuestProfile[]): void {
  try {
    window.localStorage.setItem(GUEST_PROFILES_KEY, JSON.stringify(list));
  } catch {
    // ignore storage errors
  }
}

export function addGuestProfile(guest_name: string, host_member_id: string): ActiveGuestProfile[] {
  const list = loadGuestProfiles();
  const cleanName = guest_name.trim();
  const existing = list.find(
    (g) =>
      g.guest_name.toLowerCase() === cleanName.toLowerCase() &&
      g.host_member_id === host_member_id,
  );
  let next: ActiveGuestProfile[];
  if (existing) {
    next = list.map((g) => (g.id === existing.id ? { ...g, active: true } : g));
  } else {
    next = [
      {
        id: `${host_member_id}:${cleanName.toLowerCase()}`,
        guest_name: cleanName,
        host_member_id,
        added_on: new Date().toISOString().slice(0, 10),
        active: true,
      },
      ...list,
    ];
  }
  saveGuestProfiles(next);
  return next;
}

export function markGuestProfileLeft(id: string): ActiveGuestProfile[] {
  const next = loadGuestProfiles().map((g) => (g.id === id ? { ...g, active: false } : g));
  saveGuestProfiles(next);
  return next;
}
