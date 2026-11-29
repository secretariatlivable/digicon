// Blog CMS: write, preview, save as draft and publish articles.
// Data lives in Supabase (`blog_posts`); RLS restricts writes to admins.
import { useMemo, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Bold, ExternalLink, EyeOff, FileUp, Heading2, Heading3, Italic, Link2, List, ListOrdered,
  Minus, Plus, Quote, Save, Send, Table, Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { Markdown } from "@/components/blog/Markdown";
import { ErrorState, LoadingState, SectionHeading } from "@/components/kit";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { adminDeletePost, adminListPosts, adminSavePost, adminSetPublished, isValidSlug, slugify } from "@/lib/blogApi";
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

const wordCount = (s: string) => s.trim().split(/\s+/).filter(Boolean).length;

function plainExcerpt(body: string): string {
  const para = body
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .find((p) => p && !/^(#|>|[-*+]\s|\d+[.)]\s|\||```|---)/.test(p));
  if (!para) return "";
  const text = para.replace(/\[([^\]]+)\]\([^)]+\)/g, "$1").replace(/[*_`]/g, "").replace(/\s+/g, " ");
  if (text.length <= 200) return text;
  return text.slice(0, 197).replace(/\s+\S*$/, "") + "…";
}

function Counter({ value, max }: { value: string; max: number }) {
  const n = value.length;
  return <span className={`dense text-xs ${n > max ? "text-destructive" : "text-muted-foreground"}`}>{n}/{max}</span>;
}

function ToolBtn({ label, onClick, children }: { label: string; onClick: () => void; children: ReactNode }) {
  return (
    <Button type="button" size="icon-sm" variant="ghost" aria-label={label} title={label} onClick={onClick}>
      {children}
    </Button>
  );
}

export function AdminBlogCms() {
  const qc = useQueryClient();
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [slugTouched, setSlugTouched] = useState(false);
  const [tab, setTab] = useState<"write" | "preview">("write");
  const [filter, setFilter] = useState<"all" | "published" | "draft">("all");
  const bodyRef = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const posts = useQuery({ queryKey: ["admin-posts"], queryFn: adminListPosts, retry: false });
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setDraft((d) => ({ ...d, [k]: v }));

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["admin-posts"] });
    qc.invalidateQueries({ queryKey: ["posts"] });
    qc.invalidateQueries({ queryKey: ["post"] });
    qc.invalidateQueries({ queryKey: ["admin-stats"] });
  };

  const reset = () => {
    setDraft(EMPTY);
    setEditingId(null);
    setSlugTouched(false);
    setTab("write");
  };

  const load = (p: BlogPost) => {
    setEditingId(p.id);
    setSlugTouched(true);
    setTab("write");
    setDraft({
      title: p.title, slug: p.slug, category: p.category, tagsText: p.tags.join(", "), excerpt: p.excerpt,
      body: p.body, cover_url: p.cover_url, seo_title: p.seo_title, seo_description: p.seo_description,
      published: p.published,
    });
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const save = useMutation({
    mutationFn: (publish: boolean) =>
      adminSavePost(editingId, {
        slug: draft.slug,
        title: draft.title,
        excerpt: draft.excerpt,
        body: draft.body,
        category: draft.category,
        tags: draft.tagsText.split(",").map((t) => t.trim()).filter(Boolean),
        cover_url: draft.cover_url,
        seo_title: draft.seo_title,
        seo_description: draft.seo_description,
        published: publish,
      }),
    onSuccess: (saved) => {
      refresh();
      setEditingId(saved.id);
      set("published", saved.published);
      toast.success(saved.published ? "Article published" : "Draft saved");
    },
    onError: (e: unknown) => toast.error(e instanceof Error && e.message ? e.message : "Couldn't save that article."),
  });

  const toggle = useMutation({
    mutationFn: (p: BlogPost) => adminSetPublished(p.id, !p.published),
    onSuccess: () => { refresh(); toast.success("Publication state updated"); },
    onError: () => toast.error("Couldn't change publication state."),
  });

  const remove = useMutation({
    mutationFn: (id: string) => adminDeletePost(id),
    onSuccess: (_d, id) => { refresh(); if (id === editingId) reset(); toast.success("Article deleted"); },
    onError: () => toast.error("Couldn't delete that article."),
  });

  /* ------------------------- editor helpers ------------------------- */
  const edit = (fn: (sel: string) => { text: string; select?: [number, number] }) => {
    const el = bodyRef.current;
    if (!el) return;
    const start = el.selectionStart, end = el.selectionEnd;
    const { text, select } = fn(draft.body.slice(start, end));
    const next = draft.body.slice(0, start) + text + draft.body.slice(end);
    set("body", next);
    requestAnimationFrame(() => {
      el.focus();
      const [a, b] = select ?? [start + text.length, start + text.length];
      el.setSelectionRange(start + a, start + b);
    });
  };
  const wrap = (mark: string, ph: string) => edit((s) => {
    const inner = s || ph;
    return { text: `${mark}${inner}${mark}`, select: [mark.length, mark.length + inner.length] };
  });
  const linePrefix = (prefix: (i: number) => string, ph: string) => edit((s) => {
    const lines = (s || ph).split("\n");
    const text = lines.map((l, i) => prefix(i) + l).join("\n");
    return { text, select: [0, text.length] };
  });
  const insertBlock = (block: string) => edit(() => ({ text: `\n\n${block}\n\n` }));

  const onImport = async (file: File | undefined) => {
    if (!file) return;
    if (file.size > 1_000_000) return toast.error("That file is too large (max 1 MB).");
    const raw = (await file.text()).replace(/\r\n?/g, "\n").trim();
    const m = /^#\s+(.+)\n+/.exec(raw);
    const title = m ? m[1].trim() : file.name.replace(/\.(md|markdown|txt)$/i, "");
    const body = m ? raw.slice(m[0].length) : raw;
    setDraft((d) => ({
      ...d, title: d.title || title, slug: slugTouched ? d.slug : slugify(d.title || title), body,
      excerpt: d.excerpt || plainExcerpt(body),
    }));
    toast.success("File imported. Review it, then save or publish.");
    if (fileRef.current) fileRef.current.value = "";
  };

  const slugOk = draft.slug === "" || isValidSlug(draft.slug);
  const canSave = draft.title.trim().length >= 3 && draft.slug.length > 0 && slugOk && !save.isPending;
  const words = wordCount(draft.body);

  const shown = useMemo(
    () => (posts.data ?? []).filter((p) => filter === "all" || (filter === "published" ? p.published : !p.published)),
    [posts.data, filter],
  );

  return (
    <div className="space-y-4">
      <section className="glass space-y-4 rounded-xl p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <SectionHeading eyebrow={editingId ? "Editing article" : "New article"} title="Write & publish" />
          <div className="flex flex-wrap gap-2">
            <input ref={fileRef} type="file" accept=".md,.markdown,.txt,text/markdown,text/plain" className="hidden"
              onChange={(e) => void onImport(e.target.files?.[0])} data-testid="admin-post-import-input" />
            <Button type="button" variant="outline" size="sm" onClick={() => fileRef.current?.click()} data-testid="admin-post-import">
              <FileUp className="mr-2 h-4 w-4" aria-hidden /> Import .md / .txt
            </Button>
            {editingId && (
              <Button type="button" variant="ghost" size="sm" onClick={reset} data-testid="admin-post-new">
                <Plus className="mr-2 h-4 w-4" aria-hidden /> New article
              </Button>
            )}
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-3">
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="bp-title">Title</Label>
            <Input id="bp-title" value={draft.title} data-testid="admin-post-title"
              onChange={(e) => {
                const title = e.target.value;
                setDraft((d) => ({ ...d, title, slug: slugTouched ? d.slug : slugify(title) }));
              }} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="bp-category">Category</Label>
            <Input id="bp-category" list="bp-categories" value={draft.category} onChange={(e) => set("category", e.target.value)} data-testid="admin-post-category" />
            <datalist id="bp-categories">{CATEGORIES.map((c) => <option key={c} value={c} />)}</datalist>
          </div>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="bp-slug">URL slug</Label>
          <div className="flex items-center gap-2">
            <span className="dense text-sm text-muted-foreground">/blog/</span>
            <Input id="bp-slug" value={draft.slug} aria-invalid={!slugOk} data-testid="admin-post-slug"
              onChange={(e) => { setSlugTouched(true); set("slug", e.target.value.toLowerCase()); }} />
          </div>
          {!slugOk && <p className="text-xs text-destructive">Use lowercase letters, numbers and single hyphens only.</p>}
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <Label htmlFor="bp-excerpt">Excerpt</Label>
            <button type="button" className="dense text-xs font-medium text-sky hover:underline"
              onClick={() => set("excerpt", plainExcerpt(draft.body))}>Generate from article</button>
          </div>
          <Textarea id="bp-excerpt" rows={2} value={draft.excerpt} onChange={(e) => set("excerpt", e.target.value)} data-testid="admin-post-excerpt" />
        </div>

        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Label htmlFor="bp-body">Article (Markdown)</Label>
            <div role="tablist" className="flex gap-1 text-sm">
              {(["write", "preview"] as const).map((t) => (
                <button key={t} type="button" role="tab" aria-selected={tab === t} onClick={() => setTab(t)}
                  className={`rounded-md px-3 py-1 capitalize ${tab === t ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted"}`}
                  data-testid={`admin-post-tab-${t}`}>{t}</button>
              ))}
            </div>
          </div>

          {tab === "write" ? (
            <>
              <div className="flex flex-wrap items-center gap-0.5 rounded-md border border-border/60 p-1">
                <ToolBtn label="Heading 2" onClick={() => linePrefix(() => "## ", "Heading")}><Heading2 className="h-4 w-4" /></ToolBtn>
                <ToolBtn label="Heading 3" onClick={() => linePrefix(() => "### ", "Subheading")}><Heading3 className="h-4 w-4" /></ToolBtn>
                <ToolBtn label="Bold" onClick={() => wrap("**", "bold text")}><Bold className="h-4 w-4" /></ToolBtn>
                <ToolBtn label="Italic" onClick={() => wrap("*", "italic text")}><Italic className="h-4 w-4" /></ToolBtn>
                <ToolBtn label="Link" onClick={() => edit((s) => {
                  const label = s || "link text";
                  const text = `[${label}](https://)`;
                  return { text, select: [label.length + 3, label.length + 11] };
                })}><Link2 className="h-4 w-4" /></ToolBtn>
                <ToolBtn label="Bulleted list" onClick={() => linePrefix(() => "- ", "List item")}><List className="h-4 w-4" /></ToolBtn>
                <ToolBtn label="Numbered list" onClick={() => linePrefix((i) => `${i + 1}. `, "List item")}><ListOrdered className="h-4 w-4" /></ToolBtn>
                <ToolBtn label="Quote" onClick={() => linePrefix(() => "> ", "Quote")}><Quote className="h-4 w-4" /></ToolBtn>
                <ToolBtn label="Table" onClick={() => insertBlock("| Column A | Column B |\n| --- | --- |\n| Cell | Cell |")}><Table className="h-4 w-4" /></ToolBtn>
                <ToolBtn label="Divider" onClick={() => insertBlock("---")}><Minus className="h-4 w-4" /></ToolBtn>
              </div>
              <Textarea id="bp-body" ref={bodyRef} rows={22} className="font-mono text-sm" value={draft.body}
                onChange={(e) => set("body", e.target.value)} data-testid="admin-post-body"
                placeholder={"Write in Markdown. Use ## for sections and ### for sub-sections.\nThe article title is added automatically as the page heading."} />
            </>
          ) : (
            <div className="min-h-[20rem] rounded-md border border-border/60 p-5" data-testid="admin-post-preview">
              {draft.body.trim() ? <Markdown source={draft.body} className="dense text-base leading-relaxed" /> : <p className="text-sm text-muted-foreground">Nothing to preview yet.</p>}
            </div>
          )}
          <p className="dense text-xs text-muted-foreground">{words.toLocaleString()} words · {Math.max(1, Math.ceil(words / 220))} min read</p>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="bp-tags">Tags (comma separated)</Label>
            <Input id="bp-tags" value={draft.tagsText} onChange={(e) => set("tagsText", e.target.value)} data-testid="admin-post-tags" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="bp-cover">Featured image URL</Label>
            <Input id="bp-cover" value={draft.cover_url} placeholder="https://digicon.ph/DigiCon_Banner.png" onChange={(e) => set("cover_url", e.target.value)} data-testid="admin-post-cover" />
          </div>
          <div className="space-y-1.5">
            <div className="flex justify-between"><Label htmlFor="bp-seo-title">SEO title</Label><Counter value={draft.seo_title} max={60} /></div>
            <Input id="bp-seo-title" value={draft.seo_title} onChange={(e) => set("seo_title", e.target.value)} data-testid="admin-post-seo-title" />
          </div>
          <div className="space-y-1.5">
            <div className="flex justify-between"><Label htmlFor="bp-seo-desc">Meta description</Label><Counter value={draft.seo_description} max={160} /></div>
            <Input id="bp-seo-desc" value={draft.seo_description} onChange={(e) => set("seo_description", e.target.value)} data-testid="admin-post-seo-description" />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 border-t border-border/60 pt-4">
          <Button onClick={() => save.mutate(true)} disabled={!canSave} data-testid="admin-post-publish">
            <Send className="mr-2 h-4 w-4" aria-hidden /> {editingId && draft.published ? "Save & keep published" : "Publish"}
          </Button>
          <Button variant="outline" onClick={() => save.mutate(false)} disabled={!canSave} data-testid="admin-post-save">
            <Save className="mr-2 h-4 w-4" aria-hidden /> {editingId && draft.published ? "Save as draft (unpublish)" : "Save draft"}
          </Button>
          {editingId && draft.published && draft.slug && (
            <Link to={`/blog/${draft.slug}`} target="_blank" className="dense ml-auto inline-flex items-center gap-1.5 text-sm text-sky hover:underline">
              View live <ExternalLink className="h-3.5 w-3.5" aria-hidden />
            </Link>
          )}
        </div>
      </section>

      <section className="glass rounded-xl p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <SectionHeading eyebrow="Library" title="All articles" />
          <div className="flex gap-1 text-sm">
            {(["all", "published", "draft"] as const).map((f) => (
              <button key={f} type="button" onClick={() => setFilter(f)}
                className={`rounded-md px-3 py-1 capitalize ${filter === f ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted"}`}>{f === "draft" ? "drafts" : f}</button>
            ))}
          </div>
        </div>
        {posts.isLoading && <LoadingState testId="admin-posts-loading" />}
        {posts.isError && <ErrorState label="Couldn't load articles. Apply the blog_posts migration and make sure your account has the admin role." testId="admin-posts-error" />}
        <ul className="mt-3 space-y-2.5" data-testid="admin-posts-list">
          {shown.map((p) => (
            <li key={p.id} className="glass-soft flex flex-wrap items-center gap-3 rounded-lg p-3" data-testid={`admin-post-${p.id}`}>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">{p.title}</p>
                <p className="dense truncate text-xs text-muted-foreground">{p.category} · /blog/{p.slug}</p>
              </div>
              <Badge variant={p.published ? "outline" : "secondary"} className="dense">{p.published ? "Published" : "Draft"}</Badge>
              <Button size="sm" variant="outline" onClick={() => load(p)} data-testid={`admin-post-edit-${p.id}`}>Edit</Button>
              <Button size="sm" variant="outline" onClick={() => toggle.mutate(p)} data-testid={`admin-post-toggle-${p.id}`}>
                {p.published ? <><EyeOff className="mr-1.5 h-4 w-4" aria-hidden /> Unpublish</> : <><Send className="mr-1.5 h-4 w-4" aria-hidden /> Publish</>}
              </Button>
              <Button size="icon-sm" variant="ghost" aria-label={`Delete ${p.title}`} data-testid={`admin-post-delete-${p.id}`}
                onClick={() => { if (window.confirm(`Delete “${p.title}”? This cannot be undone.`)) remove.mutate(p.id); }}>
                <Trash2 className="h-4 w-4 text-destructive" aria-hidden />
              </Button>
            </li>
          ))}
          {posts.data && shown.length === 0 && <li className="dense text-sm text-muted-foreground">No articles here yet.</li>}
        </ul>
      </section>
    </div>
  );
}
