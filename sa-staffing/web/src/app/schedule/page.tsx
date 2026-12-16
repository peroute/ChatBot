"use client";
import { ChevronLeft, ChevronRight, Plus, RotateCw, SlidersHorizontal, X } from "lucide-react";
import { useMemo, useState, type FormEvent, type ReactNode } from "react";
import { Shell } from "@/components/shell";
import { Button, Card, Confirm, ErrorBox, Field, Modal, Pill, useToast } from "@/components/ui";
import { api, useApi } from "@/lib/api";
import { clock, hours, PER_DAY, slotLabel } from "@/lib/slots";
import { cn, initials } from "@/lib/utils";

type Rules = { need: number; min_slots: number; max_slots: number; gap_slots: number; cap_slots: number };
type Student = { id: number; name: string; free: string; hours: number };
type View = { week: string; editable: boolean; exists: boolean; published_at: string | null; slots: number[][];
  students: Student[]; rules: Rules };

const DAY = 864e5;
const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri"];

/** Monday of this week in Texas, as "2026-12-14" (same rule as the API: Sat and Sun belong to the week that just ran). */
function thisMonday(): string {
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/Chicago" }); // "2026-12-17"
  const d = new Date(`${today}T00:00:00Z`);
  return new Date(d.getTime() - ((d.getUTCDay() + 6) % 7) * DAY).toISOString().slice(0, 10);
}
const addWeeks = (monday: string, n: number) => new Date(Date.parse(`${monday}T00:00:00Z`) + n * 7 * DAY).toISOString().slice(0, 10);
const dayOf = (monday: string, day: number) => new Date(Date.parse(`${monday}T00:00:00Z`) + day * DAY);
const fmt = (d: Date, o: Intl.DateTimeFormatOptions) => d.toLocaleDateString("en-US", { ...o, timeZone: "UTC" });
const shortDate = (monday: string, day: number) => fmt(dayOf(monday, day), { month: "numeric", day: "numeric" });

/** "Week of Dec 21 – 25", or "Week of Dec 29 – Jan 2" across months. */
function weekRange(monday: string): string {
  const mon = dayOf(monday, 0), fri = dayOf(monday, 4);
  const end = mon.getUTCMonth() === fri.getUTCMonth() ? fmt(fri, { day: "numeric" }) : fmt(fri, { month: "short", day: "numeric" });
  return `Week of ${fmt(mon, { month: "short", day: "numeric" })} – ${end}`;
}

/** "need 2 more" / "+1 extra" / "full", as on the mockup's cells. */
const sub = (n: number, need: number) => (n < need ? `need ${need - n} more` : n > need ? `+${n - need} extra` : "full");
const hrs = (slots: number) => String(slots / 2);

export default function SchedulePage() {
  return <Shell role="manager"><Schedule /></Shell>;
}

