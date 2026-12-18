/**
 * Follows a notification's link: same-site paths navigate in the app; https
 * addresses (allowed in announcements) open in a new tab; anything else is ignored.
 */
export function openNotificationLink(link: string, navigate: (to: string) => void): void {
  if (/^\/(?!\/)/.test(link)) navigate(link);
  else if (/^https:\/\/\S+$/i.test(link)) window.open(link, "_blank", "noopener,noreferrer");
}
