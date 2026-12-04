"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Camera, CheckCircle2, Images, MapPin, Phone, Play, Ruler, Square, Users } from "lucide-react";
import { SectorBadge } from "@/components/sector-badge";
import type { MyDayCard } from "@/services/my-day.service";
import { addJobPhotoAction, finishDayAction, startDayAction, type MyDayActionResult } from "./actions";

function time(d: Date | null): string {
  return d ? new Date(d).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/London" }) : "";
}

/** Resize then upload through the presign endpoint (same path as the completion wizard). Null if storage isn't set up. */
async function uploadPhoto(file: File): Promise<{ url: string; sizeBytes: number } | null | "unconfigured"> {
  const blob: Blob = await new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, 1600 / Math.max(img.width, img.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(img.width * scale);
      canvas.height = Math.round(img.height * scale);
      const ctx = canvas.getContext("2d");
      if (!ctx) return resolve(file);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      canvas.toBlob((b) => resolve(b ?? file), "image/jpeg", 0.82);
    };
    img.onerror = () => resolve(file);
    img.src = URL.createObjectURL(file);
  });
  try {
    const res = await fetch("/api/uploads/presign", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ filename: file.name || "photo.jpg", contentType: "image/jpeg", folder: "jobs" }),
    });
    const presign = await res.json();
    if (!presign.configured) return "unconfigured";
    const put = await fetch(presign.uploadUrl, { method: "PUT", headers: { "Content-Type": "image/jpeg" }, body: blob });
    if (!put.ok) return null;
    return { url: presign.path, sizeBytes: blob.size };
  } catch {
    return null;
  }
}

const big = "flex h-12 w-full items-center justify-center gap-2 rounded-lg px-4 text-base font-semibold disabled:opacity-50";

