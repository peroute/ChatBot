"use client";
import { useState } from "react";
import { api, useApi } from "@/lib/api";
import type { SnCategory } from "@/lib/sn";
import { Button, inputCls, Label, Modal, useToast } from "./ui";

export type NewCat = { id: number; name: string; path: string; parent_id: number | null };

/** Add a category of the knowledge base: at the top level (whole-KB people only) or inside one the person can open.
 *  It lives in KB Curation only; ServiceNow never sees it. */
export function NewCategoryModal({ bot, categories, parent, onClose, onDone }: {
  bot: string; categories: SnCategory[]; parent?: number | null; onClose: () => void; onDone: (c: NewCat) => void;
}) {
  const toast = useToast();
  const whole = useApi<{ key: string; whole?: boolean }[]>("/api/chatbots").data?.find((b) => b.key === bot)?.whole !== false;
  const inside = categories.filter((c) => c.open);
  const [name, setName] = useState("");
  const [under, setUnder] = useState(parent ? String(parent) : whole ? "" : String(inside[0]?.id ?? ""));
  const [busy, setBusy] = useState(false);
  const clean = name.replace(/\s+/g, " ").trim();
  const parentPath = categories.find((c) => String(c.id) === under)?.path;
  const preview = clean ? (parentPath ? `${parentPath} > ${clean}` : clean) : "";
  const save = async () => {
    setBusy(true);
    try {
      const c = await api<NewCat>(`/api/chatbots/${bot}/servicenow/categories`, { body: { name: clean, parent_id: under ? Number(under) : null } });
      toast(`Added ${c.path}`);
      onDone(c);
    } catch (e) { toast((e as Error).message, true); } finally { setBusy(false); }
  };
  return (
    <Modal title={under ? "Add a subcategory" : "Add a category"} onClose={onClose}
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" busy={busy} disabled={!clean || (!whole && !under)} onClick={save}>Add category</Button></>}>
      <div className="space-y-4">
        <div>
          <Label>Name</Label>
          <input autoFocus className={inputCls} value={name} maxLength={100} placeholder="e.g. Payment plans"
            onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && clean && !busy) save(); }} />
        </div>
        <div>
          <Label>Put it inside</Label>
          <select className={inputCls} value={under} onChange={(e) => setUnder(e.target.value)}>
            {whole && <option value="">Nothing: a new top-level category</option>}
            {inside.map((c) => <option key={c.id} value={c.id}>{c.path}</option>)}
          </select>
        </div>
        {preview && <p className="rounded-lg bg-subtle px-3 py-2 text-[13px]"><span className="text-muted">It will appear as </span><b>{preview}</b></p>}
        <p className="text-xs text-muted">Made here in KB Curation; ServiceNow doesn&apos;t get it. You can rename it, or delete it while it&apos;s empty, in Categories &amp; links.</p>
      </div>
    </Modal>
  );
}
