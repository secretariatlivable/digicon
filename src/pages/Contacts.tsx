import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Filter, Plus, Search, Users } from "lucide-react";
import {
  Avatar,
  EmptyState,
  ErrorState,
  HealthBar,
  LoadingState,
  SectionHeading,
  StatusBadge,
} from "@/components/kit";
import { AddConnectionDialog } from "@/components/contacts/AddConnectionDialog";
import { RelationshipValueSummary, valueInputsOf } from "@/components/contacts/RelationshipValue";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { apiGet } from "@/lib/api";
import { formatMoney, medianOpportunityValue, networkTotals, relationshipValue } from "@/lib/relationshipValue";
import { RELATIONSHIP_STATUSES, type Relationship } from "@/types";


export default function Contacts() {
  const [params, setParams] = useSearchParams();
  const [search, setSearch] = useState("");
  const [debounced, setDebounced] = useState("");
  const [status, setStatus] = useState("all");
  const [open, setOpen] = useState(params.get("new") === "1");

  // Debounce the search box: only `search` drives it; the timer is cleaned up on each change.
  useEffect(() => {
    const t = setTimeout(() => setDebounced(search), 300);
    return () => clearTimeout(t);
  }, [search]);

  useEffect(() => {
    if (!open && params.get("new") === "1") {
      params.delete("new");
      setParams(params, { replace: true });
    }
  }, [open, params, setParams]);

  const list = useQuery({
    queryKey: ["relationships", debounced, status === "all" ? "" : status, ""],
    queryFn: () =>
      apiGet<Relationship[]>(
        `/relationships?q=${encodeURIComponent(debounced)}&status=${encodeURIComponent(status === "all" ? "" : status)}`,
      ),
  });

  const rows = useMemo(() => list.data ?? [], [list.data]);
  const totals = useMemo(() => networkTotals(rows.map(valueInputsOf)), [rows]);
  const medians = useMemo(() => {
    const m = new Map<string, number>();
    for (const r of rows) if (!m.has(r.currency)) m.set(r.currency, medianOpportunityValue(rows, r.currency));
    return m;
  }, [rows]);

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <SectionHeading
        eyebrow="Capture · Organize"
        title="Your network"
        action={
          <Button size="sm" onClick={() => setOpen(true)} data-testid="contacts-add-button">
            <Plus className="mr-2 h-4 w-4" aria-hidden />
            Add connection
          </Button>
        }
        testId="contacts-heading"
      />

      <div className="glass flex flex-col gap-3 rounded-xl p-4 sm:flex-row sm:items-end">
        <div className="flex-1 space-y-1.5">
          <Label htmlFor="contact-search">Search</Label>
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
            <Input
              id="contact-search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Name, company or event"
              className="pl-9"
              data-testid="contacts-search-input"
            />
          </div>
        </div>
        <div className="w-full space-y-1.5 sm:w-52">
          <Label htmlFor="contact-status">Relationship status</Label>
          <Select value={status} onValueChange={(value: string) => setStatus(value)}>
            <SelectTrigger id="contact-status" data-testid="contacts-status-filter">
              <SelectValue>{(v) => ((v as string) === "all" ? "All statuses" : (v as string))}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All statuses</SelectItem>
              {RELATIONSHIP_STATUSES.map((s) => (
                <SelectItem key={s} value={s}>
                  {s}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      {totals.length > 0 && (
        <section className="glass flex flex-wrap items-center gap-x-6 gap-y-2 rounded-xl p-4" aria-label="Network value" data-testid="network-value">
          {totals.map((t) => (
            <div key={t.currency} className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
              <p className="label-caps">{totals.length > 1 ? `Network value · ${t.currency}` : "Network value"}</p>
              <p className="dense text-sm">
                Face <span className="font-heading font-semibold">{formatMoney(t.face, t.currency)}</span>
              </p>
              <p className="dense text-sm">
                Potential <span className="font-heading font-semibold text-sky">{formatMoney(t.potential, t.currency)}</span>
              </p>
            </div>
          ))}
          <p className="dense basis-full text-xs text-muted-foreground">
            Face value is what these relationships are worth today, adjusted for stage and strength. Potential is what they could become if you keep them warm.
          </p>
        </section>
      )}

      {list.isLoading && <LoadingState testId="contacts-loading" />}
      {list.isError && <ErrorState testId="contacts-error" />}
      {list.data?.length === 0 && (
        <EmptyState
          icon={<Users className="h-5 w-5" />}
          title={debounced || status !== "all" ? "No matches" : "You haven't added anyone yet."}
          body={
            debounced || status !== "all"
              ? "Try a different search or clear the filters."
              : "A connection is not just a contact. Capture the people you meet and what you discussed."
          }
          action={
            <Button size="sm" onClick={() => setOpen(true)} data-testid="contacts-empty-cta">
              Add Your First Connection
            </Button>
          }
          testId="contacts-empty"
        />
      )}

      <ul className="grid gap-3 md:grid-cols-2" data-testid="contacts-list">
        {rows.map((r) => (
          <li key={r.id}>
            <Link
              to={`/contacts/${r.id}`}
              className="glass block rounded-xl p-4 transition-transform duration-200 hover:-translate-y-0.5"
              data-testid={`contact-card-${r.id}`}
            >
              <div className="flex items-start gap-3">
                <Avatar name={r.name} url={r.avatar_url || undefined} />
                <div className="min-w-0 flex-1">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate font-semibold" data-testid={`contact-name-${r.id}`}>
                        {r.name}
                      </p>
                      <p className="dense truncate text-xs text-muted-foreground">
                        {r.position}
                        {r.company ? ` @ ${r.company}` : ""}
                      </p>
                    </div>
                    <StatusBadge status={r.status} testId={`contact-status-${r.id}`} />
                  </div>
                  <p className="dense mt-2 truncate text-xs text-muted-foreground">
                    Met: {r.event || r.met_at || "—"}
                  </p>
                  {r.next_action && (
                    <p className="dense mt-1 truncate text-xs text-sky" data-testid={`contact-next-action-${r.id}`}>
                      Next: {r.next_action} · due {r.next_action_due}
                    </p>
                  )}
                  {r.tags.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {r.tags.slice(0, 3).map((t) => (
                        <span key={t} className="dense rounded-full bg-secondary/70 px-2 py-0.5 text-[0.68rem] text-secondary-foreground">
                          <Filter className="mr-1 inline h-2.5 w-2.5" aria-hidden />
                          {t}
                        </span>
                      ))}
                    </div>
                  )}
                  <div className="mt-3 space-y-1.5">
                    <HealthBar
                      value={relationshipValue(valueInputsOf(r), { medianValue: medians.get(r.currency) }).health}
                      testId={`contact-health-${r.id}`}
                    />
                    <RelationshipValueSummary
                      input={valueInputsOf(r)}
                      medianValue={medians.get(r.currency)}
                      compact
                      testId={`contact-value-${r.id}`}
                    />
                  </div>
                </div>
              </div>
            </Link>
          </li>
        ))}
      </ul>

      <AddConnectionDialog open={open} onOpenChange={setOpen} />
    </div>
  );
}
