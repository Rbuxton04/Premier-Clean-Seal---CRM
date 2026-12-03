"use client";

import { useFormState, useFormStatus } from "react-dom";
import { saveInvoicingSettingsAction, type SaveInvoicingSettingsState } from "./actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

type Props = {
  defaults: {
    dayRatePerOperativeGbp: number | null;
    minMetresPerOperative: number;
    legalName: string | null;
    companyNumber: string | null;
    registeredOffice: string | null;
    utr: string | null;
    cisStatus: "NOT_REGISTERED" | "STANDARD" | "GROSS" | null;
    vatRegistered: boolean;
    reverseChargeWording: string | null;
    bankAccountName: string | null;
    bankSortCode: string | null;
    bankAccountNumber: string | null;
    paymentInstructions: string | null;
  };
};

function SaveButton() {
  const { pending } = useFormStatus();
  return <Button type="submit" disabled={pending}>{pending ? "Saving…" : "Save changes"}</Button>;
}

export function InvoicingSettingsForm({ defaults }: Props) {
  const [state, formAction] = useFormState<SaveInvoicingSettingsState, FormData>(saveInvoicingSettingsAction, null);

  return (
    <form action={formAction} className="space-y-6 max-w-2xl">
      <Card>
        <CardHeader>
          <CardTitle>Day rate</CardTitle>
          <CardDescription>
            Your own price, not seeded -- leave blank until you set it. Below the metres-per-operative
            rule, the quote builder suggests a day rate instead of a per-metre price.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="dayRatePerOperativeGbp">Day rate per operative (£)</Label>
            <Input
              id="dayRatePerOperativeGbp"
              name="dayRatePerOperativeGbp"
              type="number"
              min="0.01"
              step="0.01"
              defaultValue={defaults.dayRatePerOperativeGbp ?? ""}
              placeholder="Not set"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="minMetresPerOperative">Minimum metres per operative</Label>
            <Input id="minMetresPerOperative" name="minMetresPerOperative" type="number" min={1} max={1000} defaultValue={defaults.minMetresPerOperative} />
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Business &amp; CIS details</CardTitle>
          <CardDescription>
            All nullable, never filled in for you -- these print on invoices "as a limited company
            should" and are used to compute CIS deductions once a commercial customer is marked as a
            CIS contractor.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="legalName">Legal name</Label>
            <Input id="legalName" name="legalName" defaultValue={defaults.legalName ?? ""} placeholder="e.g. Premier Clean & Seal Ltd" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="companyNumber">Company number</Label>
            <Input id="companyNumber" name="companyNumber" defaultValue={defaults.companyNumber ?? ""} />
          </div>
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="registeredOffice">Registered office</Label>
            <Input id="registeredOffice" name="registeredOffice" defaultValue={defaults.registeredOffice ?? ""} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="utr">UTR</Label>
            <Input id="utr" name="utr" defaultValue={defaults.utr ?? ""} placeholder="10 digits, spaces allowed" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="cisStatus">CIS status</Label>
            <Select id="cisStatus" name="cisStatus" defaultValue={defaults.cisStatus ?? ""}>
              <option value="">Not set</option>
              <option value="NOT_REGISTERED">Not registered (30% deducted)</option>
              <option value="STANDARD">Standard registration (20% deducted)</option>
              <option value="GROSS">Gross payment status (0% deducted)</option>
            </Select>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Bank details &amp; payment instructions</CardTitle>
          <CardDescription>
            Your own RECEIVING details -- printed on invoices and in payment emails so customers know
            where to pay. All nullable, never filled in for you.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="bankAccountName">Account name</Label>
            <Input id="bankAccountName" name="bankAccountName" defaultValue={defaults.bankAccountName ?? ""} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="bankSortCode">Sort code</Label>
            <Input id="bankSortCode" name="bankSortCode" defaultValue={defaults.bankSortCode ?? ""} placeholder="6 digits" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="bankAccountNumber">Account number</Label>
            <Input id="bankAccountNumber" name="bankAccountNumber" defaultValue={defaults.bankAccountNumber ?? ""} placeholder="8 digits" />
          </div>
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="paymentInstructions">Payment instructions</Label>
            <Textarea id="paymentInstructions" name="paymentInstructions" rows={2} defaultValue={defaults.paymentInstructions ?? ""} placeholder="e.g. Please use the invoice number as the reference" />
          </div>
        </CardContent>
      </Card>

      {defaults.vatRegistered && (
        <Card>
          <CardHeader>
            <CardTitle>VAT domestic reverse charge</CardTitle>
            <CardDescription>
              A seam only -- this app never decides whether reverse charge applies to a given invoice;
              that's for you and your accountant. Set the wording here, then turn it on per invoice when
              it applies. See HMRC&apos;s VAT domestic reverse charge guidance for building and
              construction services.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Label htmlFor="reverseChargeWording">Reverse charge wording</Label>
            <Textarea
              id="reverseChargeWording"
              name="reverseChargeWording"
              rows={2}
              defaultValue={defaults.reverseChargeWording ?? ""}
              placeholder="e.g. Reverse charge: customer to account for VAT to HMRC"
            />
          </CardContent>
        </Card>
      )}

      <div className="flex items-center gap-4">
        <SaveButton />
        {state && (
          <p className={state.ok ? "text-sm text-emerald-600" : "text-sm text-destructive"} role="status">
            {state.message}
          </p>
        )}
      </div>
    </form>
  );
}
