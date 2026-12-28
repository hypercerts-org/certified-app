"use client";

// What the forms that publish or edit a record share, on top of the form base
// (forms/use-action-form): where they go once published, a stored value they
// can't edit, and their place while they load.

import { Skeleton } from "@hypercerts-org/ui-react";
import { useRouter } from "next/navigation";
import type { ReactNode } from "react";
import { toast } from "sonner";
import { useActionForm } from "@/components/forms/use-action-form";

/**
 * What publishing (or saving) returns: where to go next, what to say (`done`),
 * and whether the index shows the record yet; or what is wrong, by field name.
 */
type PublishResult =
  | { ok: true; href: string; done?: string; indexed?: boolean }
  | { ok: false; message: string; fields?: Record<string, string> };

/** A form that publishes (or saves) a record, then goes to its page. */
export function useRecordForm<Values extends object>({
  publish,
  ...form
}: {
  defaultValues: Values;
  publish: (values: Values) => Promise<PublishResult>;
  lost: string;
}) {
  const router = useRouter();
  return useActionForm({
    ...form,
    action: publish,
    onDone: ({ href, done, indexed }: Extract<PublishResult, { ok: true }>) => {
      // A slow index leaves the next page without the record for a while: say so.
      if (indexed === false) toast(`${done ?? "Saved"}. It may take a moment to appear.`);
      else if (done) toast(done);
      router.push(href);
    },
  });
}

/**
 * A stored value the form can't edit (written by another app in a shape it
 * doesn't show): its label, and that it stays as it is.
 */
export function KeptField({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="record-form-kept">
      <span className="record-form-legend">{label}</span>
      <div className="record-form-kept-body">{children}</div>
    </div>
  );
}

/** A record form on its way: its two columns' worth of fields. */
export function RecordFormSkeleton() {
  return (
    <div className="record-form-columns" aria-hidden>
      <div className="stack">
        <Skeleton variant="box" className="skeleton-input" />
        <Skeleton variant="box" className="skeleton-textarea" />
        <Skeleton variant="box" className="skeleton-textarea" />
      </div>
      <div className="stack">
        <Skeleton variant="box" className="skeleton-image" />
        <Skeleton variant="box" className="skeleton-input" />
      </div>
    </div>
  );
}
