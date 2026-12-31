// F3's build plan and its risks, as the proposal shows them.
export type Prompt = {
  id: string;
  title: string;
  builds: string;
  proof: string;
  // The second PR of docs/deploy.md §5.1, when a rule closes something the app in production still does.
  follow: string | null;
};

export const prompts: Prompt[] = [
  {
    id: "F3-A",
    title: "La orden",
    builds:
      "Primero, las dos pruebas que dejaron roja la corrida del #79. Después: la orden que nace al recibir, también para las recepciones de antes; los seis estados con quién mueve cada uno; su página con «Qué sigue», recorrido e historial; entregar, reabrir y devolver un paso; y anular la recepción con su orden.",
    proof:
      "Cada movimiento se intenta con cada rol sin pasar por la pantalla; un taller no ve ni mueve órdenes de otro; dos personas que mueven la misma orden a la vez; no existe recepción sin orden.",
    follow:
      "No recibir otra vez un vehículo con la orden abierta, no anular una entregada y no borrar a un cliente con el vehículo en el taller.",
  },
  {
    id: "F3-B",
    title: "La pizarra",
    builds:
      "Inicio se vuelve la pizarra: columnas, teléfono, tarjetas, filtros en la dirección, «Entregadas» y los cambios en vivo.",
    proof:
      "Un movimiento se ve en otra ventana sin recargar; 360, 390, 768 y 1440 px; sin scripts; y con 60 órdenes abiertas.",
    follow: null,
  },
  {
    id: "F3-C",
    title: "Asignar, «Mías» y la página de cada persona",
    builds:
      "Asignar y reasignar, «Tomar esta orden», el filtro del mecánico, las órdenes que quedan sin asignar cuando alguien sale, y la página de cada persona.",
    proof:
      "Dos mecánicos toman la misma orden a la vez y solo uno la recibe; un mecánico no puede asignar a otros ni escribir en lo ajeno.",
    follow: null,
  },
  {
    id: "F3-D",
    title: "El diagnóstico",
    builds:
      "Los trabajos con sus repuestos y su urgencia, la nota interna, guardar y seguir después, las correcciones con su antes y después, y la comparación cuando dos escriben a la vez.",
    proof:
      "El plazo de corrección de cada rol, sin pasar por la pantalla; lo escrito sobrevive a una recarga; textos largos y vacíos.",
    follow:
      "No terminar un diagnóstico sin un trabajo o sin marcar que no se encontró nada.",
  },
  {
    id: "F3-E",
    title: "La fecha, la aprobación y «Detenida»",
    builds:
      "La fecha estimada pasa de la recepción al diagnóstico; registrar la aprobación, trabajo por trabajo; agregar algo más durante la reparación; marcar trabajos hechos; detener y seguir.",
    proof:
      "Las fechas ya puestas y su historial quedan idénticos; el enlace del cliente las muestra igual; nada entra a reparación sin aprobación, ni llamando directo al servidor.",
    follow:
      "La base de datos deja de aceptar una fecha antes del diagnóstico y una reparación sin aprobación.",
  },
  {
    id: "F3-F",
    title: "Fotos del diagnóstico y borrado",
    builds:
      "Hasta 4 fotos por trabajo, por el mismo camino que las de la recepción; el borrado de un cliente alcanza los textos y las fotos de sus órdenes; el conteo de los 5 años; la descarga de sus datos; versión nueva de /privacidad y del aviso al cliente.",
    proof:
      "Una palabra marcada en cada cuadro de la orden no queda en ninguna tabla después de borrar; a los 12 meses no queda ni apartada; la foto de otro taller no se abre.",
    follow: null,
  },
  {
    id: "F3-G",
    title: "El aparato y el PIN",
    builds:
      "Encender y apagar un aparato, su lista en Ajustes, la pizarra sin PIN, dar el primer PIN, escoger el propio, los bloqueos y la sesión de 3 minutos.",
    proof:
      "El aparato de un taller no recibe nada de otro; un aparato apagado y el PIN de otro taller se rechazan; el PIN del dueño no abre equipo ni contactos; los intentos se cuentan aunque se prueben a la vez.",
    follow: null,
  },
  {
    id: "F3-H",
    title: "El trabajo desde la tableta",
    builds:
      "«Lo suyo», tomar una orden, el diagnóstico con fotos y fecha, marcar hechos, detener y dejar lista; lo escrito que espera 10 minutos; y el historial con el nombre y el aparato.",
    proof:
      "Lo que nunca se puede desde ahí se intenta sin la pantalla; al cambiar de mecánico no queda nada del anterior, tampoco con el botón de atrás.",
    follow: null,
  },
  {
    id: "F3-I",
    title: "Mecánicos sin correo",
    builds:
      "Agregarlos con su nombre, su PIN, y pasar lo que hicieron a su cuenta si después se les invita. Solo si usted aprueba R17.",
    proof:
      "Una persona sin cuenta no puede iniciar sesión por ningún lado; al recibir una cuenta no pierde ni duplica nada.",
    follow: null,
  },
  {
    id: "F3-J",
    title: "El enlace, el aviso y los historiales",
    builds:
      "El avance en el enlace del cliente, cuánto vive ese enlace, «Avisar por WhatsApp», «En el taller ahora» en la página del vehículo y las visitas con lo que se hizo.",
    proof:
      "El enlace nunca trae trabajos, nota interna ni nombres del equipo, tampoco en el código de la página; una orden abierta más de 30 días conserva su enlace.",
    follow: null,
  },
  {
    id: "F3-K",
    title: "Cierre de F3",
    builds:
      "Recorrido completo con los cuatro roles y la tableta, en los cuatro anchos y sin scripts; lo que el sitio promete comparado con lo que hay; los documentos al día.",
    proof:
      "Una visita entera, de recibir a entregar, en una sola prueba y con tres personas a la vez.",
    follow: null,
  },
];