function Schedule() {
  const next = useMemo(() => addWeeks(thisMonday(), 1), []);
  const [week, setWeek] = useState(next);
  const { data: v, error, setData, reload } = useApi<View>(`/api/schedule/${week}`);
  const [picked, setPicked] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [rulesOpen, setRulesOpen] = useState(false);
  const [ask, setAsk] = useState<{ title: string; body: string; ok: string; run: () => void } | null>(null);
  const toast = useToast();

  const go = (n: number) => { setWeek(addWeeks(week, n)); setPicked(null); setErr(null); };
  /** Every change returns the whole week, so the page just shows what comes back. */
  const act = async (path: string, method: string, done?: string) => {
    setBusy(true);
    setErr(null);
    try {
      setData(await api<View>(path, { method }));
      if (done) toast(done);
    } catch (e) {
      setErr((e as Error).message);
      reload(); // the week may have changed in another tab (e.g. published there): show it as it is now
    } finally {
      setBusy(false);
    }
  };
  const redraft = () => setAsk({
    title: "Start over?", ok: "Redraft",
    body: "Your changes to this week will be lost. The week is drafted again from everyone's free hours and the current draft rules.",
    run: () => act(`/api/schedule/${week}/redraft`, "POST", "Draft rebuilt from everyone's free hours"),
  });

  const shown = v && v.week === week ? v : undefined; // the old week's data stays in memory while the new one loads
  const need = shown?.rules.need ?? 7;
  // a slot is always picked, so the side panel is never empty: the first short one, else Monday 8:00
  const slot = picked ?? Math.max(0, shown?.slots.findIndex((p) => p.length < need) ?? 0);
  const open = shown?.editable && shown.exists && !shown.published_at;
  const published = shown?.published_at &&
    new Date(shown.published_at).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/Chicago" });

  return (
    <>
      <div className="mb-3.5 flex flex-wrap items-center gap-2.5">
        <h1 className="text-xl font-bold">Schedule</h1>
        <div className="flex h-9 items-center rounded-lg border border-neutral-300 bg-white font-semibold">
          <button onClick={() => go(-1)} disabled={busy} aria-label="Previous week" className="h-full rounded-l-lg px-2 hover:bg-subtle disabled:opacity-30"><ChevronLeft className="size-4" /></button>
          <span className="px-1 text-sm">{weekRange(week)}</span>
          <button onClick={() => go(1)} disabled={busy || week >= next} aria-label="Next week" className="h-full rounded-r-lg px-2 hover:bg-subtle disabled:opacity-30">
            <ChevronRight className="size-4" />
          </button>
        </div>
        {shown && (published ? <Pill tone="ok">Published {published}</Pill>
          : !shown.editable ? <Pill tone="muted">Read only</Pill> : <Pill tone="wait">Proposed · not published</Pill>)}
        <div className="ml-auto flex flex-wrap gap-2">
          <Button onClick={() => setRulesOpen(true)}><SlidersHorizontal className="size-4" />Draft rules</Button>
          {open && <Button variant="ghost" onClick={redraft} disabled={busy}><RotateCw className="size-4" />Redraft</Button>}
          {open && <Button variant="primary" busy={busy} onClick={() => act(`/api/schedule/${week}/publish`, "POST", "Published")}>Accept &amp; publish</Button>}
          {published && shown.editable && (
            <Button busy={busy} onClick={() => act(`/api/schedule/${week}/unpublish`, "POST", "Unpublished: edit, then publish again")}>Unpublish</Button>
          )}
        </div>
      </div>

      {(error || err) && <div className="mb-3.5"><ErrorBox>{err ?? error}</ErrorBox></div>}

      {shown && !shown.exists && <Card className="p-6 text-sm text-muted">No schedule was made for this week.</Card>}

      {shown?.exists && (
        <>
          <Stats view={shown} need={need} />
          <div className="flex flex-col gap-3.5 min-[900px]:flex-row min-[900px]:items-start">
            <Grid view={shown} need={need} selected={slot} onSelect={setPicked} />
            <Panel view={shown} slot={slot} busy={busy}
              // pin the slot first: once it fills, "the first short slot" would move the panel elsewhere
              onAdd={(id, notFree) => {
                setPicked(slot);
                const run = () => act(`/api/schedule/${week}/slots/${slot}/${id}`, "PUT");
                // adding someone who marked this half hour busy is allowed (Ceasar's call), but asked first so it's never a misclick
                if (notFree) setAsk({ title: `Add ${notFree}?`, ok: "Add anyway", run,
                  body: `${notFree} marked ${slotLabel(slot)} as not free. Add them to this half hour anyway?` });
                else run();
              }}
              onRemove={(id) => { setPicked(slot); act(`/api/schedule/${week}/slots/${slot}/${id}`, "DELETE"); }} />
          </div>
        </>
      )}

      {ask && <Confirm title={ask.title} ok={ask.ok} onOk={ask.run} onClose={() => setAsk(null)}>{ask.body}</Confirm>}
      {rulesOpen && <RulesDialog onClose={() => setRulesOpen(false)} onSaved={() => { setRulesOpen(false); toast("Draft rules saved"); reload(); }} />}
    </>
  );
}

function Stats({ view, need }: { view: View; need: number }) {
  const short = view.slots.reduce((t, p) => t + Math.max(0, need - p.length), 0); // missing person-half-hours
  const extra = view.slots.reduce((t, p) => t + Math.max(0, p.length - need), 0);
  const scheduled = view.students.filter((s) => s.hours > 0).length;
  const tiles = [
    { label: `Hours short of ${need}`, value: hrs(short), red: true },
    { label: `Extra hours (above ${need})`, value: hrs(extra) },
    { label: "Students scheduled", value: `${scheduled} / ${view.students.length}` },
  ];
  return (
    <div className="mb-3.5 grid grid-cols-2 gap-3 min-[900px]:grid-cols-3">
      {tiles.map((t) => (
        <Card key={t.label} className="p-3.5">
          <span className="text-xs text-muted">{t.label}</span>
          <b className={cn("block text-[22px]", t.red && "text-brand")}>{t.value}</b>
        </Card>
      ))}
    </div>
  );
}

