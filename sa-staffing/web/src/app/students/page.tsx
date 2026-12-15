"use client";
import { Pencil, Plus, Search, Send, X } from "lucide-react";
import { useState, type FormEvent } from "react";
import { Shell } from "@/components/shell";
import { Button, Card, ErrorBox, Field, Pill, useToast } from "@/components/ui";
import { api, BASE, useApi } from "@/lib/api";
import { cn, weekLabel } from "@/lib/utils";

type Student = { id: number; name: string; email: string; phone: string | null; status: "invited" | "signed_up";
  changes: { week: string; note: string | null }[] }; // weeks that differ from their normal one, from this week on
type Filter = "all" | Student["status"];
type Form = { id?: number; name: string; email: string; phone: string };

const FILTERS: { key: Filter; label: string }[] = [
  { key: "all", label: "All" },
  { key: "signed_up", label: "Signed up" },
  { key: "invited", label: "Invited" },
];

const initials = (name: string) => name.split(/\s+/).map((w) => w[0]).join("").slice(0, 2).toUpperCase();
const showPhone = (p: string) => `(${p.slice(0, 3)}) ${p.slice(3, 6)}-${p.slice(6)}`;
const inviteText = (s: Student) =>
  `Hi ${s.name.split(/\s+/)[0]}, you've been added to TTU SA Staffing. Sign up with ${s.email} to set the hours you're free: ${window.location.origin}${BASE}/signup`;

export default function StudentsPage() {
  return (
    <Shell role="manager">
      <Students />
    </Shell>
  );
}

function Students() {
  const toast = useToast();
  const { data: students, error, reload } = useApi<Student[]>("/api/students");
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [form, setForm] = useState<Form | null>(null);
  const [copyBox, setCopyBox] = useState<string | null>(null); // shown when the browser blocks the clipboard

  const all = students ?? [];
  const needle = q.trim().toLowerCase();
  const shown = all.filter((s) => (filter === "all" || s.status === filter)
    && (s.name.toLowerCase().includes(needle) || s.email.includes(needle)));
  const signedUp = all.filter((s) => s.status === "signed_up").length;

  const copyInvite = async (s: Student) => {
    const text = inviteText(s);
    try {
      await navigator.clipboard.writeText(text);
      toast("Invite copied");
    } catch {
      setCopyBox(text);
    }
  };

  return (
    <>
      <div className="mb-5 flex flex-wrap items-center gap-3">
        <div className="mr-auto">
          <h1 className="text-xl font-bold">Students</h1>
          {students && <p className="text-sm text-muted">{signedUp} signed up · {all.length - signedUp} invited</p>}
        </div>
        <label className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-neutral-400" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name or email" aria-label="Search students"
            className="h-9 w-56 rounded-lg border border-neutral-300 bg-white pl-8 pr-3 text-sm outline-none focus:border-brand focus:ring-2 focus:ring-brand/20" />
        </label>
        <div className="flex rounded-lg bg-neutral-200 p-0.5" role="group" aria-label="Filter by account">
          {FILTERS.map((f) => (
            <button key={f.key} onClick={() => setFilter(f.key)} aria-pressed={filter === f.key}
              className={cn("rounded-md px-3 py-1 text-xs font-bold", filter === f.key ? "bg-white text-ink shadow-sm" : "text-neutral-600")}>
              {f.label}
            </button>
          ))}
        </div>
        <Button variant="primary" onClick={() => setForm({ name: "", email: "", phone: "" })}><Plus className="size-4" />Add student</Button>
      </div>

      {error && <ErrorBox>{error}</ErrorBox>}

      {students && (
        <Card className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-sm">
            <thead>
              <tr className="border-b-2 border-black text-left text-xs text-muted">
                <th className="px-4 py-2.5 font-semibold">Name</th>
                <th className="px-4 py-2.5 font-semibold">Phone</th>
                <th className="px-4 py-2.5 font-semibold">Account</th>
                <th className="px-4 py-2.5 font-semibold">Different weeks</th>
                <th className="px-4 py-2.5"><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              {shown.map((s) => (
                <tr key={s.id} className="border-b border-line last:border-0">
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-3">
                      <span className={cn("flex size-8 shrink-0 items-center justify-center rounded-full text-[11px] font-bold text-white",
                        s.status === "signed_up" ? "bg-brand" : "bg-neutral-700")}>{initials(s.name)}</span>
                      <div className="min-w-0">
                        <div className="font-semibold">{s.name}</div>
                        <div className="truncate text-xs text-muted">{s.email}</div>
                      </div>
                    </div>
                  </td>
                  <td className="px-4 py-3">{s.phone ? showPhone(s.phone) : <span className="text-xs text-muted">Not given yet</span>}</td>
                  <td className="px-4 py-3">{s.status === "signed_up" ? <Pill tone="ok">Signed up</Pill> : <Pill tone="wait">Invited</Pill>}</td>
                  <td className="px-4 py-3">
                    {s.changes.map((c) => (
                      <div key={c.week} className="max-w-60 break-words font-semibold text-brand">{weekLabel(c.week)}{c.note && `: ${c.note}`}</div>
                    ))}
                    {s.changes.length === 0 && s.status === "signed_up" && <span className="text-muted">Normal</span>}
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex justify-end gap-2">
                      {s.status === "invited" && <Button variant="ghost" className="h-8 px-2.5 text-xs" onClick={() => copyInvite(s)}><Send className="size-3.5" />Copy invite</Button>}
                      <Button className="h-8 px-2.5 text-xs" onClick={() => setForm({ id: s.id, name: s.name, email: s.email, phone: s.phone ?? "" })}>
                        <Pencil className="size-3.5" />Edit
                      </Button>
                    </div>
                  </td>
                </tr>
              ))}
              {shown.length === 0 && (
                <tr><td colSpan={5} className="px-4 py-10 text-center text-sm text-muted">
                  {all.length === 0 ? "No students yet. Add one to send them an invite." : "No students match."}
                </td></tr>
              )}
            </tbody>
          </table>
        </Card>
      )}

      {form && <StudentForm form={form} onClose={() => setForm(null)} onSaved={(msg) => { setForm(null); reload(); toast(msg); }} />}

      {copyBox && (
        <Modal title="Copy this invite" onClose={() => setCopyBox(null)}>
          <p className="mb-2 text-sm text-muted">Your browser blocked copying. Select the text and copy it yourself.</p>
          <textarea readOnly value={copyBox} rows={4} onFocus={(e) => e.target.select()} autoFocus
            className="w-full rounded-lg border border-neutral-300 p-2.5 text-sm" />
        </Modal>
      )}
    </>
  );
}

