// Notification centre data access. Rows are created only by the database
// (triggers + the daily job); the app reads, marks read and deletes its own.
// RLS scopes every query to the signed-in user, so reads don't filter by user_id.
import { supabase } from "@/lib/supabase";
import type { Announcement, AnnouncementAudience, AppNotification, NotificationPrefs } from "@/types";

const COLUMNS = "id, kind, category, data, title, body, link, read_at, created_at";

export async function listNotifications(limit = 50): Promise<AppNotification[]> {
  const { data, error } = await supabase
    .from("notifications")
    .select(COLUMNS)
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) throw error;
  return (data ?? []) as AppNotification[];
}

export async function unreadCount(): Promise<number> {
  const { count, error } = await supabase
    .from("notifications")
    .select("id", { count: "exact", head: true })
    .is("read_at", null);
  if (error) throw error;
  return count ?? 0;
}

export async function markRead(id: string): Promise<void> {
  const { error } = await supabase.from("notifications").update({ read_at: new Date().toISOString() }).eq("id", id);
  if (error) throw error;
}

export async function markAllRead(): Promise<number> {
  const { data, error } = await supabase.rpc("digicon_mark_all_notifications_read");
  if (error) throw error;
  return (data as number) ?? 0;
}

export async function deleteNotification(id: string): Promise<void> {
  const { error } = await supabase.from("notifications").delete().eq("id", id);
  if (error) throw error;
}

/**
 * Live inserts for one user. Realtime needs the user_id filter (it is not a query,
 * and RLS still applies). `onStatus` receives the channel status; callers refetch
 * on "SUBSCRIBED" so anything missed while disconnected shows up.
 */
export function subscribeNotifications(
  userId: string,
  onInsert: (n: AppNotification) => void,
  onStatus: (status: string) => void,
): () => void {
  const channel = supabase
    .channel(`notifications:${userId}`)
    .on(
      "postgres_changes",
      { event: "INSERT", schema: "public", table: "notifications", filter: `user_id=eq.${userId}` },
      (payload) => onInsert(payload.new as AppNotification),
    )
    .subscribe((status) => onStatus(status));
  return () => {
    void supabase.removeChannel(channel);
  };
}

export async function saveNotificationPrefs(userId: string, prefs: NotificationPrefs): Promise<void> {
  const { error } = await supabase.from("profiles").update({ notification_prefs: prefs }).eq("id", userId);
  if (error) throw error;
}

/* ------------------------------ admin ------------------------------ */

export async function announce(title: string, body: string, link: string, audience: AnnouncementAudience): Promise<number> {
  const { data, error } = await supabase.rpc("digicon_admin_announce", {
    p_title: title,
    p_body: body,
    p_link: link,
    p_audience: audience,
  });
  if (error) throw error;
  return (data as number) ?? 0;
}

export async function listAnnouncements(limit = 20): Promise<Announcement[]> {
  const { data, error } = await supabase
    .from("announcements")
    .select("id, title, body, link, audience, recipients, created_at")
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) throw error;
  return (data ?? []) as Announcement[];
}

export async function runDailyNotifications(): Promise<Record<string, number>> {
  const { data, error } = await supabase.rpc("digicon_admin_run_daily_notifications");
  if (error) throw error;
  return (data ?? {}) as Record<string, number>;
}