function Grid({ view, need, selected, onSelect }: { view: View; need: number; selected: number; onSelect: (i: number) => void }) {
  return (
    <Card className="min-w-0 flex-1 overflow-x-auto p-3.5">
      <div className="grid min-w-[480px] grid-cols-[44px_repeat(5,1fr)] gap-[5px]">
        <span />
        {DAYS.map((d, day) => (
          <div key={d} className="self-center text-center text-xs font-semibold text-muted">{d} <span className="font-normal">{shortDate(view.week, day)}</span></div>
        ))}
        {Array.from({ length: PER_DAY }, (_, n) => (
          <Row key={n} n={n} view={view} need={need} selected={selected} onSelect={onSelect} />
        ))}
      </div>
      <div className="mt-2.5 flex flex-wrap items-center gap-2.5 text-xs text-muted">
        <span className="rounded-full bg-brand px-2.5 py-0.5 text-[11px] font-bold text-white">under {need}</span>
        <span className="rounded-full border border-line bg-white px-2.5 py-0.5 text-[11px] font-bold text-neutral-600">exactly {need}</span>
        <span className="rounded-full bg-[#1a1a1a] px-2.5 py-0.5 text-[11px] font-bold text-white">extra</span>
        <span>· Minimum {need} per half hour, 8 AM – 5 PM · {view.published_at && view.editable ? "Unpublish to change who's on" : "click a half hour to change who's on"}</span>
      </div>
    </Card>
  );
}

function Row({ n, view, need, selected, onSelect }: { n: number; view: View; need: number; selected: number; onSelect: (i: number) => void }) {
  const h = 8 + n / 2;
  return (
    <>
      <span className="self-center text-center text-xs font-semibold text-muted">{n % 2 ? "" : `${h > 12 ? h - 12 : h}${h >= 12 ? "p" : "a"}`}</span>
      {DAYS.map((_, day) => {
        const i = day * PER_DAY + n, count = view.slots[i].length, short = count < need, extra = count > need;
        return (
          <button key={i} onClick={() => onSelect(i)} aria-label={`${slotLabel(i)}, ${count} ${count === 1 ? "person" : "people"}`} aria-pressed={selected === i}
            className={cn("rounded-lg border px-1 py-1.5 text-center text-[15px] leading-tight font-extrabold select-none",
              short ? "border-brand bg-brand text-white" : extra ? "border-[#1a1a1a] bg-[#1a1a1a] text-white" : "border-line bg-white text-ink",
              selected === i && cn("outline-[3px] outline-offset-2 outline-solid", short ? "outline-black" : "outline-brand"))}>
            {count}
            <small className={cn("block text-[10.5px] font-medium", short ? "text-[#ffd6d6]" : extra ? "text-[#bbb]" : "text-[#888]")}>{sub(count, need)}</small>
          </button>
        );
      })}
    </>
  );
}

function Panel({ view, slot, busy, onAdd, onRemove }: { view: View; slot: number; busy: boolean;
  onAdd: (id: number, notFree?: string) => void; onRemove: (id: number) => void }) {
  const need = view.rules.need, capH = view.rules.cap_slots / 2;
  const day = Math.floor(slot / PER_DAY), n = slot % PER_DAY;
  const on = new Set(view.slots[slot]);
  const rest = view.students.filter((s) => !on.has(s.id));
  const fewest = (a: Student, b: Student) => a.hours - b.hours || a.name.localeCompare(b.name);
  const free = rest.filter((s) => s.free[slot] === "1").sort(fewest);
  const notFree = rest.filter((s) => s.free[slot] !== "1").sort(fewest);
  const edit = view.editable && !view.published_at; // a published week is locked until Unpublish
  const count = on.size;
  const capNote = (s: Student) => (s.hours >= capH ? `at ${capH} h` : undefined);
  const add = (s: Student, notFree?: boolean) => edit && (
    <button onClick={() => onAdd(s.id, notFree ? s.name : undefined)}
      disabled={busy} aria-label={`Add ${s.name} to ${slotLabel(slot)}`}
      className="rounded-md border-[1.5px] border-brand bg-white px-1.5 py-0.5 text-brand hover:bg-brand-soft"><Plus className="size-3.5" strokeWidth={3} /></button>
  );

  return (
    <Card className="p-3.5 min-[900px]:sticky min-[900px]:top-4 min-[900px]:w-[300px] min-[900px]:flex-none">
      <h2 className="text-base font-bold">{DAYS[day]} {shortDate(view.week, day)} · {clock(n)}–{clock(n + 1)}</h2>
      <div className="text-xs text-muted">
        {count} of {need}{count < need ? <> · <b className="text-brand">need {need - count} more</b></> : count > need ? ` · ${count - need} extra` : " · full"}
      </div>
      <Section title={`On shift (${count})`} empty="Nobody yet">
        {view.students.filter((s) => on.has(s.id)).map((s) => (
          <Person key={s.id} s={s} red action={edit && (
            <button onClick={() => onRemove(s.id)} disabled={busy} aria-label={`Remove ${s.name} from ${slotLabel(slot)}`}
              className="px-1 text-neutral-400 hover:text-brand"><X className="size-4" strokeWidth={3} /></button>)} />
        ))}
      </Section>
      <Section title={`Free, not scheduled (${free.length})`} empty="Nobody else is free this half hour">
        {free.map((s) => <Person key={s.id} s={s} note={capNote(s)} action={add(s)} />)}
      </Section>
      {notFree.length > 0 && (
        <Section title={`Not free (${notFree.length})`}>
          {notFree.map((s) => <Person key={s.id} s={s} dim note={capNote(s)} action={add(s, true)} />)}
        </Section>
      )}
    </Card>
  );
}

