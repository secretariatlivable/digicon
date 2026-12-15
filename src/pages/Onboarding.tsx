import { useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { useMutation } from "@tanstack/react-query";
import { Check, PartyPopper } from "lucide-react";
import { toast } from "sonner";
import { DigiConLogo } from "@/components/brand/DigiConLogo";
import CardCanvas from "@/components/card/CardCanvas";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { apiPost } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { errorMessage } from "@/lib/dataMappers";
import { cn } from "@/lib/utils";
import type { CardInput } from "@/types";

/**
 * One screen, one required field. The goal picks the card mode (strategy:
 * derive the mode from the networking goal instead of asking for a template);
 * phone, photo, links and styling are all editable later in Settings and the
 * card builder.
 */
export const ONBOARDING_GOALS = [
  { goal: "Win more clients", template: "sales" },
  { goal: "Find partners and investors", template: "founder" },
  { goal: "Hire great people", template: "recruitment" },
  { goal: "Build a community", template: "event" },
  { goal: "Offer my professional services", template: "services" },
] as const;

const NAME_MIN = 2;
const NAME_MAX = 80;

export function nameProblem(raw: string): string | null {
  const name = raw.trim();
  if (name.length < NAME_MIN) return `Please enter your name (at least ${NAME_MIN} characters).`;
  if (name.length > NAME_MAX) return `Please keep your name to ${NAME_MAX} characters or fewer.`;
  return null;
}

export default function Onboarding() {
  const { user, refreshProfile } = useAuth();
  const navigate = useNavigate();
  const [done, setDone] = useState(false);
  const [touched, setTouched] = useState(false);
  const [form, setForm] = useState({
    // Prefilled from sign-up or Google, so most people only press the button.
    name: user?.name ?? "",
    title: user?.title ?? "",
    company: user?.company ?? "",
    goal: ONBOARDING_GOALS[0].goal as string,
  });

  const set = (key: keyof typeof form, value: string) => setForm((f) => ({ ...f, [key]: value }));
  const template = ONBOARDING_GOALS.find((g) => g.goal === form.goal)?.template ?? "founder";
  const problem = nameProblem(form.name);

  const preview: CardInput = {
    label: "Primary",
    template,
    orientation: "portrait",
    accent: "#22d3ee",
    name: form.name || "Your name",
    title: form.title,
    company: form.company,
    bio: "",
    phone: user?.phone ?? "",
    email: user?.email ?? "",
    website: "",
    location: "",
    avatar_url: user?.avatar_url ?? "",
    logo_url: "",
    services: [],
    socials: [],
    booking_url: "",
    published: true,
  };

  const finish = useMutation({
    mutationFn: async () => {
      if (problem) throw new Error(problem);
      // One call saves the profile and creates the first card.
      await apiPost("/auth/onboarding", {
        name: form.name.trim(),
        title: form.title.trim(),
        company: form.company.trim(),
        phone: user?.phone ?? "",
        avatar_url: user?.avatar_url ?? "",
        networking_goal: form.goal,
        template,
      });
    },
    onSuccess: async () => {
      await refreshProfile();
      setDone(true);
    },
    onError: (error: unknown) => {
      console.error("[DigiCon] Onboarding save failed:", error);
      toast.error(errorMessage(error, "We couldn't save your details. Please try again."));
    },
  });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    setTouched(true);
    if (!problem) finish.mutate();
  };

  if (done) {
    return (
      <div className="mx-auto flex min-h-screen max-w-5xl flex-col px-4 py-8">
        <DigiConLogo to="/dashboard" />
        <div className="mx-auto mt-12 max-w-xl text-center">
          <div className="glass animate-rise rounded-2xl p-8">
            <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-accent/15 text-accent"><PartyPopper className="h-6 w-6" aria-hidden /></div>
            <h1 className="font-heading text-2xl font-extrabold" data-testid="onboarding-ready-heading">Your DigiCon is ready.</h1>
            <p className="dense mt-2 text-sm text-muted-foreground">
              Share it, capture the people you meet, and never lose a valuable connection again. Add your
              phone, photo and social links any time in Settings.
            </p>
            <div className="mt-6 flex flex-wrap justify-center gap-2">
              <Button onClick={() => navigate("/share")} data-testid="onboarding-go-share">Share my card</Button>
              <Button variant="outline" onClick={() => navigate("/dashboard")} data-testid="onboarding-go-dashboard">Go to my dashboard</Button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto flex min-h-screen max-w-5xl flex-col px-4 py-8">
      <DigiConLogo to="/dashboard" />

      <div className="mt-8 grid flex-1 gap-8 lg:grid-cols-[1.1fr_0.9fr]">
        <form className="glass animate-rise h-fit space-y-5 rounded-2xl p-6" onSubmit={submit} noValidate>
          <div>
            <h1 className="font-heading text-2xl font-extrabold">Let's make your card</h1>
            <p className="dense mt-1.5 text-sm text-muted-foreground">
              Only your name is needed. Everything else can wait.
            </p>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="ob-name">Your name</Label>
            <Input
              id="ob-name"
              value={form.name}
              onChange={(e) => set("name", e.target.value)}
              onBlur={() => setTouched(true)}
              autoComplete="name"
              minLength={NAME_MIN}
              maxLength={NAME_MAX}
              required
              autoFocus={!form.name}
              aria-invalid={touched && Boolean(problem)}
              aria-describedby="ob-name-hint"
              data-testid="onboarding-name"
            />
            <p
              id="ob-name-hint"
              className={cn("dense text-xs", touched && problem ? "text-destructive" : "text-muted-foreground")}
              data-testid="onboarding-name-hint"
            >
              {(touched && problem) || "As you'd like it on your card."}
            </p>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="ob-title">Role <span className="text-muted-foreground">(optional)</span></Label>
              <Input id="ob-title" value={form.title} onChange={(e) => set("title", e.target.value)} placeholder="Founder & CEO" autoComplete="organization-title" maxLength={120} data-testid="onboarding-title" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ob-company">Company <span className="text-muted-foreground">(optional)</span></Label>
              <Input id="ob-company" value={form.company} onChange={(e) => set("company", e.target.value)} placeholder="Neora Solutions" autoComplete="organization" maxLength={120} data-testid="onboarding-company" />
            </div>
          </div>

          <fieldset className="space-y-2">
            <legend className="text-sm font-medium">What do you want from networking?</legend>
            <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Networking goal">
              {ONBOARDING_GOALS.map(({ goal }) => {
                const selected = form.goal === goal;
                return (
                  <button
                    key={goal}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    onClick={() => set("goal", goal)}
                    className={cn(
                      "glass-soft inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm transition-colors duration-200",
                      selected ? "border-sky/60 bg-primary/12" : "hover:border-primary/30",
                    )}
                    data-testid={`onboarding-goal-${goal.split(" ")[0].toLowerCase()}`}
                  >
                    {selected && <Check className="h-3.5 w-3.5 text-accent" aria-hidden />}
                    {goal}
                  </button>
                );
              })}
            </div>
            <p className="dense text-xs text-muted-foreground">This sets how your card presents you. You can change it later.</p>
          </fieldset>

          <Button type="submit" className="w-full" disabled={finish.isPending} data-testid="onboarding-finish">
            {finish.isPending ? "Creating…" : "Create my card"}
          </Button>
        </form>

        <div className="lg:sticky lg:top-8 lg:self-start">
          <p className="label-caps mb-2">Live preview</p>
          <CardCanvas card={preview} testId="onboarding-card-preview" />
        </div>
      </div>
    </div>
  );
}
