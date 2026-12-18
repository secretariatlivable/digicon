import { useCallback, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronDown, Keyboard, QrCode, ScanText, UserCheck, X } from "lucide-react";
import { toast } from "sonner";
import { CardPhotoCapture } from "@/components/contacts/CardPhotoCapture";
import { QrScanner } from "@/components/contacts/QrScanner";
import { RelationshipValueSummary } from "@/components/contacts/RelationshipValue";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { apiGet, apiPost, apiPut } from "@/lib/api";
import {
  DECISION_ROLES,
  medianOpportunityValue,
  relationshipValue,
  STAGE_PROBABILITY,
  type ValueInputs,
} from "@/lib/relationshipValue";
import { classifyQr, digiconHosts, findDuplicate, mergeScanned, type ScannedFields } from "@/lib/scanParse";
import { cn } from "@/lib/utils";
import {
  CURRENCIES,
  INTEREST_OPTIONS,
  RELATIONSHIP_STATUSES,
  RELATIONSHIP_TYPES,
  type CaptureSource,
  type PublicCardData,
  type Relationship,
  type RelationshipInput,
} from "@/types";

const today = () => new Date().toISOString().slice(0, 10);

export const EMPTY_CONNECTION: RelationshipInput = {
  name: "",
  company: "",
  position: "",
  email: "",
  phone: "",
  website: "",
  avatar_url: "",
  met_at: "",
  event: "",
  date_met: today(),
  category: "Contact",
  tags: [],
  interest: "",
  status: "New",
  notes: "",
  opportunity_value: 0,
  currency: "PHP",
  decision_role: "",
  health: 70,
};

type Mode = "qr" | "card" | "type";

/** Unique, non-empty values, most frequent first. */
function suggestions(values: string[], limit = 30): string[] {
  const counts = new Map<string, number>();
  for (const v of values) {
    const key = v.trim();
    if (key) counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, limit).map(([v]) => v);
}

function Chip({ active, onClick, children, testId }: { active: boolean; onClick: () => void; children: React.ReactNode; testId?: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      data-testid={testId}
      className={cn(
        "dense rounded-full border px-2.5 py-1 text-xs transition-colors",
        active ? "border-sky bg-sky/15 text-foreground" : "border-border text-muted-foreground hover:text-foreground",
      )}
    >
      {children}
    </button>
  );
}

/**
 * Capture a connection by scanning a QR code, photographing a paper card, or
 * typing. Every scan lands on the same review form; nothing is saved until the
 * person confirms. Design: docs/superpowers/specs/2026-12-18-scan-capture-relationship-value-design.md
 */