function Section({ title, empty, children }: { title: string; empty?: string; children: ReactNode[] }) {
  return (
    <>
      <h3 className="mt-3 mb-1 text-[11px] font-bold tracking-[.04em] text-muted uppercase">{title}</h3>
      {children.length ? children : <div className="text-xs text-muted">{empty}</div>}
    </>
  );
}

function Person({ s, red, dim, note, action }: { s: Student; red?: boolean; dim?: boolean; note?: string; action: ReactNode }) {
  return (
    <div className={cn("flex items-center gap-2 rounded-lg px-1 py-1.5 hover:bg-[#fafafa]", dim && "opacity-60")}>
      <span className={cn("flex size-7 flex-none items-center justify-center rounded-full text-[11px] font-bold text-white", red ? "bg-brand" : "bg-[#333]")}>
        {initials(s.name)}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm">{s.name}</span>
        <span className="block text-xs text-muted">{s.hours} h scheduled · {hours(s.free)} h free{note && ` · ${note}`}</span>
      </span>
      {action}
    </div>
  );
}

/** Ceasar's draft rules, shown in hours. Saved in half-hour slots. */
function RulesDialog({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const { data: rules, error } = useApi<Rules>("/api/schedule/rules");
  const [form, setForm] = useState<Record<keyof Rules, string> | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const f = form ?? (rules && {
    need: String(rules.need), min_slots: String(rules.min_slots / 2), max_slots: String(rules.max_slots / 2),
    gap_slots: String(rules.gap_slots / 2), cap_slots: String(rules.cap_slots / 2),
  });
  const set = (k: keyof Rules) => (e: React.ChangeEvent<HTMLInputElement>) => f && setForm({ ...f, [k]: e.target.value });

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!f) return;
    setBusy(true);
    setErr(null);
    const slots = (k: keyof Rules) => Math.round(Number(f[k]) * 2);
    try {
      await api("/api/schedule/rules", { method: "PUT", body: {
        need: Math.round(Number(f.need)), min_slots: slots("min_slots"), max_slots: slots("max_slots"),
        gap_slots: slots("gap_slots"), cap_slots: slots("cap_slots") } });
      onSaved();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title="Draft rules" onClose={onClose}>
      {(error || err) && <div className="mb-3"><ErrorBox>{err ?? error}</ErrorBox></div>}
      {f && (
        <form onSubmit={save} className="space-y-3">
          <Field label="People per slot" type="number" min={1} max={30} step={1} required value={f.need} onChange={set("need")} />
          <div className="grid grid-cols-2 gap-3">
            <Field label="Shortest shift (h)" type="number" min={0.5} max={9} step={0.5} required value={f.min_slots} onChange={set("min_slots")} />
            <Field label="Longest shift (h)" type="number" min={0.5} max={9} step={0.5} required value={f.max_slots} onChange={set("max_slots")} />
          </div>
          <Field label="Gap between shifts on the same day (h)" type="number" min={0.5} max={8} step={0.5} required value={f.gap_slots} onChange={set("gap_slots")} />
          <Field label="Most hours a week per student" type="number" min={0.5} max={29} step={0.5} required value={f.cap_slots} onChange={set("cap_slots")} />
          {Number(f.cap_slots) > 20 && <ErrorBox>Only allowed on breaks and in summer. F-1/J-1 students must stay at 20.</ErrorBox>}
          <p className="text-xs text-muted">Applies to new drafts. Press Redraft to use it on this week.</p>
          <div className="flex justify-end gap-2 pt-1">
            <Button type="button" onClick={onClose}>Cancel</Button>
            <Button type="submit" variant="primary" busy={busy}>Save</Button>
          </div>
        </form>
      )}
    </Modal>
  );
}
