// Blog CMS: write articles visually, add images, save drafts, publish, unpublish and delete.
// Data lives in Supabase (`blog_posts`, `blog-media` Storage); RLS restricts writes to admins.
// Articles are stored as Markdown behind the scenes, so the public blog renders them unchanged.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ChevronDown, Eye, EyeOff, FileUp, ImagePlus, PenLine, Plus, Save, Search, Send, Trash2, X,
} from "lucide-react";
import { toast } from "sonner";
import { Markdown, SAFE_IMAGE_URL } from "@/components/blog/Markdown";
import { ErrorState, LoadingState } from "@/components/kit";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { RichTextEditor } from "@/components/admin/RichTextEditor";
import { adminDeletePost, adminListPosts, adminSavePost, adminSetPublished, isValidSlug, slugify } from "@/lib/blogApi";
import { plainExcerpt, readMinutes, wordCount } from "@/lib/blogEditor";
import { IMAGE_ACCEPT, isSafeImageUrl, uploadBlogImage, validateImageFile } from "@/lib/blogMedia";
import type { BlogPost } from "@/types";

interface Draft {
  title: string;
  slug: string;
  category: string;
  tagsText: string;
  excerpt: string;
  body: string;
  cover_url: string;
  seo_title: string;
  seo_description: string;
  published: boolean;
}

const EMPTY: Draft = {
  title: "", slug: "", category: "Networking", tagsText: "", excerpt: "", body: "",
  cover_url: "", seo_title: "", seo_description: "", published: false,
};

const CATEGORIES = ["Networking", "Digital Networking", "Networking Habits", "About DigiCon", "Product", "Guides"];

const fromPost = (p: BlogPost): Draft => ({
  title: p.title, slug: p.slug, category: p.category, tagsText: p.tags.join(", "), excerpt: p.excerpt,
  body: p.body, cover_url: p.cover_url, seo_title: p.seo_title, seo_description: p.seo_description,
  published: p.published,
});

const snapshot = (d: Draft) => JSON.stringify(d);

function Counter({ value, max }: { value: string; max: number }) {
  const n = value.length;
  return <span className={`dense text-xs ${n > max ? "text-destructive" : "text-muted-foreground"}`}>{n}/{max}</span>;
}

/* ------------------------------------------------------------------ */
/*  Featured (cover) image: upload or URL                               */
/* ------------------------------------------------------------------ */

