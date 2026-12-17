"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { DndContext, DragOverlay, KeyboardSensor, PointerSensor, TouchSensor, closestCorners, useDraggable, useDroppable, useSensor, useSensors, type DragEndEvent } from "@dnd-kit/core";
import { CalendarClock, ChevronDown, ChevronRight, Phone } from "lucide-react";
import { cn, formatGBP } from "@/lib/utils";
import { ProspectTypeIcon } from "@/components/outreach/prospect-type-icon";
import { StageMoveForm } from "@/components/outreach/stage-move-form";
import { activeStages, closedStages, lastActivityPhrase, prospectStageLabels, stageMovePrompt, type ProspectStage } from "@/lib/outreach-rules";
import type { ProspectCard } from "@/services/prospect.service";
import { changeProspectStageAction } from "./actions";

// Phase 4B, section 3 -- the outreach board: one column per open stage,
// WON / LOST / NOT_NOW collapsed at the end. Drag a card (or use its
// "Move to" menu -- the phone/keyboard way) to change stage; moves that need
// something first (a recontact date, a lost reason, the customer) ask for it.

const fmtDay = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
const allStages = [...activeStages, ...closedStages] as ProspectStage[];

function CardBody({ c, today }: { c: ProspectCard; today: string }) {
  const overdue = c.nextActionDate != null && c.nextActionDate < today;
  const dueToday = c.nextActionDate === today;
  return (
    <>
      <p className="flex items-start gap-1.5 text-sm font-medium leading-tight">
        <ProspectTypeIcon type={c.type} className="mt-0.5 h-3.5 w-3.5 shrink-0 text-brand-plum" />
        <span className="min-w-0 break-words">{c.name}</span>
      </p>
      {c.town && <p className="text-xs text-muted-foreground">{c.town}</p>}
      {c.primaryContact && <p className="truncate text-xs">{c.primaryContact.name}{c.primaryContact.role ? <span className="text-muted-foreground"> · {c.primaryContact.role}</span> : null}</p>}
      <p className="mt-1 text-xs text-muted-foreground">{lastActivityPhrase(c.lastContact, today)}</p>
      <div className="mt-1 flex items-center justify-between gap-2 text-xs">
        {c.nextActionDate ? (
          <span className={cn("inline-flex items-center gap-1", overdue ? "font-semibold text-destructive" : dueToday ? "font-medium text-amber-700 dark:text-amber-400" : "text-muted-foreground")}>
            <CalendarClock className="h-3 w-3" aria-hidden />
            {overdue ? `Overdue · ${fmtDay(c.nextActionDate)}` : dueToday ? "Today" : fmtDay(c.nextActionDate)}
          </span>
        ) : (
          <span className="text-muted-foreground">No next action</span>
        )}
        {c.estimatedAnnualValue != null && <span className="font-medium">{formatGBP(c.estimatedAnnualValue)}</span>}
      </div>
    </>
  );
}

function DraggableCard({ c, today, onMove }: { c: ProspectCard; today: string; onMove: (id: string, to: ProspectStage) => void }) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id: c.id });
  return (
    <div ref={setNodeRef} className={cn("rounded-lg border bg-card p-2.5 shadow-sm", isDragging && "opacity-40")} {...attributes} {...listeners} aria-roledescription="Draggable prospect">
      <Link href={`/outreach/${c.id}`} className="block hover:underline-offset-2" onPointerDown={(e) => e.stopPropagation()}>
        <CardBody c={c} today={today} />
      </Link>
      <div className="mt-1.5 flex items-center gap-1" onPointerDown={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
        {c.primaryContact?.phone && (
          <a href={`tel:${c.primaryContact.phone.replace(/[^\d+]/g, "")}`} className="inline-flex h-8 w-8 items-center justify-center rounded-md border hover:bg-accent [@media(pointer:coarse)]:h-10 [@media(pointer:coarse)]:w-10" aria-label={`Call ${c.primaryContact.name}`}>
            <Phone className="h-3.5 w-3.5" />
          </a>
        )}
        <select
          aria-label={`Move ${c.name} to`}
          className="h-8 min-w-0 flex-1 rounded-md border bg-background px-1.5 text-xs [@media(pointer:coarse)]:h-10"
          value=""
          onChange={(e) => e.target.value && onMove(c.id, e.target.value as ProspectStage)}
        >
          <option value="">Move to…</option>
          {allStages.filter((s) => s !== c.column).map((s) => <option key={s} value={s}>{prospectStageLabels[s]}</option>)}
        </select>
      </div>
    </div>
  );
}

