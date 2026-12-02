"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useFormState, useFormStatus } from "react-dom";
import { ArrowDown, ArrowUp, Pencil, Plus, Trash2 } from "lucide-react";
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { formatGBP } from "@/lib/utils";
import { cisCategories, cisCategoryLabels } from "@/validators/invoice-payment";
import type { InvoiceLineItemRow } from "@/services/invoice.service";
import {
  addLineItemAction, updateLineItemAction, removeLineItemAction, reorderLineItemsAction, unlockInvoiceAction, suggestMaterialsLineAction,
  type LineItemState, type UnlockState,
} from "./actions";

function SaveButton({ label }: { label: string }) {
  const { pending } = useFormStatus();
  return <Button type="submit" size="sm" disabled={pending}>{pending ? "Saving…" : label}</Button>;
}

function LineForm({
  action,
  initial,
  onDone,
}: {
  action: (prev: LineItemState, formData: FormData) => Promise<LineItemState>;
  initial?: { description: string; quantity: number; unit: string; unitPrice: number; cisCategory: string };
  onDone?: () => void;
}) {
  const [state, formAction] = useFormState<LineItemState, FormData>(action, null);

  return (
    <form
      action={async (fd) => {
        await formAction(fd);
        onDone?.();
      }}
      className="grid grid-cols-12 items-end gap-1.5 rounded-md border p-2"
    >
      <div className="col-span-12 sm:col-span-4">
        <Label className="text-xs">Description</Label>
        <Input name="description" defaultValue={initial?.description} required />
      </div>
      <div className="col-span-3 sm:col-span-2">
        <Label className="text-xs">Qty</Label>
        <Input name="quantity" type="number" step="0.01" min="0.01" defaultValue={initial?.quantity ?? 1} required />
      </div>
      <div className="col-span-3 sm:col-span-2">
        <Label className="text-xs">Unit</Label>
        <Input name="unit" defaultValue={initial?.unit ?? "each"} required />
      </div>
      <div className="col-span-3 sm:col-span-2">
        <Label className="text-xs">Unit price (£)</Label>
        <Input name="unitPrice" type="number" step="0.01" defaultValue={initial?.unitPrice ?? 0} required />
      </div>
      <div className="col-span-3 sm:col-span-1">
        <Label className="text-xs">CIS</Label>
        <Select name="cisCategory" defaultValue={initial?.cisCategory ?? "LABOUR"}>
          {cisCategories.map((c) => <option key={c} value={c}>{cisCategoryLabels[c]}</option>)}
        </Select>
      </div>
      <div className="col-span-12 flex items-center gap-2 sm:col-span-1">
        <SaveButton label={initial ? "Save" : "Add"} />
        {onDone && <Button type="button" size="sm" variant="ghost" onClick={onDone}>Cancel</Button>}
      </div>
      {state && !state.ok && <p className="col-span-12 text-xs text-destructive">{state.message}</p>}
    </form>
  );
}

function UnlockForm({ invoiceId }: { invoiceId: string }) {
  const action = unlockInvoiceAction.bind(null, invoiceId);
  const [state, formAction] = useFormState<UnlockState, FormData>(action, null);
  const [open, setOpen] = useState(false);

  if (!open) {
    return <Button type="button" size="sm" variant="outline" onClick={() => setOpen(true)}>Unlock to edit</Button>;
  }

  return (
    <form action={formAction} className="flex flex-wrap items-end gap-2">
      <div className="space-y-1">
        <Label htmlFor="unlock-reason" className="text-xs">Reason (goes in the audit log)</Label>
        <Input id="unlock-reason" name="reason" required className="w-64" />
      </div>
      <Button type="submit" size="sm" variant="outline">Confirm unlock</Button>
      <Button type="button" size="sm" variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
      {state && !state.ok && <p className="text-xs text-destructive">{state.message}</p>}
    </form>
  );
}

