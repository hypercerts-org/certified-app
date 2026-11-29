"use client";

// Where a record's work happens, chosen in a dialog, after v1's picker:
// "My locations", the places the account already published, to use again;
// or "New": search for a place by name, or click the map to drop a pin (and
// drag it), then name it. Searching waits until typing pauses (from three
// characters); places come from Nominatim through /api/places. Nothing is
// written here: the choice goes into the form, and the record is written
// with what it's for.

import {
  Button,
  Combobox,
  ComboboxOption,
  ErrorMessage,
  Field,
  Input,
  Radio,
  ResponsiveDialog,
  SegmentedControl,
  Text,
} from "@hypercerts-org/ui-react";
import { useQuery } from "@tanstack/react-query";
import { MapPin, Pencil, X } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { LocationMap } from "@/components/location-map";
import type { SavedPlace } from "@/lib/hypercerts/queries";
import { LOCATION_NAME_MAX, type LocationChoice, type Point } from "@/lib/location-choice";
import { type PlaceHit, placeSearchQuery } from "@/lib/query-keys";
import { useSettled } from "@/lib/use-settled";

/** How long typing must pause before a search, in milliseconds. */
const SEARCH_PAUSE = 500;

/** A location field: the chosen place, with Change and Remove; or Add location. */
export function LocationField({
  label,
  value,
  onChange,
  saved,
  error,
  note,
}: {
  label: string;
  value: LocationChoice | null;
  onChange: (next: LocationChoice | null) => void;
  /** The account's published places, for "My locations". */
  saved: SavedPlace[];
  error?: string;
  /** A line under it, such as what else is kept. */
  note?: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div className="location-field">
      <span className="record-form-legend">{label}</span>
      {value ? (
        <div className="location-field-chosen">
          <p className="location-name">
            <MapPin size={16} aria-hidden />
            <span dir="auto">{value.name}</span>
          </p>
          <div className="location-field-actions">
            <Button variant="secondary" size="sm" onClick={() => setOpen(true)}>
              <Pencil size={16} aria-hidden />
              Change
            </Button>
            <Button variant="secondary" size="sm" onClick={() => onChange(null)}>
              <X size={16} aria-hidden />
              Remove
            </Button>
          </div>
        </div>
      ) : (
        <Button variant="secondary" onClick={() => setOpen(true)} className="location-field-add">
          <MapPin size={16} aria-hidden />
          Add location
        </Button>
      )}
      {note && (
        <Text size="body-sm" tone="muted">
          {note}
        </Text>
      )}
      {error && <ErrorMessage live>{error}</ErrorMessage>}
      {open && (
        <LocationPicker
          saved={saved}
          initial={value}
          onClose={() => setOpen(false)}
          onPick={(choice) => {
            onChange(choice);
            setOpen(false);
          }}
        />
      )}
    </div>
  );
}

function LocationPicker({
  saved,
  initial,
  onClose,
  onPick,
}: {
  saved: SavedPlace[];
  initial: LocationChoice | null;
  onClose: () => void;
  onPick: (choice: LocationChoice) => void;
}) {
  const formId = useId();
  const [mode, setMode] = useState<"saved" | "new">(
    saved.length > 0 && initial?.kind !== "new" ? "saved" : "new",
  );
  const [savedUri, setSavedUri] = useState(initial?.kind === "saved" ? initial.uri : "");
  const [point, setPoint] = useState<Point | null>(initial?.kind === "new" ? initial.point : null);
  const [name, setName] = useState(initial?.kind === "new" ? initial.name : "");
  const chosenSaved = saved.find((place) => place.uri === savedUri);

  const ready = mode === "saved" ? Boolean(chosenSaved) : Boolean(point && name.trim());
  const use = () => {
    if (mode === "saved" && chosenSaved) {
      onPick({
        kind: "saved",
        uri: chosenSaved.uri,
        name: chosenSaved.name,
        point: chosenSaved.point,
      });
    } else if (mode === "new" && point && name.trim()) {
      onPick({ kind: "new", name: name.trim(), point });
    }
  };

  return (
    <ResponsiveDialog
      open
      onClose={onClose}
      title="Add a location"
      description="Where the work happens."
      size="lg"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form={formId} variant="primary" disabled={!ready}>
            Use this location
          </Button>
        </>
      }
    >
      <form
        id={formId}
        className="location-picker"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          if (ready) use();
        }}
      >
        {saved.length > 0 && (
          <SegmentedControl
            label="Where the location comes from"
            options={[
              { value: "saved", label: "My locations" },
              { value: "new", label: "New" },
            ]}
            value={mode}
            onChange={(next) => setMode(next as "saved" | "new")}
          />
        )}
        {mode === "saved" ? (
          <>
            <fieldset className="location-picker-saved">
              <legend className="visually-hidden">Your locations</legend>
              {saved.map((place) => (
                <Radio
                  key={place.uri}
                  name="saved-location"
                  label={place.name}
                  checked={savedUri === place.uri}
                  onChange={() => setSavedUri(place.uri)}
                />
              ))}
            </fieldset>
            {chosenSaved?.point && (
              <LocationMap
                key={chosenSaved.uri}
                point={chosenSaved.point}
                label={chosenSaved.name}
                imageUrl={null}
              />
            )}
          </>
        ) : (
          <NewPlace point={point} name={name} onPoint={setPoint} onName={setName} />
        )}
      </form>
    </ResponsiveDialog>
  );
}

