import "server-only";
import { z } from "zod";
import type { Prisma } from "@/generated/prisma/client";
import { vehicleLine } from "@/lib/customer-display";

// A vehicle and its customer as a reception shows them, and its order (docs/f3.md).

export const vehicleSelect = {
  id: true,
  plate: true,
  noPlate: true,
  type: true,
  make: { select: { name: true } },
  makeOther: true,
  model: { select: { name: true } },
  modelOther: true,
  year: true,
  color: true,
  customer: { select: { id: true, name: true, kind: true, erasedAt: true } },
} as const;
export type VehicleRow = Prisma.VehicleGetPayload<{
  select: typeof vehicleSelect;
}>;

export const lineOf = (v: VehicleRow) =>
  vehicleLine({
    make: v.make?.name ?? v.makeOther,
    model: v.model?.name ?? v.modelOther,
    year: v.year,
    color: v.color,
    type: v.type,
  });

const snapshotShape = z.object({
  name: z.string(),
  kind: z.enum(["person", "company"]),
});
/** The customer as received; an erased one's copy is empty (R16): no name. */
export const ownerAsReceived = (copy: unknown) => {
  const read = snapshotShape.safeParse(copy);
  return read.success
    ? { name: read.data.name as string | null, kind: read.data.kind }
    : { name: null, kind: "person" as const };
};
