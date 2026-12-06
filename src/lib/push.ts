import type { MessRepository } from '@/lib/data/repository';

export function isWebPushSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window
  );
}

export function getVapidPublicKey(): string | null {
  const key = (import.meta.env.VITE_VAPID_PUBLIC_KEY as string | undefined)?.trim();
  return key && key.length > 0 ? key : null;
}

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export async function subscribeBrowserPush(
  repository: MessRepository,
  memberId: string,
): Promise<{ ok: boolean; reason?: string }> {
  if (!isWebPushSupported()) {
    return { ok: false, reason: 'Web Push is not supported in this browser.' };
  }
  const vapidKey = getVapidPublicKey();
  if (!vapidKey) {
    return {
      ok: false,
      reason: 'VITE_VAPID_PUBLIC_KEY is not configured. In-app notifications remain active.',
    };
  }

  const permission = await Notification.requestPermission();
  if (permission !== 'granted') {
    return { ok: false, reason: 'Notification permission was denied.' };
  }

  const registration = await navigator.serviceWorker.ready;
  let sub = await registration.pushManager.getSubscription();
  if (!sub) {
    sub = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(vapidKey) as unknown as BufferSource,
    });
  }

  const json = sub.toJSON();
  const p256dh = json.keys?.p256dh ?? '';
  const auth = json.keys?.auth ?? '';
  if (!sub.endpoint || !p256dh || !auth) {
    return { ok: false, reason: 'Invalid push subscription keys returned by browser.' };
  }

  await repository.savePushSubscription(memberId, {
    endpoint: sub.endpoint,
    p256dh,
    auth,
    user_agent: navigator.userAgent,
  });
  await repository.saveNotificationPreferences(memberId, { push_enabled: true });
  return { ok: true };
}

export async function unsubscribeBrowserPush(
  repository: MessRepository,
  memberId: string,
): Promise<void> {
  if (isWebPushSupported()) {
    const registration = await navigator.serviceWorker.ready;
    const sub = await registration.pushManager.getSubscription();
    if (sub) {
      await repository.removePushSubscription(memberId, sub.endpoint);
      await sub.unsubscribe();
    }
  }
  await repository.saveNotificationPreferences(memberId, { push_enabled: false });
}