/** "New": search a place, or click the map; then its name, to change if need be. */
function NewPlace({
  point,
  name,
  onPoint,
  onName,
}: {
  point: Point | null;
  name: string;
  onPoint: (point: Point) => void;
  onName: (name: string) => void;
}) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [naming, setNaming] = useState(false);
  const dropAbortRef = useRef<AbortController | null>(null);

  const settled = useSettled(query.trim(), SEARCH_PAUSE);
  const canSearch = settled.length >= 3;
  const search = useQuery(placeSearchQuery(settled, canSearch));
  const hits = canSearch ? (search.data ?? []) : [];
  const problem =
    canSearch && search.isError
      ? "Places can't be searched right now. Click the map instead."
      : null;

  useEffect(() => () => dropAbortRef.current?.abort(), []);

  const choose = (hit: PlaceHit) => {
    onPoint({ lat: hit.lat, lng: hit.lng });
    onName(hit.name.slice(0, LOCATION_NAME_MAX));
    setQuery(hit.name);
    setOpen(false);
  };

  // A dropped pin is named after what is there; rapid clicks abort stale lookups.
  const drop = async (at: Point) => {
    dropAbortRef.current?.abort();
    const controller = new AbortController();
    dropAbortRef.current = controller;
    const next = { lat: round(at.lat), lng: round(at.lng) };
    onPoint(next);
    setNaming(true);
    try {
      const response = await fetch(
        `/api/places?${new URLSearchParams({ lat: String(next.lat), lng: String(next.lng) })}`,
        { signal: controller.signal },
      );
      const body = response.ok ? ((await response.json()) as { name: string | null }) : null;
      if (!controller.signal.aborted) {
        onName((body?.name ?? `${next.lat}, ${next.lng}`).slice(0, LOCATION_NAME_MAX));
      }
    } catch {
      if (!controller.signal.aborted) {
        onName(`${next.lat}, ${next.lng}`.slice(0, LOCATION_NAME_MAX));
      }
    } finally {
      if (dropAbortRef.current === controller) {
        dropAbortRef.current = null;
        setNaming(false);
      }
    }
  };

  return (
    <>
      <Combobox
        label="Search for a place"
        placeholder="A town, a region, an address…"
        value={query}
        onValueChange={(next) => {
          setQuery(next);
          setOpen(true);
        }}
        items={hits}
        open={open && query.trim().length >= 3}
        onOpenChange={setOpen}
        loading={canSearch && search.isFetching}
        emptyMessage="No places found."
        escapeStage="close-only"
        onSelect={choose}
        renderItem={({ item, ...option }) => {
          const [first, ...rest] = item.name.split(", ");
          return (
            <ComboboxOption key={item.id} {...option}>
              <span className="location-hit">
                <span className="location-hit-name">{first}</span>
                {rest.length > 0 && <span className="location-hit-where">{rest.join(", ")}</span>}
              </span>
            </ComboboxOption>
          );
        }}
      />
      {problem && (
        <Text size="body-sm" tone="muted">
          {problem}
        </Text>
      )}
      <LocationMap point={point} label={name || "The chosen place"} imageUrl={null} onPick={drop} />
      <Text size="body-sm" tone="muted">
        {point
          ? `Pinned at ${point.lat}, ${point.lng}. Drag the pin, or click elsewhere, to move it.`
          : "Or click the map to drop a pin."}
      </Text>
      {point && (
        <Field
          label="Name"
          description="How the place is shown. Change it to something more specific if you like."
        >
          {(props) => (
            <Input
              {...props}
              value={naming ? "Finding the name…" : name}
              disabled={naming}
              maxLength={LOCATION_NAME_MAX}
              onChange={(event) => onName(event.target.value)}
            />
          )}
        </Field>
      )}
    </>
  );
}

/** Four decimals: about 11 m, finer than a pin dropped by hand. */
const round = (value: number) => Math.round(value * 10_000) / 10_000;
