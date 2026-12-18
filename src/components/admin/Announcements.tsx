// Super Admin → Announcements: send a notification to every user, paid users or
// free users, and run the daily notification job on demand.
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Megaphone, PlayCircle } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { announce, listAnnouncements, runDailyNotifications } from "@/lib/notifications";
import type { AnnouncementAudience } from "@/types";

const AUDIENCES: { value: AnnouncementAudience; label: string }[] = [
  { value: "all", label: "Everyone" },
  { value: "paid", label: "Paid plans" },
  { value: "free", label: "Free plan" },
];

const MAX_TITLE = 120;
const MAX_BODY = 500;
const linkOk = (v: string) => v === "" || /^\/(?!\/)\S*$/.test(v) || /^https:\/\/\S+$/.test(v);

export function AdminAnnouncements() {
  const qc = useQueryClient();
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [link, setLink] = useState("");
  const [audience, setAudience] = useState<AnnouncementAudience>("all");

  const recent = useQuery({ queryKey: ["admin-announcements"], queryFn: () => listAnnouncements(10), retry: false });

  const send = useMutation({
    mutationFn: () => announce(title.trim(), body.trim(), link.trim(), audience),
    onSuccess: (count) => {
      toast.success(`Announcement sent to ${count} ${count === 1 ? "person" : "people"}`);
      setTitle("");
      setBody("");
      setLink("");
      void qc.invalidateQueries({ queryKey: ["admin-announcements"] });
    },
    onError: (e: unknown) => toast.error(e instanceof Error && e.message ? e.message : "Couldn't send the announcement."),
  });

  const daily = useMutation({
    mutationFn: runDailyNotifications,
    onSuccess: (counts) => {
      const total = Object.values(counts ?? {}).reduce((a, b) => a + (Number(b) || 0), 0);
      toast.success(total ? `Daily notifications sent (${total})` : "Daily notifications are up to date");
    },
    onError: () => toast.error("Couldn't run the daily notifications."),
  });

  const trimmedLink = link.trim();
  const canSend = title.trim().length > 0 && title.length <= MAX_TITLE && body.length <= MAX_BODY && linkOk(trimmedLink) && !send.isPending;

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
      <form
        className="glass space-y-4 rounded-xl p-5"
        onSubmit={(e) => {
          e.preventDefault();
          if (!canSend) return;
          // A sent announcement can't be recalled: confirm who gets it.
          const who = audience === "all" ? "everyone" : audience === "paid" ? "everyone on a paid plan" : "everyone on the Free plan";
          if (window.confirm(`Send “${title.trim()}” to ${who}? This can't be undone.`)) send.mutate();
        }}
      >
        <div className="flex items-center gap-2">
          <Megaphone className="h-5 w-5 text-sky" aria-hidden />
          <h2 className="font-heading text-base font-bold">New announcement</h2>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="ann-title">Title</Label>
          <Input id="ann-title" value={title} maxLength={MAX_TITLE} onChange={(e) => setTitle(e.target.value)} placeholder="Wallet passes now include a QR code" />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="ann-body">Message</Label>
          <Textarea id="ann-body" rows={3} value={body} maxLength={MAX_BODY} onChange={(e) => setBody(e.target.value)} placeholder="One or two sentences. Users see this in their notifications." />
          <p className="dense text-right text-xs text-muted-foreground">{body.length}/{MAX_BODY}</p>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="ann-link">Link (optional)</Label>
          <Input id="ann-link" value={link} onChange={(e) => setLink(e.target.value)} placeholder="/wallet or https://…" aria-invalid={!linkOk(trimmedLink)} />
          {!linkOk(trimmedLink) && <p className="text-xs text-destructive">Use a DigiCon page like /wallet, or an https address.</p>}
        </div>
        <fieldset className="space-y-1.5">
          <legend className="text-sm font-medium">Send to</legend>
          <div role="radiogroup" className="inline-flex flex-wrap gap-1 rounded-lg border border-border p-1">
            {AUDIENCES.map((a) => (
              <button
                key={a.value}
                type="button"
                role="radio"
                aria-checked={audience === a.value}
                onClick={() => setAudience(a.value)}
                className={`rounded-md px-3 py-1.5 text-sm ${audience === a.value ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted/60"}`}
              >
                {a.label}
              </button>
            ))}
          </div>
        </fieldset>
        <p className="dense text-xs text-muted-foreground">People who turned off announcements in Settings won't receive it.</p>
        <div className="flex flex-wrap gap-2">
          <Button type="submit" disabled={!canSend} data-testid="announce-send">
            {send.isPending ? "Sending…" : "Send announcement"}
          </Button>
          <Button type="button" variant="outline" disabled={daily.isPending} onClick={() => daily.mutate()} data-testid="announce-run-daily">
            <PlayCircle className="mr-1.5 h-4 w-4" aria-hidden /> Send daily notifications now
          </Button>
        </div>
      </form>

      <aside className="glass rounded-xl p-5" aria-label="Recent announcements">
        <h3 className="font-heading text-sm font-bold">Recent</h3>
        {recent.isError && <p className="dense mt-2 text-xs text-muted-foreground">Apply the notifications migration to see history.</p>}
        <ul className="mt-3 space-y-3">
          {(recent.data ?? []).map((a) => (
            <li key={a.id} className="text-sm">
              <p className="font-medium leading-snug">{a.title}</p>
              <p className="dense text-xs text-muted-foreground">
                {AUDIENCES.find((x) => x.value === a.audience)?.label ?? a.audience} · {new Date(a.created_at).toLocaleDateString("en-PH", { dateStyle: "medium" })}
              </p>
            </li>
          ))}
          {recent.data && recent.data.length === 0 && <li className="dense text-xs text-muted-foreground">No announcements yet.</li>}
        </ul>
      </aside>
    </div>
  );
}