export const risks: { title: string; text: string }[] = [
  {
    title: "La tableta no puede escuchar en vivo",
    text: "Los cambios en vivo van a personas con sesión, y el aparato no tiene una. Propongo que pregunte cada 20 segundos mientras la pantalla esté encendida: la pizarra de la tableta puede ir hasta 20 segundos atrás, y cada aparato suma visitas a la cuenta de Vercel.",
  },
  {
    title: "La recepción es lo más delicado que hay",
    text: "Que la orden nazca al recibir toca la regla de la base de datos que más casos cuida. Un error ahí impide recibir vehículos. Por eso va primero y sola, con todas las pruebas de F2 encima.",
  },
  {
    title: "Una tableta no es un quiosco",
    text: "La app no puede impedir que alguien abra otra página o borre los datos del navegador, y eso apaga el modo taller. La guía explicará cómo fijar la app en Android y en iPad.",
  },
  {
    title: "Si se roban la tableta",
    text: "Muestra placas y vehículos, sin clientes, hasta que alguien la apague desde Ajustes. Con el PIN de un mecánico se verían nombres y diagnósticos, nunca teléfonos.",
  },
  {
    title: "Las vistas previas usan la base de datos de producción",
    text: "Cada prompt con cambios de datos necesita que usted los publique antes de unir el PR, como en F2. La base de datos aparte para las vistas previas sigue pendiente para antes del piloto.",
  },
  {
    title: "CI va a crecer",
    text: "La última corrida de main tardó casi 19 minutos. F3 agrega recorridos con varias personas a la vez, y habrá que repartirlos en más partes para no pasar de ahí.",
  },
  {
    title: "Sin señal no hay pizarra",
    text: "Trabajar sin conexión es de F10. En F3, sin internet, la app lo dice y no pierde lo escrito, pero no mueve órdenes.",
  },
  {
    title: "Van a salir más prompts",
    text: "F2 tiene 13 letras y llevó 30 prompts, contando arreglos y cambios que usted pidió al verlo. Cuente con algo parecido.",
  },
];

export const stored: { name: string; text: string }[] = [
  {
    name: "work_orders",
    text: "Una por recepción: estado, desde cuándo, quién la tiene, si está detenida y por qué, a quién se entregó.",
  },
  {
    name: "work_order_jobs",
    text: "Cada trabajo: qué se encontró, qué hay que hacer, sus repuestos, urgencia, si se aprobó, quién lo hizo y cuándo.",
  },
  {
    name: "work_order_approvals",
    text: "Cada vez que el cliente contestó: quién, por dónde, cuáles trabajos y quién lo anotó. F4 escribe en la misma tabla.",
  },
  {
    name: "work_order_photos",
    text: "Las fotos de cada trabajo, en el mismo almacén privado de la recepción.",
  },
  {
    name: "work_order_events",
    text: "El historial: qué pasó, quién, cuándo y desde cuál aparato.",
  },
  {
    name: "shop_devices",
    text: "Los aparatos encendidos, con el secreto sellado de cada uno.",
  },
  {
    name: "member_pins y device_sessions",
    text: "El PIN sellado de cada persona, sus intentos, y quién está adentro ahora.",
  },
  {
    name: "Sin tocar",
    text: "La recepción conserva su número, la fecha estimada con su historial y el enlace del cliente.",
  },
];