/** Add (no id) or edit (with id) a student. API errors, like a taken email, show inside the form. */
function StudentForm({ form, onClose, onSaved }: { form: Form; onClose: () => void; onSaved: (msg: string) => void }) {
  const [f, setF] = useState(form);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const editing = form.id !== undefined;
  const set = (k: keyof Form) => (e: { target: { value: string } }) => { setF({ ...f, [k]: e.target.value }); setErr(null); };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      if (editing) {
        // only what was changed here: the list may be old, and the student may have added their phone since
        const body = Object.fromEntries(Object.entries(f).filter(([k, v]) => v !== form[k as keyof Form]));
        await api(`/api/students/${form.id}`, { method: "PATCH", body });
      } else await api("/api/students", { body: f });
      onSaved(editing ? "Saved" : `${f.name.trim()} added as Invited`);
    } catch (e) {
      setErr((e as Error).message);
      setBusy(false);
    }
  };

  return (
    <Modal title={editing ? "Edit student" : "Add a student"} onClose={onClose}>
      <form onSubmit={submit} className="space-y-3.5" noValidate>
        <Field label="Full name" autoFocus value={f.name} onChange={set("name")} />
        <Field label="TTU email" type="email" value={f.email} onChange={set("email")} />
        <Field label="Mobile phone (optional)" type="tel" inputMode="tel" placeholder="806 555 0101"
          hint="Leave blank if you don't know it. They'll add it when they sign up." value={f.phone} onChange={set("phone")} />
        {!editing && <p className="text-xs text-muted">They&apos;ll show as <b>Invited</b> until they create their account. Use &quot;Copy invite&quot; to send them the sign-up link.</p>}
        {err && <ErrorBox>{err}</ErrorBox>}
        <div className="flex justify-end gap-2 pt-1">
          <Button type="button" onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" busy={busy} disabled={!f.name.trim() || !f.email.trim()}>{editing ? "Save" : "Add"}</Button>
        </div>
      </form>
    </Modal>
  );
}

function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/40 px-4" onMouseDown={(e) => e.target === e.currentTarget && onClose()}
      onKeyDown={(e) => e.key === "Escape" && onClose()} role="dialog" aria-modal="true" aria-label={title}>
      <Card className="rise w-full max-w-[420px] p-6">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-lg font-bold">{title}</h2>
          <button onClick={onClose} aria-label="Close" className="rounded-md p-1 text-neutral-500 hover:bg-subtle"><X className="size-4" /></button>
        </div>
        {children}
      </Card>
    </div>
  );
}
