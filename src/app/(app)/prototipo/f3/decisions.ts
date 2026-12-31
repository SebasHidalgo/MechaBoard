import { BASE } from "./data";

// F3's decisions, once: the proposal and every screen of the prototype read them here. F2's are cited as F2-R12.
export type Decision = {
  id: number;
  short: string;
  title: string;
  question: string;
  answer: string[];
  why: string;
  others: { name: string; text: string }[];
  cost: { level: "bajo" | "medio" | "alto"; text: string };
  see?: { href: string; label: string }[];
  lawyer?: string;
  // One of those that matter most, and why in a line.
  key?: string;
};

export const GROUPS: { id: string; title: string; ids: number[] }[] = [
  { id: "orden", title: "La orden", ids: [1, 2, 3, 4, 5, 6, 7, 8] },
  { id: "pizarra", title: "La pizarra", ids: [9, 10, 11, 12] },
  { id: "diagnostico", title: "El diagnóstico", ids: [13, 14, 15] },
  { id: "mecanicos", title: "Los mecánicos", ids: [16, 17] },
  { id: "modo-taller", title: "El modo taller", ids: [18, 19, 20, 21] },
  {
    id: "alrededor",
    title: "Lo que cambia alrededor",
    ids: [22, 23, 24, 25, 26, 27],
  },
];

const board = { href: `${BASE}/pizarra`, label: "La pizarra" };
const order = (n: number, label: string) => ({
  href: `${BASE}/ordenes/${n}`,
  label,
});
const device = { href: `${BASE}/taller`, label: "La tableta del taller" };
const devices = { href: `${BASE}/aparatos`, label: "Ajustes, Modo taller" };

