import { brand } from "@/lib/brand";

// What every shop tells its customers about their data (docs/f2.md, R14, F2-K): one template with each shop's name and phone; the shop does not write it.

/** A change to the text is a new version, and the database's check lists each (`receptions_notice_version`). For the lawyer before the first pilot (docs/later.md). */
export const NOTICE = { version: "1.2", date: "1 de enero de 2027" };

export function customerNotice(shop: { name: string; phone: string }): {
  title: string;
  lines: string[];
}[] {
  const { name, phone } = shop;
  return [
    {
      title: "Quién es responsable de sus datos",
      lines: [
        `${name}, teléfono ${phone}. El taller los guarda con ${brand.name}, que los guarda por encargo del taller y no los usa para nada más.`,
      ],
    },
    {
      title: "Qué guarda el taller",
      lines: [
        "De usted: su nombre, su teléfono y, si los da, su correo, su identificación y una persona de contacto. También las notas que el taller anote.",
        "De su vehículo: la placa, el tipo, la marca, el modelo, el año, el color y otros datos del vehículo, como el VIN.",
        "De cada recepción: quién lo trajo, con su teléfono si lo da, lo que usted reportó, el kilometraje, el combustible, los daños, lo que quedó adentro y las fotos.",
        "De su orden de trabajo: en qué paso va, con el día y la hora de cada uno, quién se llevó el vehículo y, si volvió un paso o se fue sin terminar, el motivo.",
        "De su aceptación: el nombre de quien aceptó, la fecha, la hora y el texto. Si aceptó con el enlace, también el correo al que llegó el código.",
      ],
    },
    {
      title: "Para qué",
      lines: [
        "Para atender su vehículo, mostrarle lo que se anotó al recibirlo y tener un respaldo de cómo llegó y de quién se lo llevó.",
      ],
    },
    {
      title: "Quién los ve",
      lines: [
        "En la aplicación, solo las personas de este taller, según su rol. Los mecánicos no ven su teléfono, su correo ni su identificación.",
      ],
    },
    {
      title: "Dónde se guardan",
      lines: [
        "En servidores en los Estados Unidos: Supabase guarda los datos y las fotos, y Vercel hace funcionar la aplicación. Los correos con códigos los envía Resend, también en los Estados Unidos.",
      ],
    },
    {
      title: "Si abre su recepción con un enlace",
      lines: [
        "Para mostrarla, la página pide un código: le llega a su correo si usted toca «Enviarme el código».",
        // R10: SESSION_MINUTES, REMEMBER_DAYS and the cookie's name, held by its test.
        "Con el código, la recepción queda abierta en ese navegador 30 minutos, o 7 días si marca «Recordar este dispositivo». Para eso se guarda ahí una cookie (mb_enlace), y solo para eso.",
      ],
    },
    {
      title: "Cuánto tiempo",
      lines: [
        "Mientras usted sea cliente del taller. Si pasan 5 años sin una recepción suya, el taller recibe un aviso: si en 30 días no decide conservarlos un año más, se borran solos.",
        "Cuando se borran, por ese plazo o porque usted lo pide, su nombre, sus contactos, su identificación, las notas sobre usted y quién trajo el vehículo se borran de una vez. Sus vehículos, sus recepciones y sus órdenes quedan sin nombre.",
        "Mientras un vehículo suyo esté en el taller, sus datos no se borran: se espera a que lo entreguen.",
        "Lo que usted reportó, las notas de cada recepción, quién aceptó, el correo de esa aceptación, las fotos, quién se llevó el vehículo y los motivos de la orden quedan aparte, como respaldo, solo para los roles Dueño y Administración del taller, hasta que cada recepción cumple 12 meses. Después se borran también.",
      ],
    },
    {
      title: "Sus derechos",
      lines: [
        `Puede pedirle a ${name} ver sus datos, recibir una copia, corregirlos o borrarlos: llame al ${phone}.`,
        "Si no le responden, puede acudir a la Agencia de Protección de Datos de los Habitantes (PRODHAB).",
      ],
    },
  ];
}
