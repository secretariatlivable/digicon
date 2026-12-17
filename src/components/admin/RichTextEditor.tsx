// Visual (WYSIWYG) article editor for the Blog CMS.
// Writers see formatted text; the article is still saved as Markdown, so the
// public renderer and every existing article keep working unchanged.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { EditorContent, useEditor, useEditorState, type Editor } from "@tiptap/react";
import {
  Bold, Columns3, ImagePlus, Italic, Link2, List, ListOrdered, Minus, Quote, Redo2, Rows3,
  Strikethrough, Table as TableIcon, Trash2, Undo2, Unlink,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { editorExtensions, normalizeMarkdown } from "@/lib/blogEditor";
import { IMAGE_ACCEPT, imageMimeType, isSafeImageUrl, validateImageFile } from "@/lib/blogMedia";

type Upload = (file: File) => Promise<string>;

interface Props {
  /** Changes when a different article is opened; the editor then reloads `initialMarkdown`. */
  docKey: string;
  initialMarkdown: string;
  onChange: (markdown: string) => void;
  onUploadImage: Upload;
}

const SAFE_LINK = /^(https?:\/\/[^\s]+|mailto:[^\s]+|tel:[+\d\s()-]+|\/(?!\/)[^\s]*|#[^\s]*)$/i;

const altFromName = (name: string) =>
  name.replace(/\.[a-z0-9]+$/i, "").replace(/[-_]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 120);

const imageFiles = (list: FileList | null | undefined) =>
  Array.from(list ?? []).filter((f) => f.type.startsWith("image/") || imageMimeType(f));

/* ------------------------------------------------------------------ */

function ToolBtn({ label, active, disabled, onClick, children }: {
  label: string; active?: boolean; disabled?: boolean; onClick: () => void; children: ReactNode;
}) {
  return (
    <Button
      type="button" size="icon-sm" variant={active ? "secondary" : "ghost"}
      aria-label={label} title={label} aria-pressed={active} disabled={disabled}
      // Keep the caret where it is: a mousedown on the button would otherwise blur the editor.
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
    >
      {children}
    </Button>
  );
}

const Sep = () => <span className="mx-1 h-5 w-px bg-border/70" aria-hidden />;

export function RichTextEditor({ docKey, initialMarkdown, onChange, onUploadImage }: Props) {
  const onChangeRef = useRef(onChange);
  const uploadRef = useRef(onUploadImage);
  useEffect(() => { onChangeRef.current = onChange; uploadRef.current = onUploadImage; });

  const [linkOpen, setLinkOpen] = useState(false);
  const [imageOpen, setImageOpen] = useState(false);
  const [uploading, setUploading] = useState(0);
  const editorRef = useRef<Editor | null>(null);

  // Uploads dropped / pasted files and inserts them where the caret (or drop point) is.
  const insertFiles = async (ed: Editor, files: File[], at?: number) => {
    for (const file of files) {
      const problem = validateImageFile(file);
      if (problem) { toast.error(`${file.name}: ${problem}`); continue; }
      setUploading((n) => n + 1);
      try {
        const src = await uploadRef.current(file);
        const chain = ed.chain().focus(undefined, { scrollIntoView: false });
        (at !== undefined ? chain.insertContentAt(at, { type: "image", attrs: { src, alt: altFromName(file.name) } }) : chain.setImage({ src, alt: altFromName(file.name) })).run();
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "Couldn't upload that image.");
      } finally {
        setUploading((n) => n - 1);
      }
    }
  };

  const editor = useEditor({
    extensions: editorExtensions("Start writing your article… Paste or drop images straight in."),
    content: initialMarkdown,
    contentType: "markdown",
    shouldRerenderOnTransaction: false,
    onUpdate: ({ editor: ed }) => onChangeRef.current(normalizeMarkdown(ed.getMarkdown())),
    editorProps: {
      attributes: {
        class: "blog-editor-content dense min-h-[24rem] px-5 py-4 text-base leading-relaxed outline-none",
        "aria-label": "Article body",
        "aria-multiline": "true",
        role: "textbox",
        "data-testid": "admin-post-body",
      },
      handlePaste: (_view, event) => {
        const files = imageFiles(event.clipboardData?.files);
        if (!files.length || !editorRef.current) return false;
        event.preventDefault();
        void insertFiles(editorRef.current, files);
        return true;
      },
      handleDrop: (view, event, _slice, moved) => {
        if (moved) return false;
        const files = imageFiles(event.dataTransfer?.files);
        if (!files.length || !editorRef.current) return false;
        event.preventDefault();
        const pos = view.posAtCoords({ left: event.clientX, top: event.clientY })?.pos;
        void insertFiles(editorRef.current, files, pos);
        return true;
      },
    },
  });
  useEffect(() => { editorRef.current = editor; }, [editor]);

  // Load a different article without remounting (and without moving the page).
  const loadedKey = useRef(docKey);
  useEffect(() => {
    if (!editor || loadedKey.current === docKey) return;
    loadedKey.current = docKey;
    editor.commands.setContent(initialMarkdown, { contentType: "markdown", emitUpdate: false });
    editor.commands.setTextSelection(0);
  }, [editor, docKey, initialMarkdown]);

  const state = useEditorState({
    editor,
    selector: ({ editor: ed }) => ed ? {
      bold: ed.isActive("bold"), italic: ed.isActive("italic"), strike: ed.isActive("strike"),
      h2: ed.isActive("heading", { level: 2 }), h3: ed.isActive("heading", { level: 3 }),
      bullet: ed.isActive("bulletList"), ordered: ed.isActive("orderedList"), quote: ed.isActive("blockquote"),
      link: ed.isActive("link"), image: ed.isActive("image"), table: ed.isActive("table"),
      canUndo: ed.can().undo(), canRedo: ed.can().redo(),
    } : null,
  });

  if (!editor || !state) return <div className="min-h-[24rem] rounded-md border border-border/60" aria-busy="true" />;

  const run = (fn: (c: ReturnType<Editor["chain"]>) => ReturnType<Editor["chain"]>) => fn(editor.chain().focus()).run();
  const blockValue = state.h2 ? "h2" : state.h3 ? "h3" : "p";

  return (
    <div className="rounded-md border border-border/60 bg-background/40 focus-within:border-ring">
      {/* The toolbar pins under the app header while you scroll a long article. */}
      <div data-testid="admin-post-editor">
        <div role="toolbar" aria-label="Formatting"
          className="sticky top-14 z-20 rounded-t-md lg:top-0 flex flex-wrap items-center gap-0.5 border-b border-border/60 bg-background/95 p-1 backdrop-blur">
          <label className="sr-only" htmlFor="bp-block-type">Text style</label>
          <select id="bp-block-type" value={blockValue}
            className="h-7 rounded-md border border-border/60 bg-transparent px-2 text-xs"
            onChange={(e) => {
              const v = e.target.value;
              run((c) => (v === "p" ? c.setParagraph() : c.setHeading({ level: v === "h2" ? 2 : 3 })));
            }}>
            <option value="p">Paragraph</option>
            <option value="h2">Section heading</option>
            <option value="h3">Sub-heading</option>
          </select>
          <Sep />
          <ToolBtn label="Bold (Ctrl+B)" active={state.bold} onClick={() => run((c) => c.toggleBold())}><Bold /></ToolBtn>
          <ToolBtn label="Italic (Ctrl+I)" active={state.italic} onClick={() => run((c) => c.toggleItalic())}><Italic /></ToolBtn>
          <ToolBtn label="Strikethrough" active={state.strike} onClick={() => run((c) => c.toggleStrike())}><Strikethrough /></ToolBtn>
          <ToolBtn label={state.link ? "Edit link" : "Add link (Ctrl+K)"} active={state.link} onClick={() => setLinkOpen(true)}><Link2 /></ToolBtn>
          {state.link && <ToolBtn label="Remove link" onClick={() => run((c) => c.extendMarkRange("link").unsetLink())}><Unlink /></ToolBtn>}
          <Sep />
          <ToolBtn label="Bulleted list" active={state.bullet} onClick={() => run((c) => c.toggleBulletList())}><List /></ToolBtn>
          <ToolBtn label="Numbered list" active={state.ordered} onClick={() => run((c) => c.toggleOrderedList())}><ListOrdered /></ToolBtn>
          <ToolBtn label="Quote" active={state.quote} onClick={() => run((c) => c.toggleBlockquote())}><Quote /></ToolBtn>
          <ToolBtn label="Divider" onClick={() => run((c) => c.setHorizontalRule())}><Minus /></ToolBtn>
          <Sep />
          <ToolBtn label={state.image ? "Edit image" : "Insert image"} active={state.image} onClick={() => setImageOpen(true)}><ImagePlus /></ToolBtn>
          <ToolBtn label="Insert table" active={state.table} onClick={() => run((c) => c.insertTable({ rows: 3, cols: 2, withHeaderRow: true }))}><TableIcon /></ToolBtn>
          {state.table && (
            <>
              <ToolBtn label="Add row below" onClick={() => run((c) => c.addRowAfter())}><Rows3 /></ToolBtn>
              <ToolBtn label="Add column right" onClick={() => run((c) => c.addColumnAfter())}><Columns3 /></ToolBtn>
              <Button type="button" size="sm" variant="ghost" onMouseDown={(e) => e.preventDefault()} onClick={() => run((c) => c.deleteRow())}>Delete row</Button>
              <Button type="button" size="sm" variant="ghost" onMouseDown={(e) => e.preventDefault()} onClick={() => run((c) => c.deleteColumn())}>Delete column</Button>
              <ToolBtn label="Delete table" onClick={() => run((c) => c.deleteTable())}><Trash2 className="text-destructive" /></ToolBtn>
            </>
          )}
          <span className="ml-auto flex items-center gap-0.5">
            {uploading > 0 && <span className="dense mr-2 text-xs text-muted-foreground" role="status">Uploading image…</span>}
            <ToolBtn label="Undo (Ctrl+Z)" disabled={!state.canUndo} onClick={() => run((c) => c.undo())}><Undo2 /></ToolBtn>
            <ToolBtn label="Redo (Ctrl+Shift+Z)" disabled={!state.canRedo} onClick={() => run((c) => c.redo())}><Redo2 /></ToolBtn>
          </span>
        </div>

        <EditorContent editor={editor}
          onKeyDown={(e) => {
            if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setLinkOpen(true); }
          }} />
      </div>

      <LinkDialog open={linkOpen} onOpenChange={setLinkOpen} editor={editor} />
      <ImageDialog open={imageOpen} onOpenChange={setImageOpen} editor={editor} upload={(f) => uploadRef.current(f)} />
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  Link dialog                                                         */
/* ------------------------------------------------------------------ */

function LinkDialog({ open, onOpenChange, editor }: { open: boolean; onOpenChange: (o: boolean) => void; editor: Editor }) {
  const [href, setHref] = useState("");
  const [text, setText] = useState("");
  const [hasSelection, setHasSelection] = useState(false);

  useEffect(() => {
    if (!open) return;
    const { from, to, empty } = editor.state.selection;
    setHref((editor.getAttributes("link").href as string | undefined) ?? "");
    setHasSelection(!empty || editor.isActive("link"));
    setText(empty ? "" : editor.state.doc.textBetween(from, to, " "));
  }, [open, editor]);

  const value = href.trim();
  const valid = SAFE_LINK.test(value) || /^[a-z0-9.-]+\.[a-z]{2,}(\/\S*)?$/i.test(value);
  const normalized = SAFE_LINK.test(value) ? value : `https://${value}`;

  const apply = () => {
    if (!valid) return;
    const chain = editor.chain().focus();
    if (hasSelection) chain.extendMarkRange("link").setLink({ href: normalized }).run();
    else chain.insertContent({ type: "text", text: text.trim() || normalized, marks: [{ type: "link", attrs: { href: normalized } }] }).insertContent(" ").run();
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{editor.isActive("link") ? "Edit link" : "Add link"}</DialogTitle>
          <DialogDescription>Link to another page on DigiCon (like /pricing) or any https address.</DialogDescription>
        </DialogHeader>
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); apply(); }}>
          {!hasSelection && (
            <div className="space-y-1.5">
              <Label htmlFor="bp-link-text">Text to show</Label>
              <Input id="bp-link-text" value={text} onChange={(e) => setText(e.target.value)} placeholder="Read the guide" />
            </div>
          )}
          <div className="space-y-1.5">
            <Label htmlFor="bp-link-href">Address</Label>
            <Input id="bp-link-href" value={href} autoFocus onChange={(e) => setHref(e.target.value)}
              placeholder="https://example.com" aria-invalid={value !== "" && !valid} />
            {value !== "" && !valid && <p className="text-xs text-destructive">Use an https address, an email (mailto:) or a page path like /pricing.</p>}
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button type="submit" disabled={!valid}>Apply link</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/* ------------------------------------------------------------------ */
/*  Image dialog: upload (WebP / PNG / JPG) or URL, with alt + caption  */
/* ------------------------------------------------------------------ */

function ImageDialog({ open, onOpenChange, editor, upload }: {
  open: boolean; onOpenChange: (o: boolean) => void; editor: Editor; upload: Upload;
}) {
  const [mode, setMode] = useState<"upload" | "url">("upload");
  const [src, setSrc] = useState("");
  const [alt, setAlt] = useState("");
  const [caption, setCaption] = useState("");
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    const isImage = editor.isActive("image");
    const attrs = isImage ? editor.getAttributes("image") : {};
    setEditing(isImage);
    setSrc((attrs.src as string) ?? "");
    setAlt((attrs.alt as string) ?? "");
    setCaption((attrs.title as string) ?? "");
    setMode(isImage ? "url" : "upload");
  }, [open, editor]);

  const pick = async (file: File | undefined) => {
    if (!file) return;
    const problem = validateImageFile(file);
    if (problem) { toast.error(problem); return; }
    setBusy(true);
    try {
      const url = await upload(file);
      setSrc(url);
      if (!alt) setAlt(altFromName(file.name));
      setMode("url");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't upload that image.");
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const ok = isSafeImageUrl(src);
  const apply = () => {
    if (!ok) return;
    const attrs = { src: src.trim(), alt: alt.trim(), title: caption.trim() || null };
    if (editing) editor.chain().focus().updateAttributes("image", attrs).run();
    else editor.chain().focus().setImage(attrs as { src: string; alt?: string; title?: string }).run();
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{editing ? "Edit image" : "Insert image"}</DialogTitle>
          <DialogDescription>Upload a WebP, PNG or JPG (up to 5 MB) or use an image address.</DialogDescription>
        </DialogHeader>

        <div role="tablist" className="flex gap-1 text-sm">
          {(["upload", "url"] as const).map((m) => (
            <button key={m} type="button" role="tab" aria-selected={mode === m} onClick={() => setMode(m)}
              className={`rounded-md px-3 py-1 ${mode === m ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted"}`}>
              {m === "upload" ? "Upload" : "Image address"}
            </button>
          ))}
        </div>

        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); apply(); }}>
          {mode === "upload" ? (
            <div
              className="flex flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-border p-6 text-center"
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => { e.preventDefault(); void pick(e.dataTransfer.files?.[0]); }}
            >
              <ImagePlus className="h-6 w-6 text-muted-foreground" aria-hidden />
              <p className="dense text-sm text-muted-foreground">Drag an image here, or</p>
              <input ref={fileRef} type="file" accept={IMAGE_ACCEPT} className="hidden"
                onChange={(e) => void pick(e.target.files?.[0])} data-testid="admin-image-file" />
              <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => fileRef.current?.click()}>
                {busy ? "Uploading…" : "Choose image"}
              </Button>
            </div>
          ) : (
            <div className="space-y-1.5">
              <Label htmlFor="bp-img-src">Image address</Label>
              <Input id="bp-img-src" value={src} onChange={(e) => setSrc(e.target.value)} placeholder="https://…/photo.webp"
                aria-invalid={src !== "" && !ok} data-testid="admin-image-url" />
              {src !== "" && !ok && <p className="text-xs text-destructive">Use an https image address.</p>}
            </div>
          )}

          {ok && (
            <img src={src} alt="" className="max-h-48 w-full rounded-md border border-border/60 object-contain" referrerPolicy="no-referrer" />
          )}

          <div className="space-y-1.5">
            <Label htmlFor="bp-img-alt">Describe the image (alt text)</Label>
            <Input id="bp-img-alt" value={alt} onChange={(e) => setAlt(e.target.value)} placeholder="Two professionals exchanging cards at an expo" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="bp-img-caption">Caption (optional)</Label>
            <Input id="bp-img-caption" value={caption} onChange={(e) => setCaption(e.target.value.replace(/"/g, "”"))} />
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button type="submit" disabled={!ok || busy} data-testid="admin-image-insert">{editing ? "Update image" : "Insert image"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
