// The page's lead by the kind chosen in its form, through CSS alone (the page's group): before the scripts too.
export function KindLead() {
  return (
    <>
      <span className="group-has-[[name=kind][value=company]:checked]/page:hidden">
        Solo el nombre y el teléfono son obligatorios.
      </span>
      <span className="hidden group-has-[[name=kind][value=company]:checked]/page:inline">
        Obligatorios: la razón social, la cédula jurídica y el teléfono.
      </span>
    </>
  );
}