function CoverImageField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [showUrl, setShowUrl] = useState(false);

  const pick = async (file: File | undefined) => {
    if (!file) return;
    const problem = validateImageFile(file);
    if (problem) { toast.error(problem); return; }
    setBusy(true);
    try {
      onChange(await uploadBlogImage(file));
      toast.success("Featured image uploaded");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't upload that image.");
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const ok = value !== "" && SAFE_IMAGE_URL.test(value);
  return (
    <div className="space-y-2">
      <Label>Featured image</Label>
      <div
        className="relative overflow-hidden rounded-lg border border-dashed border-border bg-muted/20"
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => { e.preventDefault(); void pick(e.dataTransfer.files?.[0]); }}
      >
        {ok ? (
          <>
            <img src={value} alt="Featured image preview" className="aspect-[2/1] w-full object-cover" referrerPolicy="no-referrer" />
            <Button type="button" size="icon-sm" variant="secondary" className="absolute right-2 top-2" aria-label="Remove featured image"
              onClick={() => onChange("")}><X /></Button>
          </>
        ) : (
          <div className="flex aspect-[2/1] flex-col items-center justify-center gap-2 p-4 text-center">
            <ImagePlus className="h-6 w-6 text-muted-foreground" aria-hidden />
            <p className="dense text-xs text-muted-foreground">WebP, PNG or JPG · up to 5 MB · 2:1 looks best</p>
          </div>
        )}
      </div>
      <div className="flex flex-wrap gap-2">
        <input ref={fileRef} type="file" accept={IMAGE_ACCEPT} className="hidden" onChange={(e) => void pick(e.target.files?.[0])}
          data-testid="admin-post-cover-file" />
        <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => fileRef.current?.click()}>
          {busy ? "Uploading…" : ok ? "Replace image" : "Upload image"}
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={() => setShowUrl((s) => !s)} aria-expanded={showUrl}>
          Use an image address
        </Button>
      </div>
      {showUrl && (
        <div className="space-y-1">
          <Input value={value} placeholder="https://…/cover.webp" onChange={(e) => onChange(e.target.value.trim())}
            aria-label="Featured image address" aria-invalid={value !== "" && !isSafeImageUrl(value)} data-testid="admin-post-cover" />
          {value !== "" && !isSafeImageUrl(value) && <p className="text-xs text-destructive">Use an https image address.</p>}
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */

export function AdminBlogCms() {
  const qc = useQueryClient();
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const [baseline, setBaseline] = useState(() => snapshot(EMPTY));
  const [editingId, setEditingId] = useState<string | null>(null);
  const [docKey, setDocKey] = useState("new:0");
  const [slugTouched, setSlugTouched] = useState(false);
  const [preview, setPreview] = useState(false);
  const [filter, setFilter] = useState<"all" | "published" | "draft">("all");
  const [query, setQuery] = useState("");
  const [libraryOpen, setLibraryOpen] = useState(true);
  const [savedAt, setSavedAt] = useState<Date | null>(null);
  const editorTopRef = useRef<HTMLElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const nonce = useRef(0);

  const posts = useQuery({ queryKey: ["admin-posts"], queryFn: adminListPosts, retry: false });
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setDraft((d) => ({ ...d, [k]: v }));
  const dirty = snapshot(draft) !== baseline;

  // Warn before leaving the page with unsaved work.
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ""; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["admin-posts"] });
    qc.invalidateQueries({ queryKey: ["posts"] });
    qc.invalidateQueries({ queryKey: ["post"] });
    qc.invalidateQueries({ queryKey: ["admin-stats"] });
  };

  const confirmDiscard = () => !dirty || window.confirm("You have unsaved changes. Discard them?");

  /** Bring the editor into view only if its top has scrolled off-screen — never jump to the page top. */
  const revealEditor = () => {
    requestAnimationFrame(() => {
      const el = editorTopRef.current;
      if (!el) return;
      const top = el.getBoundingClientRect().top;
      if (top < 0 || top > window.innerHeight * 0.6) {
        const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
        el.scrollIntoView({ block: "start", behavior: reduced ? "auto" : "smooth" });
      }
    });
  };

  const open = (next: Draft, id: string | null) => {
    setDraft(next);
    setBaseline(snapshot(next));
    setEditingId(id);
    setSlugTouched(id !== null);
    setPreview(false);
    setSavedAt(null);
    nonce.current += 1;
    setDocKey(`${id ?? "new"}:${nonce.current}`);
    if (window.matchMedia?.("(max-width: 1023px)").matches) setLibraryOpen(false);
    revealEditor();
  };

  const newArticle = () => { if (confirmDiscard()) open(EMPTY, null); };
  const load = (p: BlogPost) => { if (p.id === editingId && !dirty) return; if (confirmDiscard()) open(fromPost(p), p.id); };

  const save = useMutation({
    mutationFn: async (vars: { publish: boolean; snap: Draft }) => {
      const saved = await adminSavePost(editingId, {
        slug: vars.snap.slug,
        title: vars.snap.title,
        excerpt: vars.snap.excerpt,
        body: vars.snap.body,
        category: vars.snap.category,
        tags: vars.snap.tagsText.split(",").map((t) => t.trim()).filter(Boolean),
        cover_url: vars.snap.cover_url,
        seo_title: vars.snap.seo_title,
        seo_description: vars.snap.seo_description,
        published: vars.publish,
      });
      return { saved, snap: { ...vars.snap, published: vars.publish } };
    },
    onSuccess: ({ saved, snap }) => {
      refresh();
      setEditingId(saved.id);
      setSlugTouched(true);
      setDraft((d) => ({ ...d, published: saved.published }));
      setBaseline(snapshot(snap));
      setSavedAt(new Date());
      toast.success(saved.published ? (draft.published ? "Changes published" : "Article published") : "Draft saved");
    },
    onError: (e: unknown) => toast.error(e instanceof Error && e.message ? e.message : "Couldn't save that article."),
  });

  const toggle = useMutation({
    mutationFn: (p: BlogPost) => adminSetPublished(p.id, !p.published),
    onSuccess: (_d, p) => {
      refresh();
      if (p.id === editingId) {
        setDraft((d) => ({ ...d, published: !p.published }));
        setBaseline((b) => snapshot({ ...(JSON.parse(b) as Draft), published: !p.published }));
      }
      toast.success(p.published ? "Article unpublished" : "Article published");
    },
    onError: () => toast.error("Couldn't change publication state."),
  });

  const remove = useMutation({
    mutationFn: (id: string) => adminDeletePost(id),
    onSuccess: (_d, id) => {
      refresh();
      if (id === editingId) open(EMPTY, null);
      toast.success("Article deleted");
    },
    onError: () => toast.error("Couldn't delete that article."),
  });

  const askDelete = (id: string, title: string) => {
    if (window.confirm(`Delete “${title || "Untitled"}”? This cannot be undone.`)) remove.mutate(id);
  };

  const onImport = async (file: File | undefined) => {
    if (!file) return;
    if (file.size > 1_000_000) { toast.error("That file is too large (max 1 MB)."); return; }
    if (!confirmDiscard()) return;
    const raw = (await file.text()).replace(/\r\n?/g, "\n").trim();
    const m = /^#\s+(.+)\n+/.exec(raw);
    const title = m ? m[1].trim() : file.name.replace(/\.(md|markdown|txt)$/i, "");
    const body = m ? raw.slice(m[0].length) : raw;
    open({ ...EMPTY, title, slug: slugify(title), body, excerpt: plainExcerpt(body) }, null);
    setBaseline(snapshot(EMPTY)); // imported content counts as unsaved
    setSlugTouched(false);
    toast.success("File imported. Review it, then save or publish.");
    if (fileRef.current) fileRef.current.value = "";
  };

  const slugOk = draft.slug === "" || isValidSlug(draft.slug);
  const coverOk = draft.cover_url === "" || isSafeImageUrl(draft.cover_url);
  const canSave = draft.title.trim().length >= 3 && draft.slug.length > 0 && slugOk && coverOk && !save.isPending;
  const words = wordCount(draft.body);

  const doSave = useCallback((publish: boolean) => {
    if (!canSave) {
      toast.error(draft.title.trim().length < 3 ? "Add a title (at least 3 characters) first." : "Check the URL slug and featured image.");
      return;
    }
    save.mutate({ publish, snap: draft });
  }, [canSave, draft, save]);

  // Ctrl/Cmd+S saves without changing whether the article is live.
  const onKeyDown = (e: React.KeyboardEvent) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
      e.preventDefault();
      doSave(draft.published);
    }
  };

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (posts.data ?? [])
      .filter((p) => filter === "all" || (filter === "published" ? p.published : !p.published))
      .filter((p) => !q || p.title.toLowerCase().includes(q) || p.slug.includes(q) || p.category.toLowerCase().includes(q));
  }, [posts.data, filter, query]);

  const status = !editingId ? "New article" : draft.published ? "Published" : "Draft";

  return (
    <div className="grid items-start gap-4 lg:grid-cols-[19rem_minmax(0,1fr)]" onKeyDown={onKeyDown}>
      {/* ---------------------------- library ---------------------------- */}
      <aside className="glass rounded-xl p-4 lg:sticky lg:top-4 lg:max-h-[calc(100vh-2rem)] lg:overflow-y-auto" aria-label="Articles">
        <div className="flex items-center justify-between gap-2">
          <button type="button" className="font-heading flex items-center gap-1 text-base font-bold lg:pointer-events-none"
            onClick={() => setLibraryOpen((o) => !o)} aria-expanded={libraryOpen}>
            Articles {posts.data && <span className="dense text-sm font-normal text-muted-foreground">({posts.data.length})</span>}
            <ChevronDown className={`h-4 w-4 transition-transform lg:hidden ${libraryOpen ? "rotate-180" : ""}`} aria-hidden />
          </button>
          <Button size="sm" onClick={newArticle} data-testid="admin-post-new"><Plus className="mr-1 h-4 w-4" aria-hidden /> New</Button>
        </div>

        <div className={`${libraryOpen ? "block" : "hidden"} mt-3 space-y-3 lg:block`}>
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" aria-hidden />
            <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search articles" className="pl-8" aria-label="Search articles" />
          </div>
          <div className="flex gap-1 text-xs">
            {(["all", "published", "draft"] as const).map((f) => (
              <button key={f} type="button" onClick={() => setFilter(f)} aria-pressed={filter === f}
                className={`rounded-md px-2.5 py-1 capitalize ${filter === f ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted"}`}>
                {f === "draft" ? "drafts" : f}
              </button>
            ))}
          </div>

          {posts.isLoading && <LoadingState testId="admin-posts-loading" />}
          {posts.isError && <ErrorState label="Couldn't load articles. Apply the blog_posts migration and make sure your account has the admin role." testId="admin-posts-error" />}

          <ul className="space-y-1.5" data-testid="admin-posts-list">
            {shown.map((p) => {
              const active = p.id === editingId;
              return (
                <li key={p.id} data-testid={`admin-post-${p.id}`}
                  className={`group flex items-center gap-2 rounded-lg border p-2 ${active ? "border-sky/60 bg-sky/10" : "border-transparent hover:bg-muted/50"}`}>
                  <button type="button" className="flex min-w-0 flex-1 items-center gap-2 text-left" onClick={() => load(p)}
                    aria-current={active ? "true" : undefined} data-testid={`admin-post-edit-${p.id}`}>
                    {p.cover_url && SAFE_IMAGE_URL.test(p.cover_url) ? (
                      <img src={p.cover_url} alt="" className="h-10 w-14 shrink-0 rounded object-cover" referrerPolicy="no-referrer"
                        onError={(e) => { e.currentTarget.style.visibility = "hidden"; }} />
                    ) : (
                      <span className="flex h-10 w-14 shrink-0 items-center justify-center rounded bg-muted"><PenLine className="h-4 w-4 text-muted-foreground" aria-hidden /></span>
                    )}
                    <span className="min-w-0">
                      <span className="line-clamp-2 text-sm font-medium leading-snug">{p.title}</span>
                      <span className="dense flex items-center gap-1.5 text-xs text-muted-foreground">
                        <span className={`h-1.5 w-1.5 rounded-full ${p.published ? "bg-success" : "bg-warning"}`} aria-hidden />
                        {p.published ? "Published" : "Draft"} · {p.category}
                      </span>
                    </span>
                  </button>
                  <div className="flex shrink-0 flex-col gap-0.5 opacity-100 lg:opacity-0 lg:group-focus-within:opacity-100 lg:group-hover:opacity-100">
                    <Button size="icon-sm" variant="ghost" aria-label={p.published ? `Unpublish ${p.title}` : `Publish ${p.title}`}
                      title={p.published ? "Unpublish" : "Publish"} onClick={() => toggle.mutate(p)} data-testid={`admin-post-toggle-${p.id}`}>
                      {p.published ? <EyeOff /> : <Send />}
                    </Button>
                    <Button size="icon-sm" variant="ghost" aria-label={`Delete ${p.title}`} title="Delete"
                      onClick={() => askDelete(p.id, p.title)} data-testid={`admin-post-delete-${p.id}`}>
                      <Trash2 className="text-destructive" />
                    </Button>
                  </div>
                </li>
              );
            })}
            {posts.data && shown.length === 0 && <li className="dense px-1 text-sm text-muted-foreground">No articles match.</li>}
          </ul>
        </div>
      </aside>

      {/* ---------------------------- editor ---------------------------- */}
      <section ref={editorTopRef} className="glass scroll-mt-16 rounded-xl lg:scroll-mt-4" aria-label="Article editor">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 p-4">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant={draft.published ? "outline" : "secondary"} className="dense" data-testid="admin-post-status">{status}</Badge>
            <span className="dense text-xs text-muted-foreground" role="status" aria-live="polite">
              {save.isPending ? "Saving…" : dirty ? "Unsaved changes" : savedAt ? `Saved ${savedAt.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}` : editingId ? "All changes saved" : ""}
            </span>
          </div>
          <div className="flex flex-wrap gap-2">
            <input ref={fileRef} type="file" accept=".md,.markdown,.txt,text/markdown,text/plain" className="hidden"
              onChange={(e) => void onImport(e.target.files?.[0])} data-testid="admin-post-import-input" />
            <Button type="button" variant="ghost" size="sm" onClick={() => fileRef.current?.click()} data-testid="admin-post-import">
              <FileUp className="mr-1.5 h-4 w-4" aria-hidden /> Import text
            </Button>
            <Button type="button" variant={preview ? "secondary" : "outline"} size="sm" onClick={() => setPreview((p) => !p)}
              aria-pressed={preview} data-testid="admin-post-tab-preview">
              {preview ? <><PenLine className="mr-1.5 h-4 w-4" aria-hidden /> Back to editing</> : <><Eye className="mr-1.5 h-4 w-4" aria-hidden /> Preview</>}
            </Button>
          </div>
        </div>

        <div className="space-y-5 p-4 sm:p-5">
          <div className="space-y-1.5">
            <Label htmlFor="bp-title" className="sr-only">Title</Label>
            <Input id="bp-title" value={draft.title} placeholder="Article title" data-testid="admin-post-title"
              className="font-heading h-auto border-0 border-b border-border/60 bg-transparent px-0 py-2 text-2xl font-bold shadow-none focus-visible:ring-0 sm:text-3xl"
              onChange={(e) => {
                const title = e.target.value;
                setDraft((d) => ({ ...d, title, slug: slugTouched ? d.slug : slugify(title) }));
              }} />
          </div>

          {/* Kept mounted while previewing so undo history and caret survive. */}
          <div className={preview ? "hidden" : "block"}>
            <RichTextEditor docKey={docKey} initialMarkdown={draft.body} onChange={(md) => set("body", md)} onUploadImage={uploadBlogImage} />
          </div>
          {preview && (
            <div className="rounded-md border border-border/60 p-5" data-testid="admin-post-preview">
              {draft.cover_url && SAFE_IMAGE_URL.test(draft.cover_url) && (
                <img src={draft.cover_url} alt="" className="mb-6 aspect-[2/1] w-full rounded-xl object-cover" referrerPolicy="no-referrer" />
              )}
              {draft.excerpt && <p className="dense mb-6 text-lg text-muted-foreground">{draft.excerpt}</p>}
              {draft.body.trim() ? <Markdown source={draft.body} className="dense text-base leading-relaxed" /> : <p className="text-sm text-muted-foreground">Nothing to preview yet.</p>}
            </div>
          )}
          <p className="dense -mt-3 text-xs text-muted-foreground">{words.toLocaleString()} words · {readMinutes(words)} min read · Ctrl/⌘+S saves</p>

          <div className="grid gap-5 md:grid-cols-2">
            <CoverImageField value={draft.cover_url} onChange={(v) => set("cover_url", v)} />

            <div className="space-y-4">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <Label htmlFor="bp-excerpt">Summary</Label>
                  <button type="button" className="dense text-xs font-medium text-sky hover:underline"
                    onClick={() => set("excerpt", plainExcerpt(draft.body))}>Use first paragraph</button>
                </div>
                <Textarea id="bp-excerpt" rows={3} value={draft.excerpt} onChange={(e) => set("excerpt", e.target.value)} data-testid="admin-post-excerpt"
                  placeholder="One or two sentences shown on the blog list and in link previews." />
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="bp-category">Category</Label>
                  <Input id="bp-category" list="bp-categories" value={draft.category} onChange={(e) => set("category", e.target.value)} data-testid="admin-post-category" />
                  <datalist id="bp-categories">{CATEGORIES.map((c) => <option key={c} value={c} />)}</datalist>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="bp-tags">Tags</Label>
                  <Input id="bp-tags" value={draft.tagsText} placeholder="follow-up, events" onChange={(e) => set("tagsText", e.target.value)} data-testid="admin-post-tags" />
                </div>
              </div>
            </div>
          </div>

          <details className="group rounded-lg border border-border/60 p-4" open={!slugOk || undefined}>
            <summary className="cursor-pointer select-none text-sm font-medium">Web address &amp; search appearance</summary>
            <div className="mt-4 space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="bp-slug">Web address</Label>
                <div className="flex items-center gap-2">
                  <span className="dense text-sm text-muted-foreground">/blog/</span>
                  <Input id="bp-slug" value={draft.slug} aria-invalid={!slugOk} data-testid="admin-post-slug"
                    onChange={(e) => { setSlugTouched(true); set("slug", e.target.value.toLowerCase()); }} />
                </div>
                {!slugOk && <p className="text-xs text-destructive">Use lowercase letters, numbers and single hyphens only.</p>}
                {editingId && draft.published && <p className="dense text-xs text-muted-foreground">Changing the address of a published article breaks links people have already shared.</p>}
              </div>
              <div className="space-y-1.5">
                <div className="flex justify-between"><Label htmlFor="bp-seo-title">Search title</Label><Counter value={draft.seo_title} max={60} /></div>
                <Input id="bp-seo-title" value={draft.seo_title} placeholder={draft.title} onChange={(e) => set("seo_title", e.target.value)} data-testid="admin-post-seo-title" />
              </div>
              <div className="space-y-1.5">
                <div className="flex justify-between"><Label htmlFor="bp-seo-desc">Search description</Label><Counter value={draft.seo_description} max={160} /></div>
                <Textarea id="bp-seo-desc" rows={2} value={draft.seo_description} placeholder={draft.excerpt} onChange={(e) => set("seo_description", e.target.value)} data-testid="admin-post-seo-description" />
              </div>
            </div>
          </details>
        </div>

        {/* Actions stay on screen however long the article is. */}
        <div className="sticky bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-20 flex lg:bottom-0 flex-wrap items-center gap-2 rounded-b-xl border-t border-border/60 bg-background/95 p-3 backdrop-blur sm:px-5">
          {draft.published && editingId ? (
            <>
              <Button onClick={() => doSave(true)} disabled={save.isPending} data-testid="admin-post-publish">
                <Send className="mr-2 h-4 w-4" aria-hidden /> Update<span className="hidden sm:inline">&nbsp;live article</span>
              </Button>
              <Button variant="outline" onClick={() => doSave(false)} disabled={save.isPending} data-testid="admin-post-save">
                <EyeOff className="mr-2 h-4 w-4" aria-hidden /> Unpublish
              </Button>
            </>
          ) : (
            <>
              <Button onClick={() => doSave(true)} disabled={save.isPending} data-testid="admin-post-publish">
                <Send className="mr-2 h-4 w-4" aria-hidden /> Publish
              </Button>
              <Button variant="outline" onClick={() => doSave(false)} disabled={save.isPending} data-testid="admin-post-save">
                <Save className="mr-2 h-4 w-4" aria-hidden /> Save draft
              </Button>
            </>
          )}
          {editingId && (
            <Button variant="ghost" className="text-destructive" onClick={() => askDelete(editingId, draft.title)} disabled={remove.isPending}
              data-testid="admin-post-delete-current">
              <Trash2 className="h-4 w-4 sm:mr-2" aria-hidden /><span className="sr-only sm:not-sr-only">Delete</span>
            </Button>
          )}
          {editingId && draft.published && draft.slug && !dirty && (
            <Link to={`/blog/${draft.slug}`} target="_blank" rel="noopener" className="dense ml-auto hidden shrink-0 sm:inline-flex items-center gap-1.5 text-sm text-sky hover:underline">
              View live <Eye className="h-3.5 w-3.5" aria-hidden />
            </Link>
          )}
        </div>
      </section>
    </div>
  );
}
