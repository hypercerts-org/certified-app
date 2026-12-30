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
import { Location, Pencil, X } from "@hypercerts-org/ui-react/icons";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useId, useRef, useState } from "react";
import { LocationMap } from "@/components/maps/location-map";
import { useSettled } from "@/hooks/use-settled";
import { isKept } from "@/lib/forms/kept";
import {
  LOCATION_NAME_MAX,
  type LocationChoice,
  type LocationDraft,
  type Point,
} from "@/lib/forms/location-choice";
import {
  getPlaceNameQueryOptions,
  getPlaceSearchQueryOptions,
  type PlaceHit,
} from "@/lib/query-keys";
import type { SavedPlace } from "@/server/hypercerts/queries";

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
  value: LocationDraft;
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
            <Location size={16} aria-hidden />
            <span dir="auto">{isKept(value) ? value.kept.name : value.name}</span>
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
          <Location size={16} aria-hidden />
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

export function LocationPicker({
  saved,
  initial,
  onClose,
  onPick,
}: {
  saved: SavedPlace[];
  initial: LocationDraft;
  onClose: () => void;
  onPick: (choice: LocationChoice) => void;
}) {
  const formId = useId();
  const current = isKept(initial) ? { kind: "saved" as const, uri: initial.kept.uri } : initial;
  const [mode, setMode] = useState<"saved" | "new">(
    saved.length > 0 && current?.kind !== "new" ? "saved" : "new",
  );
  const [savedUri, setSavedUri] = useState<string>(current?.kind === "saved" ? current.uri : "");
  const [point, setPoint] = useState<Point | null>(current?.kind === "new" ? current.point : null);
  const [name, setName] = useState(current?.kind === "new" ? current.name : "");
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
        method="post"
        className="location-picker"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          event.stopPropagation();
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
  const queryClient = useQueryClient();
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [naming, setNaming] = useState(false);
  const dropSeqRef = useRef(0);

  const settled = useSettled(query.trim(), SEARCH_PAUSE);
  const canSearch = settled.length >= 3;
  const search = useQuery(getPlaceSearchQueryOptions(settled, canSearch));
  const hits = canSearch ? (search.data ?? []) : [];
  const problem =
    canSearch && search.isError
      ? "Places can't be searched right now. Click the map instead."
      : null;

  const choose = (hit: PlaceHit) => {
    dropSeqRef.current += 1;
    setNaming(false);
    onPoint({ lat: hit.lat, lng: hit.lng });
    onName(hit.name.slice(0, LOCATION_NAME_MAX));
    setQuery(hit.name);
    setOpen(false);
  };

  // A dropped pin is named after what is there; rapid clicks supersede stale lookups.
  const drop = async (at: Point) => {
    const seq = ++dropSeqRef.current;
    const next = { lat: roundCoordinate(at.lat), lng: roundCoordinate(at.lng) };
    onPoint(next);
    setNaming(true);
    try {
      const resolved = await queryClient.fetchQuery(getPlaceNameQueryOptions(next.lat, next.lng));
      if (dropSeqRef.current === seq) {
        onName((resolved ?? `${next.lat}, ${next.lng}`).slice(0, LOCATION_NAME_MAX));
      }
    } catch {
      if (dropSeqRef.current === seq) {
        onName(`${next.lat}, ${next.lng}`.slice(0, LOCATION_NAME_MAX));
      }
    } finally {
      if (dropSeqRef.current === seq) {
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
const roundCoordinate = (value: number) => Math.round(value * 10_000) / 10_000;