function Column({ stage, cards, today, collapsed, onToggle, onMove, total }: { stage: ProspectStage; cards: ProspectCard[]; today: string; collapsed: boolean; onToggle?: () => void; onMove: (id: string, to: ProspectStage) => void; total: number }) {
  const { setNodeRef, isOver } = useDroppable({ id: `col:${stage}` });
  return (
    <section ref={setNodeRef} aria-label={`${prospectStageLabels[stage]}: ${cards.length}`} className={cn("flex shrink-0 flex-col rounded-lg bg-muted/40 transition-colors", collapsed ? "w-40" : "w-72", isOver && "bg-brand-plum/10 ring-2 ring-brand-plum/40")}>
      <div className="flex items-center justify-between px-3 py-2">
        {onToggle ? (
          <button type="button" onClick={onToggle} aria-expanded={!collapsed} className="flex min-h-9 items-center gap-1 text-sm font-semibold">
            {collapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />} {prospectStageLabels[stage]}
          </button>
        ) : (
          <h3 className="text-sm font-semibold">{prospectStageLabels[stage]}</h3>
        )}
        <span className="text-xs text-muted-foreground">{cards.length}</span>
      </div>
      {collapsed ? (
        <p className="px-3 pb-3 text-xs text-muted-foreground">{total > 0 ? "Drop here, or open to see them." : "Drop here."}</p>
      ) : (
        <div className="min-h-[80px] flex-1 space-y-2 p-2">
          {cards.map((c) => <DraggableCard key={c.id} c={c} today={today} onMove={onMove} />)}
        </div>
      )}
    </section>
  );
}

export function OutreachBoard({ cards: initial, today, customers }: { cards: ProspectCard[]; today: string; customers: Array<{ id: string; name: string; company: string | null }> }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [cards, setCards] = useState(initial);
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [asking, setAsking] = useState<{ id: string; to: ProspectStage } | null>(null);
  const [notice, setNotice] = useState<{ ok: boolean; text: string; enquiryFor?: string } | null>(null);
  const [activeId, setActiveId] = useState<string | null>(null);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 8 } }),
    useSensor(KeyboardSensor),
  );

  const moved = (id: string, to: ProspectStage) => {
    setCards((cs) => cs.map((c) => (c.id === id ? { ...c, stage: to, column: to } : c)));
    const name = cards.find((c) => c.id === id)?.name ?? "Prospect";
    setNotice({ ok: true, text: `${name} moved to ${prospectStageLabels[to]}.`, enquiryFor: stageMovePrompt(to) === "OFFER_ENQUIRY" ? id : undefined });
    router.refresh();
  };

  const move = (id: string, to: ProspectStage) => {
    const c = cards.find((x) => x.id === id);
    if (!c || c.column === to) return;
    const prompt = stageMovePrompt(to);
    if (prompt === "NOT_NOW_DATE" || prompt === "LOST_REASON" || prompt === "LINK_CUSTOMER") return setAsking({ id, to });
    start(async () => {
      const r = await changeProspectStageAction(id, { stage: to, notNowUntil: null, lostReason: null, customerId: null });
      if (!r.ok) return setNotice({ ok: false, text: r.message });
      moved(id, to);
    });
  };

  const onDragEnd = (e: DragEndEvent) => {
    setActiveId(null);
    const overId = e.over ? String(e.over.id) : null;
    if (!overId?.startsWith("col:")) return;
    move(String(e.active.id), overId.slice(4) as ProspectStage);
  };

  const byCol = (s: ProspectStage) => cards.filter((c) => c.column === s);
  const asked = asking ? cards.find((c) => c.id === asking.id) : null;

  return (
    <div className="space-y-3">
      {notice && (
        <p role="status" className={cn("rounded-md border p-2 text-sm", notice.ok ? "border-emerald-300 bg-emerald-50 dark:border-emerald-800 dark:bg-emerald-950/40" : "border-destructive/40 text-destructive")}>
          {notice.text}{" "}
          {notice.enquiryFor && <Link href={`/outreach/${notice.enquiryFor}#convert`} className="font-medium text-primary underline">Create an enquiry with the visit date</Link>}
        </p>
      )}
      {asking && asked && (
        <div className="max-w-md">
          <p className="mb-1 text-sm font-medium">{asked.name}</p>
          <StageMoveForm prospectId={asking.id} to={asking.to} today={today} customers={customers} onCancel={() => setAsking(null)} onDone={(to) => { setAsking(null); moved(asked.id, to); }} />
        </div>
      )}
      <DndContext id="outreach-board" sensors={sensors} collisionDetection={closestCorners} onDragStart={(e) => setActiveId(String(e.active.id))} onDragCancel={() => setActiveId(null)} onDragEnd={onDragEnd}>
        <div className={cn("flex gap-3 overflow-x-auto pb-4", pending && "opacity-70")}>
          {activeStages.map((s) => <Column key={s} stage={s} cards={byCol(s)} total={byCol(s).length} today={today} collapsed={false} onMove={move} />)}
          {closedStages.map((s) => (
            <Column key={s} stage={s} cards={byCol(s)} total={byCol(s).length} today={today} collapsed={!open[s]} onToggle={() => setOpen((o) => ({ ...o, [s]: !o[s] }))} onMove={move} />
          ))}
        </div>
        <DragOverlay>{activeId ? (() => { const c = cards.find((x) => x.id === activeId); return c ? <div className="w-72 rounded-lg border bg-card p-2.5 shadow-lg"><CardBody c={c} today={today} /></div> : null; })() : null}</DragOverlay>
      </DndContext>
    </div>
  );
}
