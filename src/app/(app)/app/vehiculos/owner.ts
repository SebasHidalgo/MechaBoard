// A vehicle's owner as the owner search shows them (F2-F2): a search's row, or the card once chosen.
export type Owner = {
  id: string;
  kind: string;
  name: string;
  // Only for the roles that see contacts (R12).
  phone: string | null;
  vehicles: { plate: string; noPlate: boolean }[];
  vehicleCount: number;
};

// A customer read by id, as the chosen owner's card shows them: no plates.
export const ownerFrom = (c: {
  id: string;
  kind: string;
  name: string | null;
  contacts: { phone: string | null } | null;
}): Owner => ({
  id: c.id,
  kind: c.kind,
  name: c.name ?? "",
  phone: c.contacts?.phone ?? null,
  vehicles: [],
  vehicleCount: 0,
});

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** The owner a choice in the address was made over (`de`, src/app/(app)/app/vehiculos/OwnerFlow.tsx); null when it does not say. */
export const overIn = (de: string) => (UUID.test(de) ? de : null);

const ownerOf = (c: Owner): Owner => ({
  id: c.id,
  kind: c.kind,
  name: c.name,
  phone: c.phone,
  vehicles: c.vehicles,
  vehicleCount: c.vehicleCount,
});

// A search's owners; idLimited when reception's identifications were past their limit, so none matched by one.
export type Found = { owners: Owner[]; idLimited: boolean };

export const foundOf = (list: {
  rows: Owner[];
  idLimited: boolean;
}): Found => ({
  owners: list.rows.map(ownerOf),
  idLimited: list.idLimited,
});

// «Cliente nuevo» for a vehicle's owner (F2-F2): what its form sends to say whose, and the flow's hands once scripts run.
export type NewOwnerOf = {
  fields: Record<string, string>;
  // Before the scripts: where «Usar ese cliente» chooses the customer found.
  chosenHref: (id: string) => string;
  onCreated: (owner: Owner) => void;
  onUse: (found: { id: string; name: string | null }) => void;
  onCancel: () => void;
};