export function LineItemsEditor({
  invoiceId,
  lines,
  locked,
  isAdmin,
  hasJob,
}: {
  invoiceId: string;
  lines: InvoiceLineItemRow[];
  locked: boolean;
  isAdmin: boolean;
  /** Phase 2A, section 4 -- "Suggest materials from job" only makes sense when there's a job to pull MaterialUsage from. */
  hasJob: boolean;
}) {
  const router = useRouter();
  const [editingId, setEditingId] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [suggestMessage, setSuggestMessage] = useState<string | null>(null);
  const [, startTransition] = useTransition();

  function suggestMaterials() {
    setSuggestMessage(null);
    startTransition(async () => {
      const result = await suggestMaterialsLineAction(invoiceId);
      setSuggestMessage(result.message);
      if (result.ok) router.refresh();
    });
  }

  function move(index: number, dir: -1 | 1) {
    const j = index + dir;
    if (j < 0 || j >= lines.length) return;
    const next = [...lines];
    [next[index], next[j]] = [next[j], next[index]];
    startTransition(async () => {
      await reorderLineItemsAction(invoiceId, next.map((l) => l.id));
      router.refresh();
    });
  }

  return (
    <div className="space-y-3">
      {locked && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border bg-muted/30 p-2 text-xs text-muted-foreground">
          <span>Locked -- this invoice has been sent or has a payment, so lines can no longer be changed.</span>
          {isAdmin && <UnlockForm invoiceId={invoiceId} />}
        </div>
      )}

      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Description</TableHead>
            <TableHead className="text-right">Qty</TableHead>
            <TableHead>Unit</TableHead>
            <TableHead className="text-right">Unit price</TableHead>
            <TableHead className="text-right">Total</TableHead>
            <TableHead>CIS</TableHead>
            {!locked && <TableHead />}
          </TableRow>
        </TableHeader>
        <TableBody>
          {lines.map((line, i) =>
            editingId === line.id ? (
              <TableRow key={line.id}>
                <TableCell colSpan={locked ? 6 : 7}>
                  <LineForm
                    action={updateLineItemAction.bind(null, invoiceId, line.id)}
                    initial={{ description: line.description, quantity: Number(line.quantity), unit: line.unit, unitPrice: Number(line.unitPrice), cisCategory: line.cisCategory }}
                    onDone={() => setEditingId(null)}
                  />
                </TableCell>
              </TableRow>
            ) : (
              <TableRow key={line.id}>
                <TableCell>{line.description}</TableCell>
                <TableCell className="text-right">{Number(line.quantity)}</TableCell>
                <TableCell>{line.unit}</TableCell>
                <TableCell className="text-right">{formatGBP(Number(line.unitPrice))}</TableCell>
                <TableCell className="text-right font-medium">{formatGBP(Number(line.total))}</TableCell>
                <TableCell>{cisCategoryLabels[line.cisCategory]}</TableCell>
                {!locked && (
                  <TableCell>
                    <div className="flex items-center gap-1">
                      <button type="button" onClick={() => move(i, -1)} disabled={i === 0} aria-label="Move up" className="disabled:opacity-30">
                        <ArrowUp className="h-3.5 w-3.5" />
                      </button>
                      <button type="button" onClick={() => move(i, 1)} disabled={i === lines.length - 1} aria-label="Move down" className="disabled:opacity-30">
                        <ArrowDown className="h-3.5 w-3.5" />
                      </button>
                      <button type="button" onClick={() => setEditingId(line.id)} aria-label="Edit line">
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          if (window.confirm("Remove this line?")) startTransition(async () => { await removeLineItemAction(invoiceId, line.id); router.refresh(); });
                        }}
                        aria-label="Remove line"
                      >
                        <Trash2 className="h-3.5 w-3.5 text-muted-foreground" />
                      </button>
                    </div>
                  </TableCell>
                )}
              </TableRow>
            )
          )}
        </TableBody>
      </Table>

      {!locked && (
        adding ? (
          <LineForm action={addLineItemAction.bind(null, invoiceId)} onDone={() => setAdding(false)} />
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" size="sm" variant="outline" onClick={() => setAdding(true)}>
              <Plus className="h-3.5 w-3.5" /> Add line
            </Button>
            {hasJob && (
              <Button type="button" size="sm" variant="outline" onClick={suggestMaterials}>
                Suggest materials from job
              </Button>
            )}
            {suggestMessage && <p className="text-xs text-muted-foreground">{suggestMessage}</p>}
          </div>
        )
      )}
    </div>
  );
}