export function AddConnectionDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (v: boolean) => void }) {
  const qc = useQueryClient();
  const [mode, setMode] = useState<Mode>("qr");
  const [reviewing, setReviewing] = useState(false);
  const [source, setSource] = useState<CaptureSource>("manual");
  const [form, setForm] = useState<RelationshipInput>(EMPTY_CONNECTION);
  const [scanned, setScanned] = useState<ScannedFields>({});
  const [filledFrom, setFilledFrom] = useState("");
  const [tagDraft, setTagDraft] = useState("");
  const [moreOpen, setMoreOpen] = useState(false);
  const [ignoreDuplicate, setIgnoreDuplicate] = useState(false);

  const network = useQuery({
    queryKey: ["relationships", "", "", ""],
    queryFn: () => apiGet<Relationship[]>("/relationships?q=&status="),
    enabled: open,
  });
  const rows = useMemo(() => network.data ?? [], [network.data]);
  const companies = useMemo(() => suggestions(rows.map((r) => r.company)), [rows]);
  const events = useMemo(() => suggestions(rows.flatMap((r) => [r.met_at, r.event])), [rows]);
  const knownTags = useMemo(() => suggestions(rows.flatMap((r) => r.tags), 50), [rows]);
  const duplicate = useMemo(
    () => (ignoreDuplicate ? null : findDuplicate(rows, { email: form.email, phone: form.phone })),
    [rows, form.email, form.phone, ignoreDuplicate],
  );

  const set = <K extends keyof RelationshipInput>(key: K, value: RelationshipInput[K]) =>
    setForm((f) => ({ ...f, [key]: value }));

  const reset = () => {
    setMode("qr");
    setReviewing(false);
    setSource("manual");
    setForm({ ...EMPTY_CONNECTION, date_met: today() });
    setScanned({});
    setFilledFrom("");
    setTagDraft("");
    setMoreOpen(false);
    setIgnoreDuplicate(false);
  };

  const close = (v: boolean) => {
    if (!v) reset();
    onOpenChange(v);
  };

  const applyScan = useCallback((fields: ScannedFields, from: CaptureSource, label: string) => {
    setScanned(fields);
    setForm((f) => mergeScanned(f, fields as Partial<RelationshipInput>));
    setSource(from);
    setFilledFrom(label);
    setMoreOpen(Boolean(fields.email || fields.phone || fields.website || fields.notes));
    setReviewing(true);
  }, []);

  const onQr = useCallback(
    async (text: string) => {
      const result = classifyQr(text, digiconHosts());
      if (result.kind === "fields") {
        applyScan(result.fields, "qr_scan", "Filled from the QR code");
        return;
      }
      try {
        const card = await apiGet<PublicCardData>(`/public/cards/${encodeURIComponent(result.slug)}`);
        applyScan(
          {
            name: card.name,
            position: card.title,
            company: card.company,
            email: card.email,
            phone: card.phone,
            website: card.website,
            avatar_url: card.avatar_url,
          },
          "qr_scan",
          `Filled from ${card.name || "their"}'s DigiCon card`,
        );
      } catch {
        toast.error("That DigiCon card isn't available. Type the details in instead.");
        setMode("type");
        setReviewing(true);
      }
    },
    [applyScan],
  );

  const payload = () => ({
    ...form,
    name: form.name.trim(),
    event: form.event || form.met_at,
    tags: [...new Set(form.tags.map((t) => t.trim()).filter(Boolean))].slice(0, 30),
  });

  const previewInput: ValueInputs = {
    ...form,
    source,
    last_interaction: new Date().toISOString(),
    interactions_90d: 1,
    two_way_90d: source === "manual" ? 0 : 1,
  };
  const medianValue = medianOpportunityValue(rows, form.currency);

  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ["relationships"] });
    qc.invalidateQueries({ queryKey: ["dashboard"] });
  };

  const create = useMutation({
    mutationFn: () => {
      const body = payload();
      // Stored health is a snapshot of Strength at capture time.
      const health = relationshipValue({ ...previewInput, ...body }, { medianValue }).health;
      return apiPost<Relationship>("/relationships", { ...body, source, health });
    },
    onSuccess: () => {
      invalidate();
      toast.success("Connection captured");
      close(false);
    },
    onError: () => toast.error("Couldn't save this connection."),
  });

  const update = useMutation({
    mutationFn: async (existing: Relationship) => {
      const merged = mergeScanned(existing as RelationshipInput, {
        ...(scanned as Partial<RelationshipInput>),
        ...(form.met_at ? { met_at: form.met_at } : {}),
        ...(form.notes && form.notes !== existing.notes ? { notes: [existing.notes, form.notes].filter(Boolean).join("\n\n") } : {}),
      });
      const saved = await apiPut<Relationship>(`/relationships/${existing.id}`, merged);
      await apiPost(`/relationships/${existing.id}/interactions`, {
        kind: "Met in person",
        summary: `Met again${form.met_at ? ` at ${form.met_at}` : ""}.`,
      });
      return saved;
    },
    onSuccess: (_saved, existing) => {
      invalidate();
      qc.invalidateQueries({ queryKey: ["relationship", existing.id] });
      toast.success(`${existing.name} updated`);
      close(false);
    },
    onError: () => toast.error("Couldn't update that connection."),
  });

  const addTag = (tag: string) => {
    const t = tag.trim().replace(/,$/, "");
    if (!t || form.tags.includes(t) || form.tags.length >= 30) return;
    set("tags", [...form.tags, t]);
    setTagDraft("");
  };

  const busy = create.isPending || update.isPending;

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="glass max-h-[90vh] max-w-lg overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="font-heading">Add a connection</DialogTitle>
          <DialogDescription>Scan their QR code or business card, or type the details in.</DialogDescription>
        </DialogHeader>

        {!reviewing && (
          <Tabs value={mode} onValueChange={(v) => setMode(v as Mode)} className="w-full">
            <TabsList className="w-full" aria-label="How to add this connection">
              <TabsTrigger value="qr" data-testid="add-mode-qr">
                <QrCode aria-hidden /> Scan QR
              </TabsTrigger>
              <TabsTrigger value="card" data-testid="add-mode-card">
                <ScanText aria-hidden /> Scan card
              </TabsTrigger>
              <TabsTrigger value="type" data-testid="add-mode-type">
                <Keyboard aria-hidden /> Type it in
              </TabsTrigger>
            </TabsList>
            <TabsContent value="qr" className="pt-2">
              <QrScanner active={open && mode === "qr" && !reviewing} onResult={onQr} />
            </TabsContent>
            <TabsContent value="card" className="pt-2">
              <CardPhotoCapture
                onResult={(fields, remaining) => {
                  applyScan(fields, "card_scan", "Read from the business card");
                  if (remaining <= 3) toast.message(`${remaining} card scan${remaining === 1 ? "" : "s"} left this month.`);
                }}
              />
            </TabsContent>
            <TabsContent value="type" className="pt-2">
              <Button type="button" className="w-full" onClick={() => setReviewing(true)} data-testid="add-mode-type-start">
                Start typing
              </Button>
            </TabsContent>
          </Tabs>
        )}

        {reviewing && (
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              if (!form.name.trim()) {
                toast.error("A name is required.");
                return;
              }
              create.mutate();
            }}
          >
            {filledFrom && (
              <div className="dense flex items-center justify-between gap-2 rounded-lg bg-sky/10 px-3 py-2 text-sm" role="status">
                <span>{filledFrom}. Check the details, then save.</span>
                <Button type="button" variant="ghost" size="sm" onClick={reset}>
                  Scan again
                </Button>
              </div>
            )}

            {duplicate && (
              <div className="rounded-lg border border-warning/40 bg-warning/10 p-3" role="alert" data-testid="duplicate-banner">
                <p className="text-sm font-medium">
                  <UserCheck className="mr-1.5 inline h-4 w-4" aria-hidden />
                  {duplicate.name} is already in your network.
                </p>
                <div className="mt-2 flex flex-wrap gap-2">
                  <Button type="button" size="sm" onClick={() => update.mutate(duplicate)} disabled={busy} data-testid="duplicate-update">
                    Update {duplicate.name.split(" ")[0]}
                  </Button>
                  <Button type="button" size="sm" variant="outline" onClick={() => setIgnoreDuplicate(true)}>
                    Save as new
                  </Button>
                </div>
              </div>
            )}

            <div className="space-y-1.5">
              <Label htmlFor="ac-name">Name</Label>
              <Input id="ac-name" required value={form.name} onChange={(e) => set("name", e.target.value)} data-testid="contact-form-name" />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="ac-position">Position</Label>
                <Input id="ac-position" value={form.position} onChange={(e) => set("position", e.target.value)} data-testid="contact-form-position" />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="ac-company">Company</Label>
                <Input
                  id="ac-company"
                  list="ac-company-options"
                  value={form.company}
                  onChange={(e) => set("company", e.target.value)}
                  data-testid="contact-form-company"
                />
                <datalist id="ac-company-options">
                  {companies.map((c) => (
                    <option key={c} value={c} />
                  ))}
                </datalist>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="ac-type">Relationship type</Label>
                <Select value={form.category} onValueChange={(v: string) => set("category", v)}>
                  <SelectTrigger id="ac-type" className="w-full" data-testid="contact-form-type">
                    <SelectValue>{(v) => (v as string) || "Contact"}</SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    {RELATIONSHIP_TYPES.map((t) => (
                      <SelectItem key={t} value={t}>
                        {t}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="ac-role">Their role</Label>
                <Select value={form.decision_role || "unknown"} onValueChange={(v: string) => set("decision_role", v === "unknown" ? "" : v)}>
                  <SelectTrigger id="ac-role" className="w-full" data-testid="contact-form-role">
                    <SelectValue>{(v) => ((v as string) === "unknown" ? "Not sure yet" : (v as string))}</SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="unknown">Not sure yet</SelectItem>
                    {DECISION_ROLES.map((r) => (
                      <SelectItem key={r} value={r}>
                        {r}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="grid grid-cols-[1fr_auto] gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="ac-met">Where you met</Label>
                <Input
                  id="ac-met"
                  list="ac-event-options"
                  value={form.met_at}
                  onChange={(e) => set("met_at", e.target.value)}
                  placeholder="Startup Expo 2026, Manila"
                  data-testid="contact-form-met-at"
                />
                <datalist id="ac-event-options">
                  {events.map((ev) => (
                    <option key={ev} value={ev} />
                  ))}
                </datalist>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="ac-date">Date</Label>
                <Input id="ac-date" type="date" value={form.date_met} max={today()} onChange={(e) => set("date_met", e.target.value)} data-testid="contact-form-date" />
              </div>
            </div>

            <fieldset className="space-y-1.5">
              <legend className="text-sm font-medium">What's the interest?</legend>
              <div className="flex flex-wrap gap-1.5">
                {INTEREST_OPTIONS.map((opt) => (
                  <Chip key={opt} active={form.interest === opt} onClick={() => set("interest", form.interest === opt ? "" : opt)} testId={`interest-${opt}`}>
                    {opt}
                  </Chip>
                ))}
              </div>
              <Input
                aria-label="Interest, in your own words"
                value={(INTEREST_OPTIONS as readonly string[]).includes(form.interest) ? "" : form.interest}
                onChange={(e) => set("interest", e.target.value)}
                placeholder="Or describe it"
                data-testid="contact-form-interest"
              />
            </fieldset>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="ac-status">Relationship status</Label>
                <Select value={form.status} onValueChange={(v: string) => set("status", v)}>
                  <SelectTrigger id="ac-status" className="w-full" data-testid="contact-form-status">
                    <SelectValue>{(v) => (v as string) || "New"}</SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    {RELATIONSHIP_STATUSES.map((s) => (
                      <SelectItem key={s} value={s}>
                        {s} · {Math.round((STAGE_PROBABILITY[s] ?? 0) * 100)}%
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="ac-value">Opportunity value</Label>
                <div className="flex gap-1.5">
                  <Select value={form.currency} onValueChange={(v: string) => set("currency", v)}>
                    <SelectTrigger className="w-[5.5rem]" aria-label="Currency" data-testid="contact-form-currency">
                      <SelectValue>{(v) => v as string}</SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      {CURRENCIES.map((c) => (
                        <SelectItem key={c} value={c}>
                          {c}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <Input
                    id="ac-value"
                    type="number"
                    inputMode="decimal"
                    min={0}
                    value={form.opportunity_value || ""}
                    placeholder="0"
                    onChange={(e) => set("opportunity_value", Math.max(0, Number(e.target.value) || 0))}
                    data-testid="contact-form-value"
                  />
                </div>
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="ac-tags">Tags</Label>
              {form.tags.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {form.tags.map((t) => (
                    <span key={t} className="dense inline-flex items-center gap-1 rounded-full bg-secondary/70 px-2 py-0.5 text-xs text-secondary-foreground">
                      {t}
                      <button type="button" aria-label={`Remove tag ${t}`} onClick={() => set("tags", form.tags.filter((x) => x !== t))}>
                        <X className="h-3 w-3" aria-hidden />
                      </button>
                    </span>
                  ))}
                </div>
              )}
              <Input
                id="ac-tags"
                value={tagDraft}
                onChange={(e) => setTagDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === ",") {
                    e.preventDefault();
                    addTag(tagDraft);
                  }
                }}
                onBlur={() => addTag(tagDraft)}
                placeholder="Type and press Enter"
                data-testid="contact-form-tags"
              />
              {knownTags.filter((t) => !form.tags.includes(t)).length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {knownTags
                    .filter((t) => !form.tags.includes(t) && t.toLowerCase().includes(tagDraft.trim().toLowerCase()))
                    .slice(0, 8)
                    .map((t) => (
                      <Chip key={t} active={false} onClick={() => addTag(t)}>
                        + {t}
                      </Chip>
                    ))}
                </div>
              )}
            </div>

            <div>
              <button
                type="button"
                className="dense flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
                aria-expanded={moreOpen}
                onClick={() => setMoreOpen((v) => !v)}
                data-testid="contact-form-more"
              >
                <ChevronDown className={cn("h-4 w-4 transition-transform", moreOpen && "rotate-180")} aria-hidden />
                Contact details and notes
              </button>
              {moreOpen && (
                <div className="mt-3 space-y-3">
                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <Label htmlFor="ac-email">Email</Label>
                      <Input id="ac-email" type="email" inputMode="email" value={form.email} onChange={(e) => set("email", e.target.value)} data-testid="contact-form-email" />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="ac-phone">Phone</Label>
                      <Input id="ac-phone" type="tel" inputMode="tel" value={form.phone} onChange={(e) => set("phone", e.target.value)} data-testid="contact-form-phone" />
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="ac-website">Website</Label>
                    <Input id="ac-website" type="url" inputMode="url" value={form.website} onChange={(e) => set("website", e.target.value)} data-testid="contact-form-website" />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="ac-notes">Conversation notes</Label>
                    <Textarea
                      id="ac-notes"
                      rows={3}
                      value={form.notes}
                      onChange={(e) => set("notes", e.target.value)}
                      placeholder="What you discussed and what they need."
                      data-testid="contact-form-notes"
                    />
                  </div>
                </div>
              )}
            </div>

            <div className="glass rounded-xl p-4">
              <RelationshipValueSummary input={previewInput} medianValue={medianValue} testId="contact-form-value-preview" />
            </div>

            <div className="flex gap-2">
              <Button type="button" variant="outline" onClick={reset} disabled={busy}>
                Back
              </Button>
              <Button type="submit" className="flex-1" disabled={busy} data-testid="contact-form-submit">
                {create.isPending ? "Saving…" : "Save connection"}
              </Button>
            </div>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
