"use client";

// A record's description: rich text in the Leaflet editor, whose pictures are
// uploaded to the account's repository as they are added.

import { Field } from "@hypercerts-org/ui-react";
import { useCallback } from "react";
import { uploadDocumentImage } from "@/actions/document-image";
import LeafletEditor from "@/components/leaflet/leaflet-editor-dynamic";
import type { DescriptionDraft } from "@/lib/forms/description-draft";
import type { LeafletBlobRef, LinearDocument } from "@/lib/leaflet/types";
import type { Did } from "@/lib/records/identifiers";

export function DescriptionField({
  repo,
  value,
  onChange,
  error,
  description,
  placeholder,
  ariaLabel,
}: {
  repo: Did;
  value: DescriptionDraft;
  onChange: (next: DescriptionDraft) => void;
  error?: string;
  description: string;
  placeholder: string;
  ariaLabel: string;
}) {
  const uploadImage = useCallback(
    async (file: File): Promise<LeafletBlobRef> => {
      const result = await uploadDocumentImage(repo, file);
      if (!result.ok) throw new Error(result.message);
      return result.blob;
    },
    [repo],
  );
  return (
    <Field label="Description" description={description} error={error}>
      {(wiring) => (
        <LeafletEditor
          id={wiring.id}
          ariaDescribedBy={wiring["aria-describedby"]}
          invalid={wiring.invalid}
          value={value as string | LinearDocument}
          onChange={onChange}
          placeholder={placeholder}
          ariaLabel={ariaLabel}
          did={repo}
          onImageUpload={uploadImage}
        />
      )}
    </Field>
  );
}
