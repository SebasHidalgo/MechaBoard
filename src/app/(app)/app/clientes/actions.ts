"use server";

import { redirect } from "next/navigation";
import { after } from "next/server";
import { z } from "zod";
import {
  customerFieldErrors,
  NO_NAME,
  NOT_THE_NAME,
  RENAMED,
} from "@/lib/customer-form";
import { ID_TYPES, LIMITS, sameName } from "@/lib/customers";
import { flashOf, type FlashCode } from "@/lib/flash";
import { plateKey } from "@/lib/normalize";
import {
  ownerChangeHref,
  ownerReturn,
  receptionVehicleHref,
} from "@/lib/reception";
import { orderNumber } from "@/lib/orders";
import { Refusal, shopAction } from "@/server/actions/build";
import { logUnexpected } from "@/server/log";
import {
  customerById,
  emailTwin,
  eraseCustomer,
  liveRepeat,
} from "@/server/modules/customers/customers";
import {
  CustomerErasedError,
  NotFoundError,
  OtherNameError,
  VehicleInShopError,
} from "@/server/modules/customers/errors";
import { keepCustomer } from "@/server/modules/customers/retention";
import { drainPhotoDeletions } from "@/server/modules/receptions/photos";
import { saveCustomerForm } from "@/server/modules/customers/form";
import { assertCan } from "@/shared/permissions";
import { customerList } from "@/server/modules/customers/list";
import {
  foundOf,
  overIn,
  ownerFrom,
  type Found,
  type Owner,
} from "../vehiculos/owner";

// New and edit customer (F2-D): the module checks the fields; a refusal says each at its field, before the scripts too.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const sent = z.record(z.string(), z.string());

// The plate reception's search did not find (F2-F), when the form came from there.
function receivePlate(form: FormData | Record<string, string>) {
  const sent = String(
    (form instanceof FormData ? form.get("recibir") : form.recibir) ?? "",
  );
  return sent ? (plateKey(sent) ?? plateKey(sent, true)) : null;
}

// «Cambiar dueño»'s vehicle, when the new customer is its new owner (F2-F2).
function ownerFor(form: FormData | Record<string, string>) {
  const get = (k: string) =>
    String((form instanceof FormData ? form.get(k) : form[k]) ?? "");
  const vehicle = get("paraVehiculo");
  return UUID.test(vehicle)
    ? { vehicle, volver: ownerReturn(get("volver")), over: overIn(get("de")) }
    : null;
}

// A new owner's form sits in its vehicle's page (F2-F2): a refusal before the scripts comes back there, open.
function formPage(form: FormData) {
  const id = String(form.get("customerId") ?? "");
  const plate = receivePlate(form);
  const owner = ownerFor(form);
  if (!form.has("customerId") && plate)
    return receptionVehicleHref(plate, null, { nuevo: "1" });
  if (!form.has("customerId") && owner)
    return ownerChangeHref(owner.vehicle, owner.volver, {
      nuevo: "1",
      ...(owner.over && { de: owner.over }),
    });
  if (!form.has("customerId")) return "/app/clientes/nuevo";
  return UUID.test(id) ? `/app/clientes/${id}/editar` : null;
}

// Where a new customer lands: chosen as the owner in the page it came from, or on their own page.
function savedPage(form: Record<string, string>, id: string, done: FlashCode) {
  const plate = receivePlate(form);
  const owner = ownerFor(form);
  if (plate) return `${receptionVehicleHref(plate, id)}&aviso=${done}`;
  if (owner)
    return ownerChangeHref(owner.vehicle, owner.volver, {
      dueno: id,
      ...(owner.over && { de: owner.over }),
      aviso: done,
    });
  return `/app/clientes/${id}?aviso=${done}`;
}
const gone = (refusal: Refusal | null) =>
  refusal?.options.reason === "cliente.no-esta"
    ? "/app/clientes?aviso=cliente-no-esta"
    : undefined;

async function save(
  form: Record<string, string>,
  ctx: Parameters<typeof saveCustomerForm>[0],
  customerId: string | null,
  done: FlashCode,
): Promise<Owner | undefined> {
  const answer = await saveCustomerForm(ctx, customerId, form);
  // In place (F2-F2): the vehicle's form stays open and takes the new customer as its owner.
  if (answer.ok && !customerId && form.enSitio === "1") {
    const c = await customerById(ctx, answer.id);
    if (c) return ownerFrom(c);
  }
  if (answer.ok)
    redirect(
      customerId
        ? `/app/clientes/${answer.id}?aviso=${done}`
        : savedPage(form, answer.id, done),
    );
  const fieldErrors = customerFieldErrors(answer.codes, answer.existing);
  throw new Refusal(Object.values(fieldErrors)[0] ?? "", {
    fieldErrors,
    reason: answer.codes.join(","),
    ...(answer.existing && { existing: answer.existing }),
  });
}

export const createCustomerAction = shopAction<typeof sent, Owner | undefined>(
  {
    schema: sent,
    once: "customer",
    page: formPage,
  },
  async (form, { ctx }) => save(form, ctx, null, "cliente-agregado"),
);

