import type { Metadata } from "next";
import { CaretLeft } from "@phosphor-icons/react/dist/ssr";
import Link from "next/link";
import { Wordmark } from "@/components/ui/wordmark";
import { Footer } from "@/features/landing/Footer";
import { brand, waLink } from "@/lib/brand";
import { PILOT_SENT_COOKIE, PRIVACY } from "@/lib/pilot";
import { ANSWER_COOKIE } from "@/server/actions/carry";
import { CODE_COOKIE } from "@/server/auth/code-step";
import { ENROL_COOKIE } from "@/server/auth/enrolment";
import { ADMIN_COOKIE, DRAFT_COOKIE, SHOP_COOKIE } from "@/server/auth/rules";
import {
  REMEMBER_DAYS,
  SESSION_COOKIE,
  SESSION_MINUTES,
} from "@/server/modules/receptions/link-access";

export const metadata: Metadata = {
  title: "Privacidad",
  description: `Qué datos recogen el formulario de talleres piloto y la aplicación de ${brand.name}, para qué y cómo ejercer sus derechos.`,
  alternates: { canonical: "/privacidad" },
};

export default function Privacidad() {
  return (
    <>
      <header className="legal-top">
        <div className="wrap">
          <Link href="/" className="inline-flex min-h-tap items-center">
            <Wordmark className="text-[1.75rem]" />
          </Link>
          <Link href="/" className="link">
            <CaretLeft weight="bold" aria-hidden="true" />
            Volver al inicio
          </Link>
        </div>
      </header>
      <main className="legal">
        <div className="wrap">
          <h1>Aviso de privacidad</h1>
          <p className="lead">
            Qué datos recogen el formulario «Quiero ser taller piloto» y la
            aplicación, qué registran el sitio y la aplicación cuando usted los
            usa, qué guardan los talleres sobre sus clientes, para qué se usa
            todo eso y cómo puede consultarlo, corregirlo o eliminarlo, según la
            Ley 8968 de Protección de la Persona frente al Tratamiento de sus
            Datos Personales.
          </p>
          <p className="legal-version">
            Versión {PRIVACY.version} · {PRIVACY.date}
          </p>

          <h2>Quién es responsable</h2>
          <p>
            {brand.controller.name} es el responsable de sus datos. Puede
            escribirle a <a href={`mailto:${brand.email}`}>{brand.email}</a> o
            por{" "}
            <a href={waLink} rel="noopener noreferrer">
              WhatsApp al {brand.whatsapp.display}
            </a>
            .
          </p>
          <p>
            Si usted es cliente de un taller, el responsable de sus datos es ese
            taller:{" "}
            <a href="#clientes-de-los-talleres">
              vea «Los datos de los clientes de cada taller»
            </a>
            .
          </p>

          <h2>Qué datos recogemos</h2>
          <p>Del formulario de talleres piloto:</p>
          <ul>
            <li>Su nombre.</li>
            <li>El nombre de su taller.</li>
            <li>Su número de WhatsApp.</li>
            <li>Cuántos mecánicos trabajan en el taller.</li>
            <li>
              La fecha y hora en que aceptó este aviso, y la versión que aceptó.
            </li>
            <li>
              Una huella cifrada de la dirección de internet (IP) desde la que
              envió el formulario, para limitar envíos abusivos. No guardamos la
              dirección IP; la huella se borra en la limpieza diaria siguiente a
              la hora que cuenta el límite (así que puede durar hasta un día).
            </li>
          </ul>

          <h2>Su cuenta en la aplicación</h2>
          <p>
            A la aplicación se entra solo con una invitación: la de un taller
            para ser parte de su equipo, o la de {brand.controller.firstName}{" "}
            para abrir un taller. De cada persona guardamos su correo, su
            nombre, cómo escribimos su puesto (por ejemplo, Dueña o Dueño) y su
            teléfono, si lo agrega. Si entra con Google, Supabase guarda además
            lo que Google le entrega de su cuenta, como su nombre y el enlace a
            su foto.
          </p>
          <p>
            De cada taller guardamos su nombre, su cantón y su teléfono; quién
            es parte del taller y con qué rol; las invitaciones de equipo (con
            el correo, si se mandó por correo); y el historial del taller: quién
            entró, quién salió, qué rol cambió, y quién cambió, anuló o descartó
            una recepción, o descargó, conservó o borró los datos de un cliente.
          </p>
          <p>
            Dentro de un taller, todas las personas ven el nombre y el rol de
            las demás. El correo y el teléfono de las demás solo los ven los
            roles Dueño y Administración. Nadie de fuera del taller ve lo de
            adentro.
          </p>
          <p>
            Si usted sale de un taller, o se le quita de él, deja de verlo, y su
            nombre deja de aparecer en su equipo y en su historial, salvo en las
            órdenes de trabajo en las que hizo algo: ahí queda escrito, para que
            el taller sepa quién lo hizo, también si su cuenta se borra. Su
            cuenta sigue, para sus otros talleres o para volver: para volver,
            pida que le inviten de nuevo.
          </p>
          <p>
            Con su correo, le mandamos un código para entrar solo si ya tiene
            una cuenta con nombre o una invitación pendiente; si no, la página
            le responde igual y no le llega nada. Antes de mandar un código,
            revisamos si su correo tiene una cuenta con nombre o una invitación
            pendiente. Esa revisión no guarda su correo ni lo que responde; el
            registro técnico del servidor solo anota que no se mandó un código,
            sin el correo. Si entra con Google sin una invitación para ese
            correo, Supabase no crea la cuenta y le avisamos que no encontramos
            una invitación; si aun así quedara una cuenta sin nombre ni
            invitación pendiente, la borramos de una vez.
          </p>
          <p>
            Si abre una invitación y no la termina de usar, su cuenta queda solo
            con su correo, y se borra sola 30 días después de su última entrada,
            salvo que para entonces tenga una invitación pendiente. Una cuenta
            con nombre que no pertenece a ningún taller y no tiene una
            invitación pendiente se borra sola 90 días después de salir de su
            último taller, o de crearse si nunca tuvo uno. Si quiere que la
            borremos antes, escriba a{" "}
            <a href={`mailto:${brand.email}`}>{brand.email}</a> desde ese
            correo. Borramos su cuenta y su perfil; si usted es el único Dueño
            de un taller, antes le preguntamos qué hacer con ese taller.
          </p>
          <p>
            Supabase, que guarda las cuentas, anota cada entrada, cada código
            pedido y cada salida en un registro técnico con su correo, la
            dirección IP desde la que lo hizo y la hora. Ese registro se borra a
            los 90 días; al borrar una cuenta, borramos de una vez sus
            anotaciones. Supabase guarda además sus propios registros de
            servicio, con la dirección IP de cada llamada, hasta siete días.
          </p>
          <p>
            Para limitar los pedidos abusivos de códigos para entrar, guardamos
            una huella cifrada de la dirección IP y otra del correo de cada
            pedido, nunca la dirección ni el correo. Cada una sirve una hora y
            se borra en la limpieza diaria siguiente. Al entrar desde un enlace
            de invitación a un equipo, guardamos por 10 minutos una huella
            (hash) de su correo, o solo la del enlace si entra con Google, para
            que la cuenta se pueda crear; se borra sola.
          </p>

          <h2>Invitaciones para abrir un taller</h2>
          <p>
            Las manda {brand.controller.name} desde Administración, a una
            persona nueva o a alguien que ya tiene cuenta y abre otro taller. De
            cada una guardamos el correo, el nombre de la persona (si todavía no
            tiene cuenta), el nombre del taller, la solicitud piloto de la que
            vino (si vino de una), sus fechas y si el correo salió. Las que no
            se usan se borran 90 días después de vencer o de anularse; la que se
            usa se guarda mientras exista el taller que abrió.
          </p>

          <h2>Qué ve Administración</h2>
          <p>
            Desde Administración, {brand.controller.name} ve las solicitudes
            piloto, las invitaciones para abrir un taller y, de cada taller, su
            nombre, su fecha y el correo de sus dueños. No ve nada de adentro de
            un taller: ni carros, ni clientes, ni órdenes, ni su equipo.
          </p>
          <p>
            Cada invitación y lo que pasó con ella queda en un registro: quién
            la escribió, la mandó o la anuló, el nombre de quien la usó y el
            taller que abrió, con el correo enmascarado (por ejemplo,
            m•••@gmail.com). Mientras la invitación existe, Administración ve en
            ese registro el correo completo, tomado de la invitación; cuando la
            invitación se borra, solo queda el enmascarado. Ese registro lo
            escribe solo la base de datos, y ninguna pantalla ni ningún rol de
            la aplicación lo puede cambiar ni borrar. Se guarda mientras exista{" "}
            {brand.name}.
          </p>

          {/* Each claim's rule in docs/f2.md: this heading and the next paragraph, R13. */}
          <h2 id="clientes-de-los-talleres">
            Los datos de los clientes de cada taller
          </h2>
          <p>
            Cada taller guarda en {brand.name} los datos de sus propios
            clientes. El responsable de esos datos es el taller: decide qué
            anota y para qué. {brand.name} los guarda por encargo del taller,
            solo para que la aplicación funcione, y no los usa para nada más.
            Administración no tiene ninguna pantalla que los muestre.
          </p>
          {/* R1, R5, R8. */}
          <p>El taller guarda:</p>
          <ul>
            <li>
              De cada cliente: su nombre, su teléfono y si ese teléfono tiene
              WhatsApp. Si el taller los anota, también su correo, su
              identificación, una persona de contacto y notas.
            </li>
            <li>
              De sus vehículos: la placa, el tipo, la marca, el modelo, el año,
              el color y otros datos del vehículo, como el VIN.
            </li>
            <li>
              De cada recepción: cuándo entró el vehículo, quién lo trajo, con
              su teléfono si el taller lo anota, lo que reportó, el kilometraje,
              el combustible, los daños, lo que quedó adentro, la fecha estimada
              y las correcciones, con quién las hizo y cuándo.
            </li>
            {/* R9. */}
            <li>
              Las fotos de la recepción: el vehículo por sus cuatro lados, el
              tablero, los daños y lo demás que el taller fotografíe. Antes de
              enviarla, el teléfono vuelve a dibujar cada foto, así que no lleva
              la ubicación ni los otros datos que la cámara le agrega.
            </li>
            {/* docs/f3.md, R1, R7, R21, R27. */}
            <li>
              La orden de trabajo de cada recepción: en qué paso va, cuándo
              entró en cada uno y quién del taller lo movió, quién se llevó el
              vehículo y, si volvió un paso o se fue sin terminar, el motivo.
            </li>
            {/* R14, R16. */}
            <li>
              La aceptación del cliente: el texto que aceptó, el nombre de quien
              aceptó, si fue en el mostrador o con el enlace, la fecha y la
              hora, y qué versión del aviso de privacidad para el cliente estaba
              vigente. Si fue con el enlace, también el correo al que llegó el
              código, como respaldo de quién aceptó.
            </li>
          </ul>
          {/* R13. */}
          <p>
            Es para atender el vehículo, mostrarle al cliente lo que se anotó al
            recibirlo y tener un respaldo de cómo llegó y de quién se lo llevó.
          </p>
          {/* R12. */}
          <p>
            Dentro de la aplicación los ven solo las personas de ese taller,
            según su rol. Todas ven el nombre del cliente, sus vehículos, sus
            recepciones, con las fotos, y sus órdenes. El teléfono, el correo y
            las notas no los ve el rol Mecánico. La identificación completa la
            ven los roles Dueño y Administración del taller; Recepción, solo el
            final.
          </p>
          {/* R12: customer_id_checks. */}
          <p>
            Cuando alguien con el rol Recepción escribe una identificación,
            guardamos una huella (hash) de ella, para limitar cuántas puede
            revisar. Cuenta solo ese día, y se borra en la limpieza diaria
            siguiente; si el taller borra al cliente, la de su identificación se
            borra de una vez.
          </p>
          {/* R13: Supabase, Vercel and Resend. */}
          <p>
            Los datos y las fotos se guardan en Supabase y pasan por Vercel, y
            los correos con códigos los envía Resend: los tres, en Estados
            Unidos. El aviso que cada taller le da a su cliente lo dice.
          </p>
          {/* R15, F2-K2: app.customer_due, app.erase_due_customer. */}
          <p>
            Mientras el taller no borre a un cliente, sus datos, sus recepciones
            y sus fotos se conservan, hasta 5 años después de su última
            recepción (o de agregarlo, si no tuvo ninguna). Entonces el Dueño
            del taller ve un aviso en la aplicación: puede borrarlo o
            conservarlo, y en un año le volvemos a preguntar. Si en 30 días no
            responde, la limpieza diaria borra al cliente como si lo hubiera
            borrado el Dueño.
          </p>
          {/* R16; a draft's 7 days, F2-F. */}
          <p>
            Una recepción que no se terminó se borra en la limpieza diaria
            después de 7 días sin cambios. Cuando el Dueño del taller borra a un
            cliente, su nombre, sus contactos, su identificación, las notas
            sobre él y quién trajo el vehículo se borran de una vez, y su enlace
            deja de abrir. Sus vehículos, sus recepciones y sus órdenes quedan
            sin nombre. Mientras un vehículo suyo esté en el taller, el cliente
            no se puede borrar: primero se entrega, o se anula su recepción.
          </p>
          {/* R16. */}
          <p>
            Lo que el cliente reportó, las notas de cada recepción, el nombre de
            quien aceptó, el correo de esa aceptación, las fotos, quién se llevó
            el vehículo y los motivos de la orden quedan aparte, como respaldo,
            solo para los roles Dueño y Administración del taller, hasta que
            cada recepción cumple 12 meses; entonces se borran en la limpieza
            diaria. Lo de una recepción que ya los había cumplido no se guarda.
          </p>
          {/* R10. */}
          <p>
            El taller le puede enviar al cliente un enlace a su recepción. Dura
            30 días, y el taller lo puede anular antes. Quien lo abre ve solo el
            nombre y el teléfono del taller, y el correo del cliente tapado: la
            primera letra y lo que sigue a la arroba. Para ver la recepción, con
            sus fotos, hace falta un código que llega a ese correo y dura 10
            minutos. La página nunca muestra la identificación ni otros
            vehículos del cliente.
          </p>
          {/* R10, F2-J5: SESSION_MINUTES, REMEMBER_DAYS. */}
          <p>
            Con el código, ese navegador puede ver la recepción por{" "}
            {SESSION_MINUTES} minutos, o por {REMEMBER_DAYS} días si la persona
            marca «Recordar este dispositivo»; «Salir» lo termina antes. Para
            eso, y solo para eso, guarda la cookie <code>{SESSION_COOKIE}</code>
            .
          </p>
          {/* R10, F2-J, F2-J4, F2-J5: link_codes, link_tries, the lock. */}
          <p>
            De cada código guardamos solo una huella (hash), y otra del correo
            al que llegó; se borran en la limpieza diaria, después de terminado
            ese día. Mientras un navegador puede ver la recepción, guardamos de
            él la huella de su cookie y también una huella del correo; se borran
            en la limpieza diaria, después de que ese acceso termina, también si
            terminó con «Salir». Contamos los códigos equivocados: con 10
            seguidos, el enlace se bloquea. Cuando alguien abre un enlace que no
            sirve o escribe un código equivocado, guardamos una huella cifrada
            de su dirección IP, nunca la dirección: sirve una hora, para limitar
            los intentos, y se borra en la limpieza diaria siguiente.
          </p>
          {/* R12, R13, R16. */}
          <p>
            Para ver, corregir o borrar sus datos, el cliente se lo pide a su
            taller. El Dueño del taller puede descargar los datos del cliente,
            de sus vehículos, de sus recepciones, con las fotos, y de sus
            órdenes, y puede borrarlo. La descarga no incluye quién trajo el
            vehículo, que es otra persona, y cada una queda anotada en el
            historial del taller: quién la hizo, de cuál cliente y cuándo. Si el
            taller necesita ayuda para responder, nos escribe a{" "}
            <a href={`mailto:${brand.email}`}>{brand.email}</a> y le ayudamos en
            5 días hábiles como máximo.
          </p>

          <h2>Para qué los usamos</h2>
          <p>
            Los del formulario, solo para contactarle sobre el programa de
            talleres piloto de {brand.name}. Los de la aplicación, solo para que
            usted y su taller la usen. No los usamos para publicidad, no los
            vendemos y no los compartimos con nadie más que los servicios que se
            nombran abajo.
          </p>

          <h2>Con qué base</h2>
          <p>
            Con su consentimiento, que usted da al marcar la casilla del
            formulario, o al entrar a la aplicación con su invitación. Puede
            retirarlo cuando quiera escribiendo a{" "}
            <a href={`mailto:${brand.email}`}>{brand.email}</a>; desde ese
            momento dejamos de usar sus datos y los eliminamos.
          </p>

          <h2>Dónde se guardan</h2>
          <p>
            Sus datos se guardan en Supabase (base de datos) y pasan por Vercel
            (el servidor del sitio), ambos con servidores en Estados Unidos.
            Cuando usted envía el formulario, Resend nos manda un correo con sus
            datos para avisarnos, y ese correo llega a una cuenta de Gmail
            (Google). Luego le escribimos por WhatsApp (Meta). Como estos
            servicios están fuera de Costa Rica, enviar el formulario implica
            una transferencia internacional de sus datos, que usted autoriza con
            su consentimiento.
          </p>
          <p>
            Si nos escribe a <a href={`mailto:${brand.email}`}>{brand.email}</a>
            , ese correo llega, se guarda y se responde en Resend.
          </p>
          <p>
            La aplicación guarda los datos de su cuenta y de su taller en
            Supabase, y manda con Resend los correos: el código para entrar, las
            invitaciones y el código con que un cliente abre su recepción.
          </p>

          <h2>Errores y uso del sitio</h2>
          <p>
            Además, el sitio y la aplicación envían datos técnicos a dos
            servicios, ambos con servidores en Estados Unidos:
          </p>
          <ul>
            <li>
              <strong>Sentry</strong>, cuando algo falla: un informe del error
              para poder corregirlo, con lo que falló, la página (sin lo que va
              después del «?») y el código de error que usted ve en pantalla. Si
              usted había entrado, solo el número interno de su perfil y el de
              su taller. Antes de salir, el informe se limpia de correos,
              teléfonos, códigos y enlaces. Lo guarda 30 días.
            </li>
            <li>
              <strong>PostHog</strong>, solo en el sitio publicado: qué páginas
              se visitan, y cuándo alguien entra, crea un taller, envía o acepta
              una invitación, o envía este formulario (sin ningún dato del
              formulario), para saber qué partes de {brand.name} se usan y
              mejorarlas. Recibe el tipo de navegador y de equipo, el idioma, la
              zona horaria, el tamaño de pantalla y el sitio desde el que llegó
              (solo el sitio, no la página); si usted entró, solo el número
              interno de su perfil y el de su taller. No graba su pantalla. Los
              guarda un año.
            </li>
          </ul>
          <p>
            Su navegador les envía esos datos a través de nuestro propio
            servidor, que solo pasa el informe o la visita. Nunca su nombre,
            correo, teléfono, lo que escribe, sus cookies ni su dirección IP
            llegan a ninguno de los dos. Si su navegador pide no ser rastreado
            (Do Not Track o Global Privacy Control), PostHog no recibe nada.
          </p>

          <h2>Cuánto tiempo</h2>
          <p>
            Cuando usted envía la solicitud piloto, guardamos sus datos en
            nuestra base de datos y nos llega un aviso por correo con esos
            mismos datos.
          </p>
          <p>
            En la base de datos se borran automáticamente a los 12 meses,
            contados desde la fecha y hora en que aceptó este aviso, salvo que
            su taller llegue a ser cliente de {brand.name}. Una vez al día,
            Vercel Cron (el programador de tareas de Vercel, que ya aloja el
            sitio) llama a un proceso que borra las solicitudes que cumplieron
            ese plazo. Ese mismo proceso borra también las invitaciones para
            abrir un taller que no se usaron, las huellas de los pedidos de
            códigos y de IP de las solicitudes, las cuentas que quedaron solo
            con su correo, las cuentas con nombre sin taller ni invitación, y el
            registro técnico de Supabase, en los plazos que se dicen arriba. En
            cada paso solo puede ver y borrar lo que ese paso borra, nada más.
          </p>
          <p>
            La copia del correo la borramos cuando ya no la necesitamos para
            contactarle, o antes si usted nos lo pide a{" "}
            <a href={`mailto:${brand.email}`}>{brand.email}</a>.
          </p>

          <h2>Cookies y lo que guarda su navegador</h2>
          <p>El sitio guarda estas cookies en su navegador, y ninguna otra:</p>
          <ul>
            <li>
              <code>{SHOP_COOKIE}</code>: recuerda qué taller tiene abierto.
              Dura 180 días.
            </li>
            <li>
              <code>sb-…-auth-token</code>, de Supabase (a veces en partes que
              terminan en .0, .1): mantiene su sesión abierta. Dura hasta 400
              días, o hasta que usted salga. Al entrar con Google, Supabase usa
              además <code>sb-…-auth-token-code-verifier</code> mientras termina
              la entrada.
            </li>
            <li>
              <code>{CODE_COOKIE}</code>: guarda su correo y la hora en que
              pidió el código para entrar, mientras usted lo escribe. Dura 10
              minutos y se borra al entrar o al usar otro correo.
            </li>
            <li>
              <code>{DRAFT_COOKIE}</code>: solo en Administración, guarda la
              invitación que se está revisando antes de mandarla. Dura 10
              minutos y se borra al mandarla.
            </li>
            <li>
              <code>{ADMIN_COOKIE}</code>: solo en la cuenta de Administración,
              guarda el número de esa cuenta para llevarla a Administración si
              abre una página de un taller. Dura 180 días y se borra al salir.
            </li>
            <li>
              <code>{ENROL_COOKIE}</code>: solo en Administración, mientras
              configura una app autenticadora, guarda cifrada la clave de esa
              app, para mostrarle el mismo código QR hasta que la confirme. Dura
              10 minutos y se borra al confirmarla o al salir.
            </li>
            <li>
              <code>{PILOT_SENT_COOKIE}</code>: recuerda que usted envió la
              solicitud del piloto antes de que la página terminara de cargar,
              para mostrarle la confirmación al recargarla. No guarda ningún
              dato suyo y dura una hora.
            </li>
            <li>
              <code>{ANSWER_COOKIE}</code>: si un formulario de la app no se
              pudo guardar antes de que la página terminara de cargar, guarda el
              aviso que le mostramos al volver a ella, nunca lo que usted
              escribió. Dura 5 minutos.
            </li>
            <li>
              <code>{SESSION_COOKIE}</code>: solo al abrir la recepción que un
              taller le envió con un enlace, y solo en la página de ese enlace:
              mantiene la recepción abierta después del código. Dura{" "}
              {SESSION_MINUTES} minutos, o {REMEMBER_DAYS} días si marca
              «Recordar este dispositivo», y se borra al tocar «Salir».
            </li>
          </ul>
          <p>
            Mientras usted escribe en un formulario de este sitio, su navegador
            guarda lo escrito, y los datos que el formulario mostraba, solo en
            esa pestaña (sessionStorage), para no perderlo si recarga la página
            y avisarle si otra persona cambió algo mientras tanto. Se borra al
            salir del formulario, al guardarlo, al cerrar sesión o al cerrar la
            pestaña, y nunca sale de su navegador.
          </p>
          <p>
            Si toca «Ver marcas», «Ver modelos» o «Ver cantones» antes de que la
            página termine de cargar, o si un formulario de la app no se pudo
            guardar en ese momento, la página vuelve con lo que usted escribió
            en ese formulario (nunca un código de verificación): lo guardamos
            cifrado en el servidor, con los datos que el formulario mostraba,
            por 10 minutos, solo para usted y en ese taller.
          </p>
          <p>
            Sentry y PostHog no usan cookies ni guardan nada en su navegador.
          </p>

          <h2>Sus derechos</h2>
          <p>
            Usted puede pedir en cualquier momento ver los datos que tenemos
            sobre usted (acceso), corregirlos (rectificación) o eliminarlos.
            Escriba a <a href={`mailto:${brand.email}`}>{brand.email}</a> con su
            nombre y el de su taller, y le respondemos por el mismo medio. Si
            considera que no atendimos su solicitud, puede acudir a la Agencia
            de Protección de Datos de los Habitantes (PRODHAB).
          </p>
        </div>
      </main>
      <Footer />
    </>
  );
}
