import type { Metadata } from "next";
import Link from "next/link";
import { Footer } from "@/features/landing/Footer";
import { brand, waLink } from "@/lib/brand";
import { PILOT_SENT_COOKIE, PRIVACY } from "@/lib/pilot";
import { CODE_COOKIE } from "@/server/auth/code-step";
import { SHOP_COOKIE } from "@/server/auth/rules";

export const metadata: Metadata = {
  title: `Aviso de privacidad · ${brand.name}`,
  description: `Qué datos recoge el formulario de talleres piloto de ${brand.name}, para qué y cómo ejercer sus derechos.`,
  alternates: { canonical: "/privacidad" },
};

export default function Privacidad() {
  return (
    <>
      <main className="legal">
        <div className="wrap">
          <Link href="/" className="wordmark">
            {brand.name}
          </Link>
          <p>
            <Link
              href="/"
              className="mt-3 inline-flex min-h-tap items-center font-semibold underline underline-offset-4"
            >
              ← Volver al inicio
            </Link>
          </p>
          <h1 className="h2 mt-6">Aviso de privacidad</h1>
          <p className="sub">
            Qué datos recoge el formulario «Quiero ser taller piloto» y qué
            registran el sitio y la aplicación cuando usted los usa, para qué
            los usamos y cómo puede consultarlos, corregirlos o eliminarlos,
            según la Ley 8968 de Protección de la Persona frente al Tratamiento
            de sus Datos Personales.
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

          <h2>Qué datos recogemos</h2>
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
              dirección IP.
            </li>
          </ul>

          <h2>Para qué los usamos</h2>
          <p>
            Solo para contactarle sobre el programa de talleres piloto de{" "}
            {brand.name}. No los usamos para publicidad, no los vendemos y no
            los compartimos con nadie más que los servicios que se nombran
            abajo.
          </p>

          <h2>Con qué base</h2>
          <p>
            Con su consentimiento, que usted da al marcar la casilla del
            formulario. Puede retirarlo cuando quiera escribiendo a{" "}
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
            ese plazo. Ese proceso solo puede ver y borrar esas solicitudes,
            nada más.
          </p>
          <p>
            La copia del correo la borramos cuando ya no la necesitamos para
            contactarle, o antes si usted nos lo pide a{" "}
            <a href={`mailto:${brand.email}`}>{brand.email}</a>.
          </p>

          <h2>Cookies</h2>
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
              <code>{CODE_COOKIE}</code>: guarda su correo y la hora en que le
              mandamos el código para entrar, mientras usted lo escribe. Dura 10
              minutos y se borra al entrar o al usar otro correo.
            </li>
            <li>
              <code>{PILOT_SENT_COOKIE}</code>: recuerda que usted envió la
              solicitud del piloto antes de que la página terminara de cargar,
              para mostrarle la confirmación al recargarla. No guarda ningún
              dato suyo y dura una hora.
            </li>
          </ul>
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