export const decisions: Decision[] = [
  {
    id: 1,
    short: "Una orden, un número",
    title: "Una orden por recepción, con el mismo número",
    question:
      "¿Cada recepción tiene una sola orden o puede tener varias? ¿La orden lleva su propio número?",
    answer: [
      "Una sola, con el mismo número: la recepción R-0142 es la orden OT-0142. Si al vehículo hay que hacerle varias cosas, son varios trabajos dentro de esa orden (R13).",
    ],
    why: "Usted ya lo había decidido en F2 (F2-R18), y al revisar el código sigue siendo lo mejor: el contador de cada taller ya no deja huecos, y por teléfono hay un solo número para el mismo vehículo.",
    others: [
      {
        name: "Varias órdenes por recepción",
        text: "Sirve para separar mecánica y pintura, pero deja dos tarjetas y dos fechas para un mismo vehículo.",
      },
      {
        name: "Un contador propio de la orden",
        text: "La misma visita sería la 142 en un lado y la 139 en el otro.",
      },
    ],
    cost: {
      level: "alto",
      text: "Pasar de una a varias después es caro: el número ya estaría en los comprobantes, y F4 y F5 cotizan y cobran por orden.",
    },
    see: [order(142, "La orden OT-0142")],
  },
  {
    id: 2,
    short: "Nace al recibir",
    title: "La orden nace sola al recibir",
    question: "¿Quién abre la orden, y qué pasa con las recepciones de antes?",
    answer: [
      "Nadie la abre: nace en el mismo instante en que se recibe el vehículo, en «Recibido» y sin mecánico. También cuando el cliente todavía no acepta por su enlace: la tarjeta dice «Sin aceptar», y el taller puede ir revisando.",
      "Las recepciones que ya existen reciben su orden el día que se publique F3, menos las anuladas y las de un cliente borrado. Según los documentos, en producción todavía no hay datos de talleres: usted entregaría las suyas de prueba con un toque.",
    ],
    why: "Un vehículo que está en el taller y no sale en la pizarra es justo el que se olvida. Y si toda recepción tiene su orden, ninguna pantalla tiene que explicar por qué falta.",
    others: [
      {
        name: "Un botón «Abrir orden»",
        text: "Un paso más por vehículo, y el que se salta no aparece en la pizarra.",
      },
      {
        name: "Esperar a que el cliente acepte",
        text: "El vehículo estaría en el taller horas o días sin salir en la pizarra.",
      },
    ],
    cost: {
      level: "medio",
      text: "Quitar lo automático después es fácil. Al revés no: quedarían recepciones sin orden que alguien tendría que revisar una por una.",
    },
    see: [order(147, "Una orden sin aceptar todavía"), board],
  },
  {
    id: 3,
    short: "Los seis estados",
    title: "Seis estados, los que ya promete la página de inicio",
    question: "¿Por cuáles estados pasa una orden, y cuáles agregan F4 y F5?",
    answer: [
      "Recibido, Diagnóstico, Esperando aprobación, En reparación, Listo y Entregado. Son los que el sitio ya muestra y los que el sistema de diseño ya tiene dibujados.",
      "F4 no agrega estados: la cotización cambia cómo se sale de «Esperando aprobación». F5 tampoco: el pago cambia lo que pide «Entregar».",
    ],
    why: "Cada estado dice quién tiene la pelota: el taller, el cliente o el que viene a retirar. Con menos no se sabe a quién se espera; con más hay toques que nadie da.",
    others: [
      {
        name: "Estados que cada taller inventa",
        text: "El enlace del cliente, los filtros y el panel de F11 no sabrían qué significa cada uno.",
      },
      {
        name: "Uno más para la prueba de manejo",
        text: "En talleres de uno a cinco mecánicos la hace la misma persona que terminó: sería un toque de más en cada vehículo.",
      },
    ],
    cost: {
      level: "medio",
      text: "Agregar uno después toca la base de datos, la pizarra, el enlace y los historiales. Quitar uno que ya se usó es peor.",
    },
    see: [board],
  },
  {
    id: 4,
    short: "Quién mueve cada uno",
    title: "Quién mueve cada estado, y cómo se devuelve",
    question: "¿Quién puede pasar la orden de un estado a otro?",
    answer: [
      "El mecánico a cargo mueve lo que hace con las manos: empezar y terminar el diagnóstico, marcar los trabajos hechos y dejarla lista. Dueño, Administración y Recepción mueven todo eso también.",
      "Lo que se habla con el cliente, que es la aprobación y la entrega, nunca lo mueve un mecánico.",
      "Devolver una orden: Dueño, Administración y Recepción, un paso a la vez y escribiendo el motivo.",
    ],
    why: "Es la misma línea que ya separa los contactos del cliente (F2-R12). El motivo al devolver evita que una tarjeta retroceda y nadie sepa por qué.",
    others: [
      {
        name: "Cualquiera mueve todo",
        text: "Más simple, pero un mecánico podría registrar una aprobación que nadie pidió.",
      },
      {
        name: "Solo la oficina mueve",
        text: "La pizarra queda atrasada desde el primer día, porque el que termina el trabajo no puede decirlo.",
      },
    ],
    cost: {
      level: "bajo",
      text: "Son permisos: se cambian sin tocar lo que ya está guardado.",
    },
    see: [order(142, "Una orden en reparación")],
  },
  {
    id: 5,
    short: "Aprobación a mano",
    title: "La aprobación del cliente, a mano hasta que llegue F4",
    question:
      "Sin cotizaciones todavía, ¿cómo pasa una orden de «Esperando aprobación» a «En reparación»?",
    answer: [
      "La oficina habla con el cliente y toca «Registrar la aprobación»: cuáles trabajos aprobó, quién lo dijo y por dónde (WhatsApp, llamada o en persona). Sin montos.",
      "Sin eso, nada entra a «En reparación». Si no aprueba ninguno, la orden pasa a «Listo» con la marca «Sin reparar», para que vengan por el vehículo.",
      "Si durante la reparación aparece algo más, se agrega como otro trabajo y la orden vuelve a «Esperando aprobación», solo por eso.",
      "Para lo que ya se sabe, como un cambio de aceite, la oficina escribe el trabajo y marca «Ya aprobó» en la misma página: la orden salta directo a «En reparación».",
    ],
    why: "Es la parada que no depende del taller, así que la pizarra tiene que mostrarla desde el primer día. Y queda escrito quién dijo que sí, que es lo que se discute al cobrar.",
    others: [
      {
        name: "Dejar esa columna para F4",
        text: "La pizarra saldría sin la parada donde se espera al cliente, y las órdenes aprobadas por teléfono no dejarían rastro.",
      },
      {
        name: "Anotar también el monto",
        text: "Un número sin detalle ni IVA es media cotización: F4 tendría que adivinar qué incluía.",
      },
    ],
    cost: {
      level: "medio",
      text: "Si F3 no lo guarda, esas aprobaciones no se pueden reconstruir después.",
    },
    see: [
      order(141, "Una orden que espera aprobación"),
      {
        href: `${BASE}/ordenes/146/diagnostico`,
        label: "Diagnóstico con «Ya aprobó»",
      },
    ],
    lawyer:
      "Si basta con anotar quién aprobó y por dónde, o si la ley pide algo más antes de reparar.",
    key: "Decide si la pizarra sirve desde F3 o hasta F4.",
  },
  {
    id: 6,
    short: "Detenida",
    title: "«Detenida» es una marca, no un estado",
    question: "¿Cómo se ve un vehículo que no avanza porque falta un repuesto?",
    answer: [
      "La orden se queda en su estado y lleva la marca «Detenida» con el motivo: falta un repuesto, falta que el cliente decida algo, u otro que se escribe. La pone y la quita quien puede trabajar en la orden.",
      "Detenida no quita «Atrasado»: si la fecha pasó, pasó.",
    ],
    why: "Puede faltar un repuesto en el diagnóstico o en la reparación. Como estado, se perdería en qué iba. F9 podrá unir esa marca con la compra del repuesto.",
    others: [
      {
        name: "Una columna «Esperando repuesto»",
        text: "Se ve mucho, pero al volver nadie sabe a cuál columna iba.",
      },
      {
        name: "Nada, solo una nota",
        text: "No se puede filtrar ni contar, y un repuesto que no llega es de lo que más atrasa.",
      },
    ],
    cost: {
      level: "bajo",
      text: "Pasar la marca a columna después es solo pantalla: el motivo y las fechas ya estarían guardados.",
    },
    see: [order(139, "Una orden detenida")],
  },
  {
    id: 7,
    short: "Entregar",
    title: "Entregar en F3, sin cobrar todavía",
    question:
      "Si el pago y la entrega son de F5, ¿cómo sale un vehículo de la pizarra?",
    answer: [
      "Con «Entregar», de la oficina: pide quién se lo lleva y guarda la fecha, la hora y quién lo entregó. La orden sale de la pizarra y queda en los historiales y en «Entregadas».",
      "Si el cliente se lo lleva antes de terminar, también se puede, desde cualquier estado y con el motivo. Dueño y Administración pueden reabrir una entrega el mismo día.",
      "Mientras una orden está abierta, ese vehículo no se puede recibir otra vez: la app dice en cuál orden está. Si vuelve otro día, es una recepción nueva.",
    ],
    why: "Sin entrega, en una semana la pizarra estaría llena de vehículos que ya se fueron. F5 le agregará el pago a ese mismo botón.",
    others: [
      {
        name: "Esperar a F5",
        text: "La pizarra no se podría usar de verdad hasta entonces.",
      },
      {
        name: "Preguntar cuánto pagó",
        text: "Es la caja de F5, y sin ella ese número no cuadra con nada.",
      },
    ],
    cost: {
      level: "alto",
      text: "Si F3 sale sin entrega, no hay forma honesta de vaciar la pizarra, y después habría que cerrar órdenes viejas sin saber cuándo salieron.",
    },
    see: [order(145, "Una orden lista"), order(140, "Otra, avisada ayer")],
    key: "Sin esto, la pizarra se llena de vehículos que ya no están.",
  },
  {
    id: 8,
    short: "Anular y borrar",
    title: "Anular la recepción o borrar al cliente con la orden abierta",
    question:
      "¿Qué le pasa a la orden si se anula su recepción o se borra a su cliente?",
    answer: [
      "Anular la recepción, que sigue siendo de Dueño y Administración, anula también la orden: sale de la pizarra y se puede leer, pero no cambia más. Una orden ya entregada no se puede anular.",
      "Un cliente con un vehículo en el taller no se puede borrar hasta entregarlo o anularlo; la app dice cuál orden es. Tampoco lo borra el aviso de los 5 años (F2-R15). Después aplica R27.",
    ],
    why: "La recepción y la orden son la misma visita: no puede haber una sin la otra. Y borrar al cliente dejaría en la pizarra un vehículo sin nadie a quien llamar.",
    others: [
      {
        name: "Anular solo la orden",
        text: "Quedaría una recepción recibida sin orden, que es lo que R2 evita.",
      },
      {
        name: "Permitir borrarlo siempre",
        text: "El vehículo queda sin nombre ni teléfono mientras está en el taller.",
      },
    ],
    cost: {
      level: "medio",
      text: "Prohibir algo que hoy se puede necesita un segundo PR. Mejor hacerlo antes de que haya talleres usándolo.",
    },
    lawyer:
      "Si un pedido de borrado puede esperar a que el vehículo salga del taller.",
    see: [order(144, "Una orden abierta")],
  },
  {
    id: 9,
    short: "Las columnas",
    title: "Las columnas, en la computadora y en el teléfono",
    question: "¿Cómo se acomoda la pizarra en cada pantalla?",
    answer: [
      "Cinco columnas: las entregadas salen. En una computadora, las cinco lado a lado; en una pantalla más angosta, de tres en tres, y en una tableta, de dos en dos.",
      "En el teléfono, una sola lista agrupada por estado. Arriba están los cinco estados con cuántas hay en cada uno: un toque baja hasta ese grupo.",
      "Dentro de cada estado va primero la que se debe antes, así que las atrasadas quedan arriba solas. Las que no tienen fecha van al final, por orden de llegada.",
    ],
    why: "En el teléfono se ve todo sin adivinar qué hay al lado, y funciona sin scripts porque esos estados son enlaces. El orden por fecha no salta mientras alguien lee.",
    others: [
      {
        name: "Un estado por pantalla, deslizando",
        text: "Esconde cuatro de cinco: hay que acordarse de ir a verlos.",
      },
      {
        name: "Columnas que se corren de lado",
        text: "En un teléfono caben una y media, y se lee mal con una mano.",
      },
    ],
    cost: { level: "bajo", text: "Es solo pantalla: no cambia nada guardado." },
    see: [board],
  },
  {
    id: 10,
    short: "Mover con botones",
    title: "Las tarjetas se mueven con botones, no arrastrando",
    question: "¿Cómo se pasa una tarjeta de una columna a otra en un teléfono?",
    answer: [
      "La tarjeta abre la orden, y ahí el primer botón dice el paso que sigue: «Empezar diagnóstico», «Registrar la aprobación», «Entregar». Sin arrastrar en F3.",
    ],
    why: "Casi todo paso pregunta algo: qué encontró, quién aprobó, quién se lo lleva. Arrastrar se salta esa pregunta, y con una mano engrasada mueve la tarjeta equivocada. Además, la norma de accesibilidad pide que siempre haya otra forma de hacerlo (WCAG 2.2, 2.5.7).",
    others: [
      {
        name: "Botones y arrastrar en la computadora",
        text: "Se puede agregar después: soltar la tarjeta abriría la misma pregunta que el botón.",
      },
      {
        name: "Solo arrastrar",
        text: "No sirve con teclado, sin scripts ni con una sola mano.",
      },
    ],
    cost: {
      level: "bajo",
      text: "Agregar arrastrar más adelante no cambia nada de lo guardado.",
    },
    see: [board, order(146, "Una orden recién recibida")],
  },
  {
    id: 11,
    short: "La tarjeta",
    title: "Qué muestra una tarjeta, y los filtros",
    question: "¿Qué se lee sin abrir la orden?",
    answer: [
      "La placa, el vehículo, lo que reportó el cliente en una línea, el mecánico a cargo, la fecha estimada y cuánto lleva en ese estado. Y sus marcas: Atrasado, Detenida, Sin aceptar, Sin reparar.",
      "El nombre del cliente no va en la tarjeta, porque la pizarra la ve cualquiera que pase. Está dentro de la orden, y la búsqueda sí lo encuentra.",
      "Filtros: buscar por placa o cliente, atrasadas, detenidas, sin asignar y por mecánico. Quedan en la dirección, así que una recarga los conserva.",
      "«Atrasado» sale cuando pasa la fecha estimada y la orden todavía no está lista. Una vez lista, en vez de la fecha dice desde cuándo espera.",
    ],
    why: "Contesta lo que se pregunta de lejos: cuál es, quién lo tiene, para cuándo y qué lo frena.",
    others: [
      {
        name: "El nombre del cliente en la tarjeta",
        text: "Es más rápido para la oficina, pero en la tableta del taller lo leería cualquier visita.",
      },
    ],
    cost: { level: "bajo", text: "Es solo pantalla." },
    see: [board],
  },
  {
    id: 12,
    short: "Qué ve cada rol",
    title: "Qué ve cada rol, y qué ve un mecánico de lo ajeno",
    question:
      "¿Los cuatro roles ven lo mismo? ¿Un mecánico ve las órdenes de otro?",
    answer: [
      "Los cuatro ven la misma pizarra completa. Un mecánico la abre en «Mías», con «Todas» a un toque.",
      "Un mecánico puede leer cualquier orden, pero solo escribe en las suyas. Si una no tiene mecánico, puede tomarla con «Tomar esta orden».",
      "Sigue sin ver teléfonos, correos ni identificaciones de clientes (F2-R12).",
    ],
    why: "En un taller pequeño todos se cubren: si alguien falta, otro tiene que poder leer en qué iba. Escribir solo en lo propio mantiene claro quién responde.",
    others: [
      {
        name: "Que solo vea las suyas",
        text: "No sabría qué sigue ni podría cubrir a un compañero.",
      },
      {
        name: "Que escriba en todas",
        text: "La orden deja de tener un responsable.",
      },
    ],
    cost: {
      level: "bajo",
      text: "Abrir más es fácil. Cerrar algo que los mecánicos ya usan cuesta más con ellos que en el código.",
    },
    see: [board, order(141, "Una orden de otro mecánico")],
  },
  {
    id: 13,
    short: "Por trabajos",
    title: "El diagnóstico se escribe por trabajos",
    question: "¿Qué guarda el diagnóstico?",
    answer: [
      "Una lista de trabajos, hasta 20. Cada uno dice qué encontró, qué hay que hacer, los repuestos (cantidad y nombre, sin precio ni catálogo), qué tan urgente es (Urgente, Pronto o Puede esperar) y hasta 4 fotos.",
      "Aparte, una nota interna para el taller, que el cliente nunca ve.",
      "Terminarlo pide al menos un trabajo, o marcar «No se encontró nada que reparar», y la fecha estimada (R15).",
    ],
    why: "F4 cotiza por trabajo, el cliente aprueba por trabajo, F9 descuenta los repuestos por trabajo y F10 paga comisiones por trabajo. Las tres urgencias son las que el sitio ya muestra en su cotización.",
    others: [
      {
        name: "Un solo cuadro de texto",
        text: "Es más rápido hoy, pero F4 obligaría a escribir todo de nuevo por partes.",
      },
      {
        name: "Una lista fija de revisión",
        text: "Sirve en agencias. En un taller pequeño son 30 casillas para un ruido en la suspensión.",
      },
    ],
    cost: {
      level: "alto",
      text: "Un texto suelto no se puede partir en trabajos después: los diagnósticos viejos quedarían fuera de cotizaciones, inventario y comisiones.",
    },
    see: [
      {
        href: `${BASE}/ordenes/144/diagnostico`,
        label: "Escribir un diagnóstico",
      },
      order(142, "Un diagnóstico terminado"),
    ],
    key: "F4, F9 y F10 se construyen encima de esto.",
  },
  {
    id: 14,
    short: "Quién y correcciones",
    title: "Quién escribe el diagnóstico, y cómo se corrige",
    question: "¿Quién lo escribe, y qué pasa si había un error?",
    answer: [
      "Lo escribe el mecánico a cargo, o Dueño, Administración y Recepción cuando él lo dicta. Queda quién lo escribió.",
      "Mientras está en «Diagnóstico» se cambia libremente. Al terminarlo, cada cambio es una corrección con el antes y el después, como en la recepción: el mecánico a cargo y Recepción, el mismo día; Dueño y Administración, cualquier día hasta la entrega.",
      "Lo que el cliente ya aprobó no se corrige: se agrega otro trabajo y se le pregunta.",
      "Si dos personas escriben a la vez, sale la misma comparación de la recepción: lo de la otra persona y lo suyo, lado a lado.",
    ],
    why: "Son las reglas que su gente ya aprendió en F2, y lo aprobado queda como el cliente lo oyó.",
    others: [
      {
        name: "Solo el mecánico",
        text: "El que prefiera dictar tendría que prestarle su PIN a la oficina.",
      },
      {
        name: "Corregir sin dejar rastro",
        text: "En un reclamo no se sabría qué decía cuando el cliente aprobó.",
      },
    ],
    cost: {
      level: "medio",
      text: "El rastro que no se guardó desde el principio no se puede inventar después.",
    },
    see: [order(142, "La orden OT-0142")],
  },
  {
    id: 15,
    short: "Fecha estimada",
    title: "La fecha estimada sale del diagnóstico",
    question:
      "¿Quién pone la fecha, cuándo, y qué pasa con las que ya están puestas?",
    answer: [
      "Terminar el diagnóstico pide la fecha y la hora: la pone quien lo termina, también un mecánico. El cliente la ve en su enlace en ese momento.",
      "Después la cambian Dueño, Administración y Recepción desde la orden. Al registrar la aprobación, la app muestra la fecha y pregunta si sigue igual, porque el cliente pudo tardar dos días en contestar.",
      "En la página de la recepción ya no se pone: se lee, con un enlace a la orden. Las fechas que ya existen se quedan como están, con su historial, y el cliente las sigue viendo igual.",
    ],
    why: "La promete quien ya vio el vehículo. Y como es obligatoria, ninguna orden diagnosticada queda sin fecha ni fuera de «Atrasado».",
    others: [
      {
        name: "Que el mecánico la proponga y la oficina la confirme",
        text: "Más control, pero otra espera: cada orden tendría una fecha que nadie ha confirmado.",
      },
      {
        name: "Dejarla opcional",
        text: "Es lo de hoy. Las órdenes sin fecha nunca salen atrasadas.",
      },
    ],
    cost: {
      level: "medio",
      text: "Los datos no se mueven: la fecha y su historial siguen donde F2 los dejó. Lo caro es la costumbre del taller, y necesita un segundo PR para que la base de datos ya no acepte una fecha antes del diagnóstico.",
    },
    see: [
      {
        href: `${BASE}/ordenes/144/diagnostico`,
        label: "La fecha en el diagnóstico",
      },
      order(141, "La fecha al aprobar"),
    ],
    key: "Un mecánico pasa a prometerle una fecha al cliente.",
  },
  {
    id: 16,
    short: "Uno a cargo",
    title: "Un mecánico a cargo por orden",
    question: "¿Una orden tiene uno o varios mecánicos? ¿Quién la asigna?",
    answer: [
      "Uno a cargo. La asignan y la reasignan Dueño, Administración y Recepción; un mecánico puede tomar una que no tenga a nadie. Se puede asignar a cualquiera del taller, porque en muchos el dueño también repara.",
      "Cada trabajo guarda quién lo marcó hecho. Si alguien sale del taller, sus órdenes abiertas quedan «Sin asignar» y la app lo avisa antes.",
      "A nadie le llega un aviso al teléfono: la orden aparece sola en la pizarra y en «Mías».",
    ],
    why: "La pregunta de todos los días es «¿quién tiene ese carro?», y tiene que tener una sola respuesta.",
    others: [
      {
        name: "Varios por orden",
        text: "Más real en trabajos grandes, pero nadie responde por la orden. Los ayudantes encajan en F10, por trabajo y con su comisión.",
      },
      {
        name: "Uno por trabajo desde ya",
        text: "Cada orden pediría tres o cuatro asignaciones.",
      },
    ],
    cost: {
      level: "bajo",
      text: "Agregar ayudantes en F10 es sumar una lista: no cambia lo que hay.",
    },
    see: [
      { href: `${BASE}/ordenes/146/asignar`, label: "Asignar un mecánico" },
    ],
  },
  {
    id: 17,
    short: "Sin correo",
    title: "Mecánicos sin correo: nombre y PIN",
    question:
      "Hoy todo el equipo entra con una invitación y un correo. ¿Y el mecánico que no usa correo?",
    answer: [
      "Que Dueño o Administración puedan agregarlo solo con su nombre, con rol Mecánico. Entra únicamente por el modo taller, con su PIN, y nunca desde otro teléfono.",
      "Cuenta como cualquier mecánico para el plan. Si después quiere entrar desde su teléfono, se le invita, y su cuenta se queda con todo lo que ya hizo.",
    ],
    why: "Es la gente para la que existe el modo taller. Si se les pide correo, varios compartirían la cuenta de uno, y el rastro y las comisiones no valdrían nada.",
    others: [
      {
        name: "Todos con correo o cuenta de Google",
        text: "Es más barato: se ahorra un prompt. Cada mecánico tendría que aceptar su invitación una vez, desde un teléfono.",
      },
    ],
    cost: {
      level: "medio",
      text: "Hoy la base de datos exige que cada persona tenga su cuenta, y esa regla hay que abrirla con cuidado. Se puede hacer después si todo F3 apunta a la persona y no a su cuenta; el plan lo deja así.",
    },
    see: [devices],
    key: "Define quién puede usar el modo taller el primer día.",
  },
  {
    id: 18,
    short: "El aparato",
    title: "Qué aparato es del taller, y quién lo enciende y lo apaga",
    question: "¿Cómo se vuelve «del taller» una tableta o un teléfono?",
    answer: [
      "Dueño o Administración entra en ese aparato con su cuenta, va a Ajustes, Modo taller, le pone un nombre y toca «Encender en este aparato». En ese momento su sesión se cierra ahí: solo queda la pizarra.",
      "En Ajustes se ven los aparatos encendidos, hasta 5, con su último uso. «Apagar» lo corta al instante desde cualquier lado. Uno que nadie usa en 30 días se apaga solo.",
    ],
    why: "No agrega códigos ni vínculos nuevos que alguien pueda robar: usa el inicio de sesión que ya existe. Y cerrar la sesión del dueño evita dejar su cuenta abierta en una mesa.",
    others: [
      {
        name: "Vincularlo con un código desde el teléfono del dueño",
        text: "Es cómodo, como un televisor, pero es otra puerta que cuidar: alguien podría pedirle ese código por teléfono.",
      },
      {
        name: "Una cuenta compartida para la tableta",
        text: "Gasta un correo, no se apaga a distancia y no dice quién hizo qué.",
      },
    ],
    cost: {
      level: "bajo",
      text: "El aparato queda igual por dentro: el vínculo por código se puede sumar después.",
    },
    see: [devices, device],
  },
  {
    id: 19,
    short: "El PIN",
    title: "El PIN: 4 números, que nadie puede leer",
    question: "¿De cuántos números es, cómo se guarda y qué pasa al fallar?",
    answer: [
      "4 números. Solo sirve en un aparato encendido de su taller: en cualquier otro lado no abre nada.",
      "El primero lo da Dueño o Administración, sirve una vez y dura 24 horas; al entrar, el mecánico escoge el suyo. No se aceptan los obvios, como 1111 o 1234.",
      "Se guarda sellado con un secreto del servidor, como los códigos del enlace: nadie lo puede ver, ni usted. Si se olvida, se da uno nuevo.",
      "A los 5 intentos fallidos, esa persona espera 15 minutos. A la tercera vez en un día, queda bloqueada hasta que Dueño o Administración le dé otro. El aparato entero también tiene su límite: 20 fallos en una hora.",
    ],
    why: "Se escribe muchas veces al día, con las manos sucias. Lo que protege es el aparato, que hay que tener en la mano, y el bloqueo; dos números más no cambian que alguien lo vea por encima del hombro.",
    others: [
      {
        name: "6 números",
        text: "Es más difícil de adivinar, y también de escribir con guantes. Y un PIN largo termina apuntado en la pared.",
      },
      {
        name: "Sin PIN, solo tocar el nombre",
        text: "Cualquiera escribiría como cualquiera.",
      },
    ],
    cost: {
      level: "bajo",
      text: "Pasar de 4 a 6 después es pedirles a todos uno nuevo.",
    },
    see: [
      { href: `${BASE}/taller/entrar/tono`, label: "Escribir el PIN" },
      devices,
    ],
    key: "Es lo único que protege un aparato que cualquiera puede tocar.",
  },
  {
    id: 20,
    short: "La sesión",
    title: "Cuánto dura adentro, y cómo se cambia de mecánico",
    question: "¿Cuándo se cierra la sesión de un mecánico en la tableta?",
    answer: [
      "Con «Salir», o sola a los 3 minutos sin tocar la pantalla, con un aviso en los últimos 20 segundos. Vuelve a la pizarra, donde el siguiente escoge su nombre.",
      "Si estaba escribiendo, lo escrito espera 10 minutos: al volver con su PIN, sigue ahí. Otro mecánico no lo ve.",
    ],
    why: "La tableta queda en una mesa. Con más tiempo, el siguiente escribiría con el nombre del anterior; con menos, se cierra mientras busca una herramienta.",
    others: [
      {
        name: "Pedir el PIN en cada acción",
        text: "Es lo más seguro para el rastro, pero en un diagnóstico serían cinco o seis veces.",
      },
      {
        name: "Que dure todo el día",
        text: "El rastro diría siempre el nombre del que llegó primero.",
      },
    ],
    cost: { level: "bajo", text: "Es un número: se cambia en un minuto." },
    see: [device],
  },
  {
    id: 21,
    short: "Qué puede y el rastro",
    title: "Qué se puede en el modo taller, qué nunca, y el rastro",
    question: "¿Hasta dónde llega un mecánico desde ese aparato?",
    answer: [
      "Sin PIN: solo la pizarra, sin nombres de clientes ni fotos.",
      "Con PIN: sus órdenes, leer las demás, tomar una sin mecánico, escribir el diagnóstico con sus fotos y su fecha, marcar trabajos hechos, detenerla y dejarla lista.",
      "Nunca: contactos de clientes, registrar una aprobación, cambiar una fecha ya puesta, entregar, anular, asignar a otros, el equipo ni los ajustes. Tampoco con el PIN del dueño: en ese aparato, todos son mecánicos.",
      "Cada cosa dice quién la hizo, cuándo y desde cuál aparato, en el historial de la orden. Encender, apagar, dar un PIN y cada bloqueo van al Historial de Equipo. El nombre queda escrito aunque la persona salga del taller.",
    ],
    why: "Un PIN de 4 números no puede abrir lo mismo que una cuenta. Y hoy, cuando alguien sale del taller, los historiales pierden su nombre: en una orden eso borraría quién hizo el trabajo.",
    others: [
      {
        name: "Que el PIN del dueño abra todo",
        text: "Cómodo, pero 4 números en una mesa abrirían los contactos de todos los clientes.",
      },
    ],
    cost: {
      level: "medio",
      text: "Dar más después es sencillo. Si se da de más y alguien lo usa mal, los datos ya salieron.",
    },
    lawyer:
      "Guardar el nombre de quien hizo un trabajo después de que deja el taller.",
    see: [device, order(142, "Un historial con la tableta")],
  },
  {
    id: 22,
    short: "El tiempo",
    title: "El tiempo: cuándo cambió, sin cronómetro",
    question: "¿F3 mide cuánto trabaja cada mecánico, o se deja para F10?",
    answer: [
      "F3 guarda solo lo que ya pasa: a qué hora entró a cada estado, a qué hora se marcó hecho cada trabajo y quién lo marcó. Con eso se sabe cuántos días estuvo el vehículo y en qué parada se fue el tiempo.",
      "Sin botones de «Empezar» y «Parar». Las horas por mecánico se deciden en F10, junto con las comisiones.",
    ],
    why: "Un cronómetro que se olvida apagar da datos falsos, y sobre esos datos se pagaría. Las horas de estado salen solas y no mienten.",
    others: [
      {
        name: "Cronómetro por trabajo desde F3",
        text: "F10 tendría historia desde el primer día, pero son dos toques más por trabajo, antes de saber si las comisiones los van a usar.",
      },
    ],
    cost: {
      level: "bajo",
      text: "Si F10 paga por hora, empezaría sin historia. Si paga por trabajo, ya la tiene.",
    },
    lawyer:
      "Si medir el tiempo de cada empleado pide avisarle antes. Solo hace falta si se escoge el cronómetro.",
    see: [order(145, "El recorrido de una orden")],
  },
  {
    id: 23,
    short: "Enlace del cliente",
    title: "Lo que ve el cliente en su enlace",
    question: "¿Qué ve el cliente del avance, detrás del mismo código?",
    answer: [
      "En la misma página del comprobante, arriba: en qué va su vehículo, con palabras para él («Lo estamos revisando», «Esperamos su respuesta», «Listo para retirar»), desde cuándo, y la fecha estimada. Si está detenida por un repuesto, también lo dice; al detenerla, la app le avisa al taller que el cliente lo verá.",
      "No ve los trabajos, los repuestos, la nota interna ni quién es el mecánico. Los trabajos llegan en F4, con su precio.",
      "El enlace vive mientras la orden esté abierta y 7 días después de entregar. Hoy vence a los 30 días aunque el vehículo siga en el taller.",
    ],
    why: "Contesta «¿ya está?» sin una llamada, que es la promesa del producto. Una lista de fallas sin precio haría lo contrario: más llamadas.",
    others: [
      {
        name: "Mostrar ya los trabajos",
        text: "El cliente vería «discos rayados» antes de que nadie se lo explique.",
      },
      {
        name: "No cambiar nada hasta F4",
        text: "El cliente seguiría llamando, con la respuesta ya en la pizarra.",
      },
    ],
    cost: {
      level: "bajo",
      text: "Mostrar más después es agregar. Quitar algo que el cliente ya vio no se puede.",
    },
    see: [{ href: `${BASE}/enlace`, label: "El enlace del cliente" }],
  },
  {
    id: 24,
    short: "Aviso de listo",
    title: "Avisar que está listo, con un toque",
    question: "¿Quién le avisa al cliente antes de que F8 lo haga solo?",
    answer: [
      "En una orden lista, la oficina tiene «Avisar por WhatsApp»: abre el chat con el mensaje ya escrito y el enlace, y la persona lo envía. La orden guarda «Preparó el aviso», nunca «Avisado», porque la app no sabe si se envió.",
    ],
    why: "El sitio ya promete que un toque prepara el aviso, y es el mismo camino que F2 usa para mandar el comprobante.",
    others: [
      {
        name: "Esperar a F8",
        text: "El vehículo quedaría listo y nadie lo recordaría.",
      },
      {
        name: "Mandarlo por correo solo",
        text: "El taller ya habla con sus clientes por WhatsApp, y un correo que nadie abre da una falsa tranquilidad.",
      },
    ],
    cost: { level: "bajo", text: "F8 cambia ese botón por un envío real." },
    see: [order(145, "Una orden lista")],
  },
  {
    id: 25,
    short: "Inicio e historiales",
    title: "Inicio pasa a ser la pizarra, y los historiales cuentan la orden",
    question: "¿Qué cambia en Inicio y en los historiales?",
    answer: [
      "La primera sección se llama «Pizarra», en la misma dirección de hoy, y abre con la pizarra real. Debajo quedan las listas que ya existen: clientes por vencer, las que esperan aceptación y los borradores. Los datos del taller se van a Ajustes, donde ya están.",
      "En la página del vehículo, arriba, «En el taller ahora» con su orden. En su historial y en el del cliente, cada visita dice en qué quedó: los trabajos hechos, quién los hizo y cuándo se entregó.",
      "Cada orden tiene su propio historial. Equipo solo recibe lo que es del equipo: aparatos, PIN y órdenes sin asignar por una salida.",
    ],
    why: "La pizarra va a ser la pantalla que más se abra. Hoy un mecánico entra a Inicio y no tiene nada que abrir ahí.",
    others: [
      {
        name: "Inicio aparte y Pizarra como otra sección",
        text: "Cinco secciones en la barra del teléfono, e Inicio quedaría como una página de paso.",
      },
    ],
    cost: {
      level: "bajo",
      text: "Es solo pantalla: las direcciones no cambian.",
    },
    see: [board],
  },
  {
    id: 26,
    short: "Página de la persona",
    title: "La página de cada persona del equipo",
    question: "F2 dejó para F3 una página por persona. ¿Se hace, y con qué?",
    answer: [
      "Sí, pequeña: su rol y sus contactos como hoy en Equipo, las órdenes que tiene ahora, las que terminó en los últimos 30 días, su PIN (si tiene, sin mostrarlo) y sus líneas del Historial. Los nombres de los historiales llevan ahí.",
      "La ven Dueño y Administración; cada quien ve la suya.",
    ],
    why: "Es donde se responde «¿con qué está Memo?» y donde F10 pondrá las comisiones.",
    others: [
      {
        name: "Dejarla para F10",
        text: "El filtro por mecánico de la pizarra ya contesta la mitad. Ahorra medio prompt.",
      },
    ],
    cost: { level: "bajo", text: "Se puede agregar en cualquier momento." },
    see: [board],
  },
  {
    id: 27,
    short: "Borrado y conservación",
    title: "Lo que se guarda de una orden, y por cuánto tiempo",
    question: "¿Cómo siguen las órdenes las reglas F2-R15 y F2-R16?",
    answer: [
      "Una orden nunca se borra, como su recepción. Los 5 años del cliente se cuentan desde su última visita: la fecha de entrega, si la hay. Una orden abierta lo conserva.",
      "Al borrar a un cliente, quedan el número, el vehículo, los estados con sus horas, quién trabajó y la fecha. Lo escrito (qué encontró, qué se hizo, la nota, quién aprobó, quién se lo llevó, los motivos) y las fotos se apartan para Dueño y Administración hasta 12 meses después de recibido, y ese día se borran.",
      "Las fotos del diagnóstico siguen la regla de las otras: viven lo que viva el cliente.",
    ],
    why: "Es la misma regla de F2 aplicada a los textos nuevos, así que el aviso al cliente se explica igual.",
    others: [
      {
        name: "Conservar los trabajos con el vehículo",
        text: "«Se cambió la bobina» no es dato de una persona, y le sirve al dueño siguiente. Pero la gente escribe nombres en esos cuadros, y la app no puede distinguirlo.",
      },
    ],
    cost: {
      level: "alto",
      text: "Si una copia se queda por fuera del borrado, el aviso de privacidad deja de ser cierto. Por eso el plan lo construye junto con las fotos, no al final.",
    },
    lawyer:
      "Los mismos 12 meses para los textos y las fotos de la orden, y si los trabajos hechos podrían quedarse con el vehículo.",
    see: [order(140, "Lo que guarda una orden")],
  },
];

export const decision = (id: number) => decisions.find((d) => d.id === id)!;
