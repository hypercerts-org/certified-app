"use client";

import { Button, Input } from "@hypercerts-org/ui-react";
import type { ReactNode, RefObject } from "react";
import { Minimize, Search, SlidersHorizontal, X } from "@/components/icons";

/** Filters dock icon with optional active/warning indicator dot. */
export function NetworkMobileFiltersIcon({
  active,
  warning = false,
}: {
  active: boolean;
  warning?: boolean;
}) {
  return (
    <span className="network-mobile-dock-icon-wrap">
      <SlidersHorizontal size={16} aria-hidden />
      {active && (
        <span
          className={`network-mobile-dock-dot${warning ? " network-mobile-dock-dot--warn" : ""}`}
          aria-hidden
        />
      )}
    </span>
  );
}

/** Shared frosted top HUD bar: left clearable/status pill + right Exit full screen button. */
export function NetworkMobileTopShell({
  inert,
  children,
  onExit,
}: {
  inert: boolean;
  children: ReactNode;
  onExit: () => void;
}) {
  return (
    <div className="network-mobile-top" inert={inert}>
      {children}
      <button
        type="button"
        className="network-mobile-exit frosted-hud"
        aria-label="Exit full screen"
        onClick={onExit}
      >
        <Minimize size={17} aria-hidden />
      </button>
    </div>
  );
}

/** Shared clearable active-filter/focus pill for the mobile top HUD bar. */
export function NetworkMobileClearablePill({
  mainAriaLabel,
  clearAriaLabel,
  filtersOpen,
  onOpenFilters,
  onClear,
  children,
}: {
  mainAriaLabel: string;
  clearAriaLabel: string;
  filtersOpen: boolean;
  onOpenFilters: (trigger: HTMLElement) => void;
  onClear: () => void;
  children: ReactNode;
}) {
  return (
    <div className="network-mobile-pill network-mobile-focus-pill frosted-hud">
      <button
        type="button"
        className="network-mobile-pill-main"
        onClick={(e) => onOpenFilters(e.currentTarget)}
        aria-expanded={filtersOpen}
        aria-label={mainAriaLabel}
      >
        {children}
      </button>
      <button
        type="button"
        className="network-mobile-pill-clear"
        aria-label={clearAriaLabel}
        onClick={onClear}
      >
        <X size={14} aria-hidden />
      </button>
    </div>
  );
}

export type MobilePeekCardModel = {
  ariaLabel: string;
  leading: ReactNode;
  title: string;
  badge?: ReactNode;
  meta: string;
  stats: string;
  primaryAction?: ReactNode;
};

/** Shared Apple Maps-style frosted peek card shell for `/graph` and `/map` mobile fullscreen. */
export function NetworkMobilePeekShell({
  card,
  hidden = false,
  detailsButtonRef,
  onClearSelection,
  onOpenDetails,
}: {
  card: MobilePeekCardModel;
  hidden?: boolean;
  detailsButtonRef?: RefObject<HTMLButtonElement | null>;
  onClearSelection: () => void;
  onOpenDetails: (trigger: HTMLElement) => void;
}) {
  return (
    <section
      className="network-mobile-peek frosted-hud frosted-hud--panel"
      aria-label={card.ariaLabel}
      hidden={hidden}
      inert={hidden}
    >
      <div className="network-mobile-peek-head">
        <button
          type="button"
          className="network-mobile-peek-identity"
          onClick={(e) => onOpenDetails(e.currentTarget)}
        >
          {card.leading}
          <span className="network-mobile-peek-copy">
            <span className="network-mobile-peek-name">
              <span className="network-mobile-peek-name-text">{card.title}</span>
              {card.badge}
            </span>
            <span className="network-mobile-peek-meta">{card.meta}</span>
          </span>
        </button>
        <button
          type="button"
          className="network-mobile-peek-close"
          aria-label="Clear selection"
          onClick={onClearSelection}
        >
          <X size={15} aria-hidden />
        </button>
      </div>

      <div className="network-mobile-peek-foot">
        <span className="network-mobile-peek-stats">{card.stats}</span>
        <div className="network-mobile-peek-actions">
          {card.primaryAction}
          <Button
            ref={detailsButtonRef}
            type="button"
            variant="secondary"
            size="sm"
            onClick={(e) => onOpenDetails(e.currentTarget)}
          >
            Details
          </Button>
        </div>
      </div>
    </section>
  );
}

/** Shared top-anchored frosted search sheet shell so the input stays above mobile keyboards. */
export function NetworkMobileSearchSheetShell({
  ariaLabel,
  inputRef,
  value,
  placeholder,
  inputAriaLabel,
  onChange,
  onSubmitFirst,
  onClose,
  children,
}: {
  ariaLabel: string;
  inputRef: RefObject<HTMLInputElement | null>;
  value: string;
  placeholder: string;
  inputAriaLabel: string;
  onChange: (next: string) => void;
  onSubmitFirst: () => boolean;
  onClose: () => void;
  children: ReactNode;
}) {
  return (
    <section
      className="network-mobile-sheet network-mobile-sheet--top frosted-hud frosted-hud--panel"
      aria-label={ariaLabel}
    >
      <div className="network-mobile-search-bar">
        <Search size={16} className="network-search-icon" aria-hidden />
        <Input
          ref={inputRef}
          type="search"
          enterKeyHint="search"
          value={value}
          placeholder={placeholder}
          aria-label={inputAriaLabel}
          className="network-search-input"
          onKeyDown={(e) => {
            if (e.key !== "Enter") return;
            e.preventDefault();
            if (!onSubmitFirst()) e.currentTarget.blur();
          }}
          onChange={(e) => onChange(e.target.value)}
        />
        <button
          type="button"
          className="network-mobile-sheet-close"
          aria-label="Close search"
          onClick={onClose}
        >
          <X size={16} aria-hidden />
        </button>
      </div>

      <div className="network-mobile-sheet-scroll">{children}</div>
    </section>
  );
}

/** Shared Filters sheet footer showing a compact legend + Done button. */
export function NetworkMobileLegendFooter({
  legend,
  onDone,
}: {
  legend: ReactNode;
  onDone: () => void;
}) {
  return (
    <div className="network-mobile-sheet-foot">
      {legend}
      <Button type="button" variant="primary" size="sm" onClick={onDone}>
        Done
      </Button>
    </div>
  );
}
