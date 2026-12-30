// A place on a page: a small map with its full name.

import { Card, Heading } from "@hypercerts-org/ui-react";
import { Location } from "@hypercerts-org/ui-react/icons";
import { LocationMap } from "@/components/maps/location-map";
import type { Place } from "@/server/hypercerts/views";

/**
 * Where an account or a project is: a small map when the place has a point,
 * then its full name. `who` names it on the pin ("SELVA, Bogotá, Colombia");
 * `imageUrl` is the pin's picture.
 */
export function LocationCard({
  place,
  who,
  imageUrl,
}: {
  place: Place;
  who: string;
  imageUrl: string | null;
}) {
  return (
    <Card variant="panel" className="overview-box rail-card">
      <Heading level={2} size="heading">
        Location
      </Heading>
      <div className="location">
        {place.point && (
          <LocationMap point={place.point} label={`${who}, ${place.short}`} imageUrl={imageUrl} />
        )}
        <p className="location-name">
          <Location size={16} aria-hidden />
          <span dir="auto">{place.name}</span>
        </p>
      </div>
    </Card>
  );
}