export const updateCustomerAction = shopAction<typeof sent, Owner | undefined>(
  {
    schema: sent,
    page: formPage,
    refused: gone,
    // Refused as stale, the page brings what was saved meanwhile.
    revalidate: [["/app/clientes/[id]/editar", "page"]],
  },
  async (form, { ctx }) => {
    const id = form.customerId ?? "";
    if (!UUID.test(id))
      throw new Refusal(
        customerFieldErrors(["cliente.no-esta"]).cliente ?? "",
        { reason: "cliente.no-esta" },
      );
    return save(form, ctx, id, "cliente-guardado");
  },
);

// `shown`, the name the page asked for: typed right and refused, the customer was renamed meanwhile, and the page is drawn again.
function nameRefused(typed: string, shown: string) {
  if (sameName(typed, shown))
    return new Refusal(RENAMED, {
      fieldErrors: { name: RENAMED },
      reason: "nombre.cambio",
      rowChanged: true,
      tone: "info",
    });
  const name = typed.trim() ? NOT_THE_NAME : NO_NAME;
  return new Refusal(name, { fieldErrors: { name }, reason: "nombre" });
}

// «Borrar cliente», from its own page with the name typed (R16, F2-K); the files its erasure queued go right after.
export const eraseCustomerAction = shopAction(
  {
    schema: sent,
    once: "customerErase",
    revalidate: [["/app/clientes/[id]/borrar", "page"]],
    page: (form) => {
      const id = String(form.get("customerId") ?? "");
      return UUID.test(id) ? `/app/clientes/${id}/borrar` : null;
    },
  },
  async (form, { ctx }) => {
    const id = form.customerId ?? "";
    const typed = form.name ?? "";
    let done: FlashCode = "cliente-borrado";
    try {
      await eraseCustomer(ctx, id, typed);
    } catch (e) {
      if (e instanceof NotFoundError)
        redirect("/app/clientes?aviso=cliente-no-esta");
      if (e instanceof OtherNameError)
        throw nameRefused(typed, form.shown ?? "");
      // Received since the page asked: drawn again, it names the order (docs/f3.md, R8).
      if (e instanceof VehicleInShopError)
        throw new Refusal(
          `Este cliente tiene un vehículo en el taller, en la orden ${orderNumber(e.order.number)}. Sus datos se pueden borrar cuando se entregue.`,
          { reason: "cliente.en-taller", rowChanged: true, tone: "warning" },
        );
      if (!(e instanceof CustomerErasedError)) throw e;
      done = "cliente-ya-borrado";
    }
    if (done === "cliente-borrado")
      after(() =>
        drainPhotoDeletions({ erasedIn: ctx.shopId }).catch((e: unknown) =>
          logUnexpected("photo.drop_failed", e),
        ),
      );
    redirect(`/app/clientes/${id}?aviso=${done}`);
  },
);

// «Conservar» on the board's page (R15, F2-K2): in place with the scripts; before them, that page again with the same words.
export const keepCustomerAction = shopAction(
  {
    schema: z.object({ customerId: z.uuid() }),
    revalidate: [["/app", "page"]],
    after: () => "/app?aviso=cliente-conservado",
    refused: (refusal) =>
      refusal ? "/app?aviso=cliente-ya-respondido" : undefined,
    page: "/app",
  },
  async ({ customerId }, { ctx }) => {
    if (!(await keepCustomer(ctx, customerId)))
      throw new Refusal(flashOf("cliente-ya-respondido")!.text, {
        reason: "cliente.ya-respondido",
        rowChanged: true,
        tone: "info",
      });
    return null;
  },
);

const blank = (v: unknown) => (v === "" ? undefined : v);

// A vehicle's owner search (F2-F2): R11's order, as the role may see it; no page moves, so a form beside it keeps what was typed.
export const searchOwnersAction = shopAction(
  {
    schema: z.object({
      q: z.string().max(LIMITS.name),
      buscar: z.literal("1").optional(),
    }),
  },
  async ({ q, buscar }, { ctx }): Promise<Found> =>
    q.trim()
      ? foundOf(await customerList(ctx, { query: q, byId: !!buscar }))
      : { owners: [], idLimited: false },
);

// «Usar ese cliente» in a vehicle's new owner (F2-F2): the customer found, as the owner's card shows them; none once erased.
export const ownerAction = shopAction(
  { schema: z.object({ id: z.uuid() }) },
  async ({ id }, { ctx }): Promise<Owner | null> => {
    assertCan(ctx.role, { action: "browseCustomers" });
    const c = await customerById(ctx, id);
    return c && !c.erasedAt ? ownerFrom(c) : null;
  },
);

// The form's live check (docs/forms.md, "Live checks"): who already has what was just typed, in this shop.
export const checkRepeatAction = shopAction(
  {
    schema: z.object({
      phone: z.preprocess(blank, z.string().max(40).optional()),
      idType: z.preprocess(blank, z.enum(ID_TYPES).optional()),
      idNumber: z.preprocess(blank, z.string().max(40).optional()),
      customerId: z.preprocess(blank, z.uuid().optional()),
    }),
  },
  async (input, { ctx }) =>
    liveRepeat(ctx, {
      phone: input.phone,
      idType: input.idType,
      idNumber: input.idNumber,
      except: input.customerId,
    }),
);

// The email's live check (F2-J5): who else has it; two customers may share one, so it only says so.
export const checkEmailAction = shopAction(
  {
    schema: z.object({
      email: z.string().max(1000),
      customerId: z.preprocess(blank, z.uuid().optional()),
    }),
  },
  async (input, { ctx }) => emailTwin(ctx, input.email, input.customerId),
);