export function MyDayCardView({ card, isToday, workingDayHours }: { card: MyDayCard; isToday: boolean; workingDayHours: number }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [result, setResult] = useState<MyDayActionResult | null>(null);
  const [adjusting, setAdjusting] = useState(false);
  const [hours, setHours] = useState(card.labour?.hours ? String(card.labour.hours) : "");
  const [photoBusy, setPhotoBusy] = useState(false);
  const closed = card.status === "COMPLETED" || card.status === "CANCELLED";
  const started = !!card.labour?.startedAt;
  const finished = !!card.labour && card.labour.hours > 0;

  function run(fn: () => Promise<MyDayActionResult>) {
    startTransition(async () => {
      const r = await fn();
      setResult(r);
      if (r.ok) { setAdjusting(false); router.refresh(); }
    });
  }

  async function onPhoto(files: FileList | null) {
    if (!files?.length) return;
    setPhotoBusy(true);
    try {
      for (const f of Array.from(files)) {
        const up = await uploadPhoto(f);
        if (up === "unconfigured") { setResult({ ok: false, message: "Photo uploads aren't set up yet -- ask the office." }); return; }
        if (!up) { setResult({ ok: false, message: "Upload failed -- check your signal and try again." }); return; }
        const r = await addJobPhotoAction(card.jobId, { url: up.url, mimeType: "image/jpeg", sizeBytes: up.sizeBytes });
        setResult(r);
      }
      router.refresh();
    } finally {
      setPhotoBusy(false);
    }
  }

  return (
    <article className="overflow-hidden rounded-xl border bg-card shadow-sm" aria-labelledby={`card-${card.bookingId}`}>
      <header className="space-y-1 border-b bg-brand-plum/5 p-4">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm font-semibold text-brand-plum">{card.startTime ?? "Time TBC"}{card.endTime ? `–${card.endTime}` : ""}</span>
          <SectorBadge sector={card.sector} />
          {card.of > 1 && <span className="rounded-full bg-brand-plum px-2 py-0.5 text-xs font-medium text-white">Day {card.day} of {card.of}</span>}
          {closed && <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-medium text-emerald-800">{card.status === "COMPLETED" ? "Completed" : "Cancelled"}</span>}
        </div>
        <h2 id={`card-${card.bookingId}`} className="break-words text-lg font-semibold leading-tight">{card.customerName}</h2>
        <p className="text-sm text-muted-foreground">
          <Link href={`/jobs/${card.jobId}`} className="font-medium text-primary underline">{card.jobNumber}</Link>
          {card.isLead && " · You're the lead"}
        </p>
        <p className="flex items-start gap-1.5 text-sm">
          <Users className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
          {card.others.length ? `With ${card.others.join(", ")}` : "Just you"}
        </p>
      </header>

      <div className="space-y-3 p-4">
        {card.address && <p className="break-words text-sm">{card.address}</p>}
        <div className="grid gap-2">
          {card.mapsUrl && (
            <a href={card.mapsUrl} target="_blank" rel="noreferrer" className={`${big} border bg-background`}>
              <MapPin className="h-5 w-5" /> Directions
            </a>
          )}
          {card.phones.map((p) => (
            <a key={p.number + p.label} href={`tel:${p.number}`} className={`${big} border bg-background text-sm`}>
              <Phone className="h-5 w-5 shrink-0" /> <span className="truncate">{p.label}</span>
            </a>
          ))}
        </div>

        {card.poNumber && <p className="text-sm"><span className="font-medium">PO:</span> {card.poNumber}</p>}
        {card.accessNotes && (
          <div className="rounded-lg bg-amber-50 p-3 text-sm dark:bg-amber-900/20">
            <p className="font-medium">Site &amp; access notes</p>
            <p className="whitespace-pre-wrap break-words">{card.accessNotes}</p>
          </div>
        )}
        {card.notes && (
          <div className="text-sm">
            <p className="font-medium">Job notes</p>
            <p className="whitespace-pre-wrap break-words text-muted-foreground">{card.notes}</p>
          </div>
        )}
        {card.internalNotes && (
          <div className="text-sm">
            <p className="font-medium">Office notes</p>
            <p className="whitespace-pre-wrap break-words text-muted-foreground">{card.internalNotes}</p>
          </div>
        )}
        {card.materialNotes.length > 0 && (
          <div className="text-sm">
            <p className="font-medium">Materials &amp; colour</p>
            <ul className="list-disc pl-5 text-muted-foreground">{card.materialNotes.map((m) => <li key={m} className="break-words">{m}</li>)}</ul>
          </div>
        )}

        <div className="grid grid-cols-2 gap-2">
          <Link href={`/gallery/${card.jobId}`} className={`${big} border bg-background text-sm`}>
            <Images className="h-5 w-5" /> Photos ({card.photoCount})
          </Link>
          <label className={`${big} cursor-pointer border bg-background text-sm ${photoBusy ? "opacity-50" : ""}`}>
            <Camera className="h-5 w-5" /> {photoBusy ? "Uploading…" : "Add photo"}
            <input type="file" accept="image/*" capture="environment" className="sr-only" disabled={photoBusy} onChange={(e) => { onPhoto(e.target.files); e.target.value = ""; }} />
          </label>
          {card.drawings.map((d) => (
            <Link key={d.id} href={`/drawings/${d.id}`} className={`${big} col-span-2 border bg-background text-sm`}>
              <Ruler className="h-5 w-5" /> <span className="truncate">Drawing: {d.name}</span>
            </Link>
          ))}
        </div>

        {isToday && !closed && (
          <div className="space-y-2 rounded-lg border p-3">
            <p className="text-sm font-medium">Your time today</p>
            {card.labour?.startedAt && <p className="text-sm text-muted-foreground">Started {time(card.labour.startedAt)}{card.labour.finishedAt ? ` · finished ${time(card.labour.finishedAt)}` : ""}</p>}
            {finished && <p className="text-sm font-semibold">{card.labour!.hours}h logged ({Math.round((card.labour!.hours / workingDayHours) * 100) / 100} man-days)</p>}
            {!started && !finished && (
              <button type="button" className={`${big} bg-brand-plum text-white`} disabled={pending} onClick={() => run(() => startDayAction(card.jobId))}>
                <Play className="h-5 w-5" /> Start
              </button>
            )}
            {started && !finished && (
              <button type="button" className={`${big} bg-brand-plum text-white`} disabled={pending} onClick={() => run(() => finishDayAction(card.jobId))}>
                <Square className="h-5 w-5" /> Finish
              </button>
            )}
            {!adjusting ? (
              <button type="button" className="flex h-11 w-full items-center justify-center text-sm font-medium text-primary underline" onClick={() => setAdjusting(true)}>
                {finished ? "Adjust hours" : "Type hours instead"}
              </button>
            ) : (
              <form
                className="flex items-end gap-2"
                onSubmit={(e) => { e.preventDefault(); run(() => finishDayAction(card.jobId, hours)); }}
              >
                <div className="flex-1">
                  <label htmlFor={`hours-${card.bookingId}`} className="text-sm font-medium">Hours worked today</label>
                  <input
                    id={`hours-${card.bookingId}`}
                    type="number"
                    inputMode="decimal"
                    min="0.25"
                    max="24"
                    step="0.25"
                    value={hours}
                    onChange={(e) => setHours(e.target.value)}
                    className="mt-1 h-12 w-full rounded-lg border bg-background px-3 text-base"
                    required
                  />
                </div>
                <button type="submit" className="h-12 rounded-lg bg-brand-plum px-4 font-semibold text-white disabled:opacity-50" disabled={pending}>Save</button>
              </form>
            )}
            <p className="text-xs text-muted-foreground">Breaks aren&apos;t tracked: Finish records the time since Start. Adjust it if you took a long break.</p>
          </div>
        )}

        {result && (
          <p role="status" className={`text-sm ${result.ok ? "text-emerald-700" : "text-destructive"}`}>{result.message}</p>
        )}

        {!closed && (
          <Link href={`/jobs/${card.jobId}/complete`} className={`${big} border border-brand-plum text-brand-plum`}>
            <CheckCircle2 className="h-5 w-5" /> Complete job
          </Link>
        )}
      </div>
    </article>
  );
}
