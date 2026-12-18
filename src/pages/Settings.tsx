import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Eye, Globe, LogOut, Plus, ShieldCheck, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { PremiumBadge, SectionHeading } from "@/components/kit";
import { PreferencesSettings } from "@/components/settings/PreferencesSettings";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { apiGet, apiPatch } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { cleanProfileLinks, errorMessage, MAX_PROFILE_SOCIALS } from "@/lib/dataMappers";
import { useSession } from "@/lib/session";
import { cn } from "@/lib/utils";
import type { Entitlement, Social, User } from "@/types";

// Suggestions only: any name is allowed.
const SOCIAL_SUGGESTIONS = ["LinkedIn", "Facebook", "Instagram", "X", "TikTok", "YouTube", "GitHub", "Threads", "Viber", "WhatsApp"];

export default function Settings() {
  const { user, isPaid, refreshProfile } = useAuth();
  const { endSession } = useSession();
  const navigate = useNavigate();
  const [form, setForm] = useState({ name: "", title: "", company: "", phone: "", avatar_url: "", networking_goal: "" });
  const [website, setWebsite] = useState("");
  const [socials, setSocials] = useState<Social[]>([]);

  useEffect(() => {
    if (user) {
      setForm({
        name: user.name,
        title: user.title,
        company: user.company,
        phone: user.phone,
        avatar_url: user.avatar_url,
        networking_goal: user.networking_goal,
      });
      setWebsite(user.website ?? "");
      setSocials(user.socials?.length ? user.socials : []);
    }
  }, [user]);

  const entitlements = useQuery({ queryKey: ["entitlements"], queryFn: () => apiGet<Entitlement[]>("/entitlements") });

  const save = useMutation({
    mutationFn: () => {
      // The database rejects anything but http(s) links too; this explains it first.
      const links = cleanProfileLinks(website, socials);
      if (links.problem) throw new Error(links.problem);
      return apiPatch<User>("/auth/profile", { ...form, website: links.website, socials: links.socials });
    },
    onSuccess: async () => {
      // AuthProvider owns the account state; reload it so every screen sees the new profile.
      await refreshProfile();
      toast.success("Profile updated");
    },
    onError: (err) => toast.error(errorMessage(err, "Couldn't save your profile. Please try again.")),
  });

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <SectionHeading eyebrow="Account" title="Profile & settings" testId="settings-heading" />

      <section className="glass space-y-3 rounded-xl p-5" aria-label="Profile">
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="st-name">Full name</Label>
            <Input id="st-name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} data-testid="settings-name" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="st-title">Role</Label>
            <Input id="st-title" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} data-testid="settings-title" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="st-company">Company</Label>
            <Input id="st-company" value={form.company} onChange={(e) => setForm({ ...form, company: e.target.value })} data-testid="settings-company" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="st-phone">Phone</Label>
            <Input id="st-phone" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} data-testid="settings-phone" />
          </div>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="st-goal">Primary networking goal</Label>
          <Input id="st-goal" value={form.networking_goal} onChange={(e) => setForm({ ...form, networking_goal: e.target.value })} data-testid="settings-goal" />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="st-avatar">Profile photo URL</Label>
          <Input id="st-avatar" value={form.avatar_url} onChange={(e) => setForm({ ...form, avatar_url: e.target.value })} data-testid="settings-avatar" />
        </div>

        <fieldset className="space-y-3 border-t border-border pt-4" aria-describedby="st-links-hint">
          <legend className="label-caps">Website and social media</legend>
          <p id="st-links-hint" className="dense text-xs text-muted-foreground">
            Web addresses only (https://…). You can add up to {MAX_PROFILE_SOCIALS} social links.
          </p>
          <div className="space-y-1.5">
            <Label htmlFor="st-website">Website</Label>
            <div className="relative">
              <Globe className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
              <Input
                id="st-website"
                type="url"
                inputMode="url"
                autoComplete="url"
                placeholder="https://yourcompany.com"
                className="pl-9"
                value={website}
                onChange={(e) => setWebsite(e.target.value)}
                data-testid="settings-website"
              />
            </div>
          </div>
          <datalist id="st-social-suggestions">
            {SOCIAL_SUGGESTIONS.map((name) => (
              <option key={name} value={name} />
            ))}
          </datalist>
          <ul className="space-y-2" aria-label="Social media links" data-testid="settings-socials">
            {socials.map((link, index) => (
              <li key={index} className="grid grid-cols-[minmax(0,8rem)_1fr_auto] items-end gap-2">
                <div className="space-y-1.5">
                  <Label htmlFor={`st-social-label-${index}`}>Site</Label>
                  <Input
                    id={`st-social-label-${index}`}
                    list="st-social-suggestions"
                    placeholder="LinkedIn"
                    maxLength={40}
                    value={link.label}
                    onChange={(e) =>
                      setSocials((all) => all.map((s, i) => (i === index ? { ...s, label: e.target.value } : s)))
                    }
                    data-testid={`settings-social-label-${index}`}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor={`st-social-url-${index}`}>Profile URL</Label>
                  <Input
                    id={`st-social-url-${index}`}
                    type="url"
                    inputMode="url"
                    placeholder="https://linkedin.com/in/you"
                    value={link.url}
                    onChange={(e) =>
                      setSocials((all) => all.map((s, i) => (i === index ? { ...s, url: e.target.value } : s)))
                    }
                    data-testid={`settings-social-url-${index}`}
                  />
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  aria-label={`Remove ${link.label || "this"} link`}
                  onClick={() => setSocials((all) => all.filter((_, i) => i !== index))}
                  data-testid={`settings-social-remove-${index}`}
                >
                  <Trash2 className="h-4 w-4" aria-hidden />
                </Button>
              </li>
            ))}
          </ul>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={socials.length >= MAX_PROFILE_SOCIALS}
            onClick={() => setSocials((all) => [...all, { label: "", url: "" }])}
            data-testid="settings-social-add"
          >
            <Plus className="mr-2 h-4 w-4" aria-hidden />
            Add social link
          </Button>
        </fieldset>

        <Button onClick={() => save.mutate()} disabled={save.isPending} data-testid="settings-save">
          {save.isPending ? "Saving…" : "Save profile"}
        </Button>
      </section>

      <section className="glass rounded-xl p-5" aria-label="Plan">
        <SectionHeading
          eyebrow="Subscription"
          title="Your plan"
          action={isPaid ? <PremiumBadge /> : undefined}
        />
        <p className="dense text-sm text-muted-foreground" data-testid="settings-plan">
          You're on the <strong className="text-foreground">{isPaid ? "Pro" : "Free"}</strong> plan.
          {isPaid
            ? user?.plan_expires_at
              ? ` All growth features are unlocked until ${new Date(user.plan_expires_at).toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" })}.`
              : " All growth features are unlocked."
            : " Core DigiCon is yours to keep — upgrade when it becomes infrastructure."}
        </p>
        <ul className="dense mt-3 grid gap-1.5 text-sm sm:grid-cols-2" data-testid="settings-entitlements">
          {entitlements.data?.map((e) => (
            <li key={e.feature} className="flex items-center gap-2">
              <ShieldCheck className={cn("h-3.5 w-3.5", e.allowed ? "text-accent" : "text-muted-foreground")} aria-hidden />
              <span className={e.allowed ? "" : "text-muted-foreground"}>
                {e.feature.replace(/_/g, " ")}
              </span>
            </li>
          ))}
        </ul>
        <div className="mt-4 flex flex-wrap gap-2">
          <Link to="/billing" className={buttonVariants({ variant: "outline", size: "sm" })} data-testid="settings-billing-link">
            Subscription & billing
          </Link>
          {!isPaid && (
            <Link to="/pricing" className={cn(buttonVariants({ size: "sm" }), "bg-gold text-[#1a1200] hover:bg-gold-metal")} data-testid="settings-upgrade">
              Upgrade to Pro
            </Link>
          )}
        </div>
      </section>

      <PreferencesSettings />

      <section className="glass rounded-xl p-5" aria-label="Privacy">
        <SectionHeading eyebrow="Privacy" title="What's public, what's private" />
        <p className="dense text-sm text-muted-foreground">
          Your published card shows only your identity details. Relationship notes, follow-ups,
          opportunity values and interaction history are never exposed through a public card URL.
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          <Link to="/cards" className={buttonVariants({ variant: "outline", size: "sm" })} data-testid="settings-card-visibility">
            <Eye className="mr-2 h-4 w-4" aria-hidden />
            Manage card visibility
          </Link>
          <Button
            variant="outline"
            size="sm"
            onClick={async () => {
              await endSession();
              navigate("/login");
            }}
            data-testid="settings-signout"
          >
            <LogOut className="mr-2 h-4 w-4" aria-hidden />
            Sign out
          </Button>
        </div>
      </section>
    </div>
  );
}
