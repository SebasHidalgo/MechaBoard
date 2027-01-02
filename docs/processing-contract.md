# The processing contract's text

The draft of what each shop and MechaBoard agree about the shop's customers' data (`docs/f2.md`, R13; F2-K), for the lawyer before the first pilot (`docs/later.md`, F6, "Legal review of `/privacidad`"). **No screen shows it yet, and no shop has accepted it:** that comes once the lawyer approves it, with its version and who accepted it recorded.

Each clause names the rule it stands on. What the lawyer or Guillermo has to settle first is in «Before a shop accepts it», at the end.

## The text (draft 0.2, 23 de diciembre de 2026)

**Contrato de encargo de tratamiento de datos personales**

Entre `<nombre del taller>`, cédula `<cédula del taller>`, representado por `<nombre y cédula de quien firma>` («el taller»), y Guillermo Hidalgo, cédula `<cédula>`, que ofrece MechaBoard («MechaBoard»).

1. **Qué cubre.** El taller usa MechaBoard para llevar los datos de sus clientes, de sus vehículos y de las recepciones, con sus fotos y sus órdenes de trabajo. El taller es el responsable de esos datos, y MechaBoard los trata solo por encargo del taller, según la Ley 8968 y su Reglamento (Decreto 37554-JP). (R13)
2. **Para qué.** MechaBoard usa esos datos solo para prestarle el servicio al taller. No los usa para nada propio, no los vende y no hace publicidad con ellos. (R13)
3. **Lo que le toca al taller.** Anotar solo lo que necesita para atender el vehículo; darle a cada cliente el aviso de privacidad que trae la aplicación y obtener su consentimiento; dar a cada persona de su equipo el rol que le corresponde; y responder las solicitudes de sus clientes. (R12, R14)
4. **Confidencialidad.** MechaBoard guarda reserva de esos datos, también después de terminado este contrato. Solo entra a ellos si el taller se lo pide para resolver un problema, o si la ley lo obliga. (R13)
5. **Seguridad.** Cada taller ve solo lo suyo, y eso lo sostiene la base de datos. Los contactos y la identificación de un cliente se ven según el rol. Las fotos están en un depósito privado. El enlace de un cliente pide un código que llega a su correo. (R9, R10, R12; `docs/tenancy.md`)
6. **Otros servicios.** Para funcionar, MechaBoard usa Supabase (base de datos y fotos), Vercel (servidor) y Resend (correos), con servidores en Estados Unidos. El taller autoriza esos tres y esa transferencia. MechaBoard no les pasa los datos a otros, y le avisa al taller antes de cambiar o agregar uno. (R13)
7. **Si algo falla.** Si MechaBoard sabe de un acceso, una pérdida o una filtración que toque los datos de los clientes del taller, le avisa a más tardar `<plazo>` después de saberlo: qué pasó, qué datos toca, qué se hizo y qué conviene hacer. (R13)
8. **Los derechos de los clientes.** El cliente los ejerce ante el taller. El Dueño puede descargar los datos de un cliente y borrarlos desde la aplicación. Si necesita ayuda, MechaBoard se la da en 5 días hábiles como máximo. (R13, R16)
9. **Al borrar a un cliente.** Lo que identifica al cliente se borra de una vez. Lo que respalda cada recepción (lo que el cliente reportó, las notas, quién aceptó, el correo de esa aceptación, las fotos, quién se llevó el vehículo y los motivos de la orden) queda solo para los roles Dueño y Administración del taller hasta que la recepción cumple 12 meses, y después se borra. Mientras un vehículo suyo esté en el taller, el cliente no se borra: primero se entrega o se anula su recepción. (R16; `docs/f3.md`, R8, R27)
10. **Cuando un cliente deja de venir.** A los 5 años sin una recepción, MechaBoard le avisa al Dueño en la pizarra. El Dueño puede conservarlo, y el aviso vuelve en un año, o borrarlo. Si no responde en 30 días, MechaBoard lo borra como en la cláusula 9. Las recepciones quedan sin el nombre del cliente. (R15)
11. **Al terminar.** El taller puede terminar este contrato cuando quiera. MechaBoard le avisa, le entrega una copia de sus datos y los borra 90 días después. (R15)
12. **Vigencia.** Rige desde que el taller lo acepta y mientras use MechaBoard. Un cambio a este texto es una versión nueva, que el taller acepta de nuevo.

## Before a shop accepts it

- **For the lawyer:** that a processing contract accepted on a screen is enough, or whether it must be signed; clause 7's term, which must leave the shop time to meet its own duty to tell its customers and PRODHAB; whether clause 6 is enough authority for the transfer to the United States; clause 9's 12 months and clause 10's periods (also in `docs/later.md`'s list).
- **Clause 11 is not built:** no shop can be closed, and no export of a whole shop exists, before F6 (`docs/later.md`, "Deleting a shop"). Until then it would be done by hand.
- **Clause 4's "only if the shop asks":** no screen gives anyone at MechaBoard a shop's data, but whoever owns the Supabase project can read its database. Support access with the owner's grant is planned (`docs/later.md`, "Support access").
- **Sentry and PostHog** are left out of clause 6 because they receive no customer data (`/privacidad`, «Errores y uso del sitio»); to confirm with the lawyer.
- **Backups:** the Supabase plan for the pilot keeps daily copies for 7 days (`docs/deploy.md` §5.12), so what is erased stays in them that long. This text, `/privacidad` and the customer's notice must say so before that plan is on (`docs/later.md`, "Moving to Supabase Pro"); today there are no copies.
