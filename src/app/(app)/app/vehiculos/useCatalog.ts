"use client";

import { useEffect, useRef, useState } from "react";
import { toast } from "@/components/ui/toast";
import { VEHICLE_TYPE_LABEL } from "@/lib/customer-display";
import { isVehicleType, type VehicleType } from "@/lib/customers";
import {
  fold,
  type CatalogEntry,
  type FormCatalog,
  type TypeMakes,
  type TypeModels,
} from "@/lib/vehicle-form";
import { makesAction, modelsAction } from "./actions";

// The form's make and model lists (F2-G3, docs/f2.md "The catalog"): a type fetches its makes, a make its models of that type.

const same = (typed: string, entry: CatalogEntry | null | undefined) =>
  !!entry && !!fold(typed) && fold(typed) === fold(entry.name);

// What a type change left to check once the new type's lists arrive.
type Check = {
  type: VehicleType;
  make: string;
  model: string;
  modelListed: boolean;
  at: number;
};

export function useCatalog({
  shopId,
  catalog,
  type,
  make,
  model,
  setMake,
  setModel,
}: {
  shopId: string;
  catalog: FormCatalog;
  type: string;
  make: string;
  model: string;
  setMake: (v: string) => void;
  setModel: (v: string) => void;
}) {
  const kind = isVehicleType(type) ? type : null;
  const [makes, setMakes] = useState<TypeMakes | null>(catalog.makes);
  const [models, setModels] = useState<TypeModels | null>(catalog.models);
  const [check, setCheck] = useState<Check | null>(null);

  const shown = makes && makes.type === kind ? makes : null;
  const saved = catalog.saved?.type === kind ? catalog.saved : null;
  const listedMake = shown?.makes.find((m) => same(make, m)) ?? null;
  // A saved make or model the type no longer has: kept, and marked, while neither changes (resolveCatalog).
  const keptMake = !listedMake && same(make, saved?.make) ? saved!.make : null;
  const known = listedMake ?? keptMake;
  const list =
    known && models?.makeId === known.id && models.type === kind
      ? models.list
      : null;
  const listedModel = list?.find((m) => same(model, m)) ?? null;
  const keptModel =
    !listedModel &&
    known &&
    saved?.make?.id === known.id &&
    same(model, saved.model)
      ? saved.model
      : null;

  // Each answer lands only while it is still the one asked for.
  useEffect(() => {
    if (!kind || makes?.type === kind) return;
    const form = new FormData();
    form.set("shopId", shopId);
    form.set("type", kind);
    let current = true;
    makesAction(form)
      .then((answer) => {
        if (current && answer.ok) setMakes(answer.data);
      })
      .catch(() => {});
    return () => {
      current = false;
    };
  }, [kind, makes?.type, shopId]);

  const makeId = known?.id ?? null;
  const loadedFor = models ? `${models.makeId}:${models.type}` : null;
  useEffect(() => {
    if (!makeId || !kind || loadedFor === `${makeId}:${kind}`) return;
    const form = new FormData();
    form.set("shopId", shopId);
    form.set("makeId", makeId);
    form.set("type", kind);
    let current = true;
    modelsAction(form)
      .then((answer) => {
        if (current && answer.ok)
          setModels({ makeId, type: kind, list: answer.data });
      })
      .catch(() => {});
    return () => {
      current = false;
    };
  }, [makeId, kind, loadedFor, shopId]);

  // A type change keeps what fits and clears the rest, settled while rendering; the person's typing wins, the toast waits.
  const fits = !!(listedModel ?? keptModel);
  const [notice, setNotice] = useState<{ text: string; at: number } | null>(
    null,
  );
  if (check) {
    const label = VEHICLE_TYPE_LABEL[check.type];
    if (check.type !== kind || check.make !== make || check.model !== model)
      setCheck(null);
    else if (shown && !known) {
      setCheck(null);
      setMake("");
      setModel("");
      setNotice({
        text: `${model.trim() ? "Se quitaron la marca y el modelo" : "Se quitó la marca"}: «${make}» no tiene modelos de tipo «${label}».`,
        at: check.at,
      });
    } else if (shown && !check.modelListed) setCheck(null);
    else if (shown && list) {
      setCheck(null);
      if (!fits) {
        setModel("");
        setNotice({
          text: `Se quitó el modelo: «${model}» no es de tipo «${label}».`,
          at: check.at,
        });
      }
    }
  }
  // Once per type change: a page shown again runs its effects again (docs/design-system.md, "Messages").
  const told = useRef<number | null>(null);
  useEffect(() => {
    if (!notice || told.current === notice.at) return;
    told.current = notice.at;
    toast.info(notice.text, { id: "vehiculo-tipo" });
  }, [notice]);

  // Only a catalog make is checked: «Otra» stays, whatever the type; a check still waiting on its lists goes on to the next type.
  const onType = (next: string) => {
    const waiting = check?.make === make && check.model === model;
    setCheck(
      !isVehicleType(next) || next === kind
        ? null
        : waiting
          ? { ...check, type: next, at: Date.now() }
          : known
            ? { type: next, make, model, modelListed: fits, at: Date.now() }
            : null,
    );
  };

  return {
    kind,
    makes: shown?.makes ?? [],
    lead: shown?.lead ?? 0,
    known,
    models: list ?? [],
    knownModel: fits,
    makesReady: !!shown,
    modelsReady: !!list,
    // Marked once its list says so: the saved one the type does not have.
    misfitMake: !!keptMake && !!shown,
    misfitModel: !!keptModel && !!list,
    onType,
  };
}
