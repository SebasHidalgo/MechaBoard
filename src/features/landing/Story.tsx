"use client";

import { CameraIcon } from "lucide-react";
import { useEffect, useRef } from "react";
import { brand } from "@/lib/brand";
import {
  BrakeStory,
  CHAPTERS,
  easeInOut,
  span,
  useStoryProgress,
} from "@/features/brake-story";
import {
  board,
  colones,
  order,
  payment,
  quote,
  reminders,
  shop,
  stages,
} from "@/lib/sample";
import { Plate } from "./Plate";
import {
  type Msg,
  MSGS,
  PAID,
  TITLES,
  WORDS,
  boardPos,
  full,
  km,
  look,
  t,
  timeline,
} from "./story-timeline";

const others = board.filter((r) => r.plate !== order.plate);

// ---- backdrop: the chapter word painted on the floor ---------------------

function Words() {
  const root = useRef<HTMLDivElement>(null);
  useStoryProgress((p) => {
    const els = root.current?.children;
    if (!els) return;
    WORDS.forEach((w, i) => {
      const el = els[i] as HTMLElement;
      const k = span(p, w.a, w.b);
      const fin = i === 0 ? 1 : easeInOut(span(k, 0, 0.3));
      const fout = i === WORDS.length - 1 ? 0 : easeInOut(span(k, 0.82, 1));
      const vis = Math.min(
        i === 0 ? 1 : span(k, 0, 0.06),
        i === WORDS.length - 1 ? 1 : span(1 - k, 0, 0.06),
      );
      el.style.opacity = vis.toFixed(3);
      el.style.fontStretch = `${(50 + 90 * fin - 90 * fout).toFixed(1)}%`;
      el.style.visibility = vis > 0.001 ? "visible" : "hidden";
    });
  });
  return (
    <div className="lc-floor absolute inset-0" aria-hidden="true">
      <div ref={root} className="absolute inset-0">
        {WORDS.map((w, i) => (
          <span
            key={w.w}
            className="lc-word"
            style={
              {
                "--fit": (100 / w.w.length).toFixed(2),
                opacity: i === 0 ? 1 : 0,
              } as React.CSSProperties
            }
          >
            {w.w}
          </span>
        ))}
      </div>
      <div className="lc-bay" />
    </div>
  );
}

// ---- overlay: owner's board on top, customer's phone on the right --------

function Board() {
  const track = useRef<HTMLDivElement>(null);
  const win = useRef<HTMLDivElement>(null);
  useStoryProgress((p) => {
    const pos = boardPos(p);
    track.current?.style.setProperty("--pos", pos.toFixed(4));
    if (win.current) {
      const i = Math.round(pos);
      // Paid and delivered: the order leaves the board.
      win.current.style.setProperty(
        "--gone",
        easeInOut(span(p, PAID, PAID + 0.015)).toFixed(3),
      );
      if (win.current.dataset.step !== String(i)) {
        win.current.dataset.step = String(i);
        win.current.querySelector("[data-status]")!.textContent = stages[i];
      }
    }
  });
  return (
    <div className="lc-board" aria-hidden="true">
      <div className="lc-board-head">
        <span>
          <b>Pizarra</b> · {shop.name}
          <span className="max-lg:hidden"> · lo que ve el taller</span>
        </span>
      </div>
      <div className="lc-board-body">
        <div
          ref={track}
          className="lc-track"
          style={{ "--pos": 0 } as React.CSSProperties}
        >
          {stages.map((s) => (
            <div key={s} className="lc-col">
              <p className="lc-col-head">{s}</p>
              <div className="lc-col-cars">
                {others
                  .filter((r) => r.status === s)
                  .map((r) => (
                    <span
                      key={r.plate}
                      className="lc-chip"
                      data-late={r.late ? "" : undefined}
                    >
                      {r.plate}
                    </span>
                  ))}
              </div>
            </div>
          ))}
        </div>
        <div ref={win} className="lc-window" data-step="0">
          <p className="lc-gone">Entregada · salió de la pizarra</p>
          <div className="lc-ot">
            <Plate size="sm">{order.plate}</Plate>
            <span className="lc-ot-meta">
              <b>{order.id}</b>
              <span data-status>{stages[0]}</span>
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}

function Phone() {
  const inner = useRef<HTMLDivElement>(null);
  const notes = useRef<HTMLDivElement>(null);
  const heights = useRef<number[]>([]);
  const last = useRef(0);

  const draw = (p: number) => {
    last.current = p;
    const el = inner.current;
    if (el) {
      const kids = [...el.children] as HTMLElement[];
      let tail = 0;
      kids.forEach((k, i) => {
        const v = easeInOut(span(p, MSGS[i].at, MSGS[i].at + 0.012));
        tail += (heights.current[i] ?? 0) * (1 - v);
        k.style.opacity = v.toFixed(3);
      });
      el.style.transform = `translateY(${tail.toFixed(1)}px)`;
    }
    const n = notes.current?.children;
    if (n)
      MSGS.forEach((m, i) => {
        const next = MSGS[i + 1]?.at ?? 2;
        const v =
          easeInOut(span(p, m.at + 0.006, m.at + 0.014)) *
          (1 - easeInOut(span(p, next, next + 0.006)));
        const e = n[i] as HTMLElement;
        e.style.opacity = v.toFixed(3);
        e.style.transform = `translateY(${((1 - v) * -10).toFixed(1)}px)`;
        e.style.visibility = v > 0.001 ? "visible" : "hidden";
      });
  };
  useStoryProgress(draw);

  useEffect(() => {
    const el = inner.current;
    if (!el) return;
    const measure = () => {
      heights.current = [...el.children].map(
        (k) => (k as HTMLElement).offsetHeight + 10,
      );
      draw(last.current);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  return (
    <>
      <div className="lc-phone-wrap" aria-hidden="true">
        <p className="lc-side-label">Lo que recibe {order.customerFirst}</p>
        <div className="lc-phone">
          <div className="lc-phone-screen">
            <div className="lc-chat-head">
              <span className="lc-avatar">EP</span>
              <span>
                <b>{shop.name}</b>
                <small>Enviado por el taller, con un toque</small>
              </span>
            </div>
            <div className="lc-chat">
              <div ref={inner} className="lc-thread">
                {MSGS.map((m) => (
                  <Bubble key={m.at} m={m} />
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
      <div ref={notes} className="lc-notes" aria-hidden="true">
        {MSGS.map((m) => (
          <div key={m.at} className="lc-note" data-me={m.me ? "" : undefined}>
            <p className="lc-note-head">
              <b>{m.me ? `${order.customerFirst} respondió` : shop.name}</b>
              <span>
                {m.me ? "WhatsApp" : "Con un toque"} · {m.time}
              </span>
            </p>
            <p className="lc-note-text">{m.text}</p>
          </div>
        ))}
      </div>
    </>
  );
}

function Bubble({ m }: { m: Msg }) {
  return (
    <div className="lc-bubble" data-me={m.me ? "" : undefined}>
      {m.photo && (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src="/brake-story/finding-pads.webp"
          alt=""
          width={240}
          height={150}
          className="mb-2 aspect-16/10 w-full rounded object-cover"
        />
      )}
      <p>{m.text}</p>
      {m.quote && (
        <ul className="lc-approve">
          {quote.map((q, i) => (
            <li
              key={q.id}
              style={{ "--at": 0.448 + i * 0.006 } as React.CSSProperties}
            >
              <span className="lc-box" data-on={q.checked ? "" : undefined} />
              <span className="truncate">{q.label}</span>
            </li>
          ))}
        </ul>
      )}
      <span className="lc-time">
        {m.time}
        {m.me && <span className="lc-ticks">✓✓</span>}
      </span>
    </div>
  );
}

// ---- owner cards, one per chapter ----------------------------------------

// "15:40" → "3:40 p. m.": read as a time of day, never as a count.
const clock = (hm: string) => {
  const [h, m] = hm.split(":").map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h < 12 ? "a. m." : "p. m."}`;
};

function Head({ time }: { time: string }) {
  return (
    <p className="lc-card-head">
      <span>Datos de ejemplo</span>
      <span>{time}</span>
    </p>
  );
}

// Step indicator and first-time cue share one slot under the model.
function Progress() {
  const root = useRef<HTMLDivElement>(null);
  const step = useRef<HTMLSpanElement>(null);
  const done = useRef(false);
  useStoryProgress((p) => {
    const el = root.current;
    if (!el) return;
    // The cue leaves at the first swipe into the story and never comes back.
    if (!done.current && p > 0.012) {
      done.current = true;
      el.dataset.cue = "off";
    }
    const i = Math.max(
      0,
      CHAPTERS.findLastIndex((c) => p >= c.start),
    );
    if (el.dataset.step !== String(i)) {
      el.dataset.step = String(i);
      step.current!.textContent = `Paso ${i + 1} de ${CHAPTERS.length} · ${TITLES[CHAPTERS[i].id]}`;
    }
    [...el.querySelectorAll<HTMLElement>(".lc-seg > i")].forEach((s, k) => {
      const c = CHAPTERS[k];
      s.style.transform = `scaleX(${span(p, c.start, c.end).toFixed(4)})`;
    });
  });
  return (
    <div ref={root} className="lc-progress" data-step="0" aria-hidden="true">
      <p className="lc-progress-text">
        <span className="lc-cue">
          <span className="lc-cue-finger" />
          <span className="pointer-coarse:hidden">
            Baje para desarmar el freno
          </span>
          <span className="pointer-fine:hidden">
            Deslice hacia arriba para desarmar el freno
          </span>
        </span>
        <span ref={step} className="lc-step">
          Paso 1 de {CHAPTERS.length} · {TITLES[CHAPTERS[0].id]}
        </span>
      </p>
      <div className="lc-segs">
        {CHAPTERS.map((c) => (
          <span key={c.id} className="lc-seg">
            <i />
          </span>
        ))}
      </div>
    </div>
  );
}

const beat = (a: number, k = 10) =>
  ({
    opacity: `clamp(0, (var(--card-t) - ${a}) * ${k}, 1)`,
  }) as React.CSSProperties;

const cards = [
  <article key="llega" className="lc-panel">
    <Head time={clock("07:42")} />
    <h2 className="lc-h">Recibido</h2>
    <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2">
      <Plate>{order.plate}</Plate>
      <p className="leading-tight">
        {order.vehicle}
        <br />
        <span className="text-ink-muted">{order.km}</span>
      </p>
    </div>
    <ol className="lc-shots" aria-label={`${order.photos} fotos de ingreso`}>
      {Array.from({ length: order.photos }, (_, i) => (
        <li key={i} style={{ "--i": i } as React.CSSProperties}>
          <CameraIcon
            aria-hidden="true"
            className="size-5"
            strokeWidth={2.25}
          />
        </li>
      ))}
    </ol>
    <div className="lc-sign">
      <svg viewBox="0 0 220 48" aria-hidden="true">
        <path d="M6 34c14-22 22-26 24-14s-6 20 2 14 14-22 20-18-4 20 4 18 12-16 18-12 2 12 10 10 16-14 24-10 6 8 14 6 20-10 30-8 22 4 34 0 30-6 38-8" />
      </svg>
      <span>Firma de {order.customer}</span>
    </div>
  </article>,

  <article key="diagnostico" className="lc-panel">
    <Head time={clock("08:05")} />
    <h2 className="lc-h">Diagnóstico</h2>
    <div className="mt-3 grid grid-cols-[7.5rem_1fr] gap-4 max-lg:grid-cols-[5.5rem_1fr]">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src="/brake-story/finding-pads.webp"
        alt="Pastilla de freno gastada, casi sin material"
        width={240}
        height={180}
        className="aspect-4/3 w-full rounded-sm object-cover ring-2 ring-border-strong"
      />
      <div>
        <p className="lc-big">10 %</p>
        <p className="font-semibold">Pastillas delanteras</p>
        <div className="lc-gauge" aria-hidden="true">
          <span />
        </div>
      </div>
    </div>
    <p className="mt-3 text-ink-muted max-lg:hidden">
      Discos rayados. Chilla al frenar. La foto va a la orden y al cliente.
    </p>
  </article>,

  <article key="cotizacion" className="lc-panel">
    <Head time={`${clock("08:20")} → ${clock("08:31")}`} />
    <h2 className="lc-h">Cotización</h2>
    <ul className="lc-lines">
      {quote.map((q, i) => (
        <li
          key={q.id}
          data-off={q.checked ? undefined : ""}
          style={
            { "--at": (0.74 + i * 0.03).toFixed(2) } as React.CSSProperties
          }
        >
          <span className="lc-line-name">{q.label}</span>
          <span
            className="lc-price tabular-nums"
            data-count={q.price}
            data-count-at={`${(0.345 + i * 0.015).toFixed(3)},${(0.365 + i * 0.015).toFixed(3)}`}
          >
            {colones(q.price)}
          </span>
          <span className="lc-ok">
            <span className="lc-ok-long">
              {q.checked ? "Aprobado" : "Después"}
            </span>
            <span className="lc-ok-short" aria-hidden="true">
              {q.checked ? "✓" : "—"}
            </span>
          </span>
        </li>
      ))}
    </ul>
    <p className="lc-sum">
      <span>IVA 13 % por línea</span>
      <span className="lc-swap">
        <span
          className="lc-swap-a tabular-nums"
          data-count={full.iva}
          data-count-at="0.395,0.41"
        >
          {colones(full.iva)}
        </span>
        <span className="lc-swap-b tabular-nums">{colones(t.iva)}</span>
      </span>
    </p>
    <p className="lc-total">
      <span>Total</span>
      <span className="lc-swap">
        <span
          className="lc-swap-a tabular-nums"
          data-count={full.total}
          data-count-at="0.4,0.415"
        >
          {colones(full.total)}
        </span>
        <span className="lc-swap-b tabular-nums">{colones(t.total)}</span>
      </span>
    </p>
    <p className="mt-1 text-sm font-semibold" style={beat(0.8, 14)}>
      {order.customerFirst} aprobó {t.count} de {quote.length} · 08:31
    </p>
  </article>,

  <article key="reparacion" className="lc-panel">
    <Head time={`${clock("08:31")} → ${clock("15:40")}`} />
    <h2 className="lc-h">En reparación</h2>
    <p className="mt-2 text-ink-muted max-lg:hidden">
      {t.count} trabajos aprobados. Pastillas nuevas, discos rectificados.
    </p>
    <div className="lc-flip" aria-live="off">
      <span className="lc-flip-a">En reparación</span>
      <span className="lc-flip-b">Listo</span>
    </div>
    <p className="mt-3 font-semibold" style={beat(0.74)}>
      {brand.name} le prepara el aviso a {order.customerFirst} al mover la
      orden.
    </p>
  </article>,

  <article key="entrega" className="lc-panel">
    <Head time={clock(payment.at)} />
    <h2 className="lc-h">Entrega</h2>
    <p className="lc-big mt-2 tabular-nums">{colones(payment.amount)}</p>
    <dl className="lc-pay">
      <dt>Método</dt>
      <dd>{payment.method}</dd>
      <dt>Referencia</dt>
      <dd className="tabular-nums">{payment.reference}</dd>
    </dl>
    <p className="lc-verify">
      <span className="lc-verify-a">Por confirmar</span>
      <span className="lc-verify-b">Recibido por el taller</span>
    </p>
    <p className="mt-2 font-semibold" style={beat(0.55, 14)}>
      Orden {order.id}: entregado y pagado.
    </p>
    <p className="mt-2 text-sm text-ink-muted">
      Factura electrónica: próximamente.
    </p>
  </article>,

  <article key="vuelve" className="lc-panel">
    <Head time="Meses después" />
    <h2 className="lc-h">Vuelve</h2>
    <dl className="lc-pay">
      <dt>Próximo servicio</dt>
      <dd>
        {km} km o {reminders.nextServiceMonth}
      </dd>
      <dt>Revisión técnica</dt>
      <dd>
        {reminders.inspectionMonth} ·{" "}
        <span className="whitespace-nowrap">placa terminada en</span>{" "}
        <b className="lc-digit">{reminders.plateDigit}</b>
      </dd>
    </dl>
    <a href="#demo" className="lc-btn mt-4">
      Quiero ser taller piloto
    </a>
  </article>,
];

const stills = CHAPTERS.map((c) => ({
  src: `/brake-story/still-${c.id}.webp`,
  alt: `Freno de disco: ${TITLES[c.id] ?? c.title}`,
}));

// Chapter of each message, for the static list.
const MSG_CHAPTER = [0, 1, 2, 2, 3, 4, 5];

function Echo({ i }: { i: number }) {
  const msgs = MSGS.filter((_, k) => MSG_CHAPTER[k] === i);
  if (!msgs.length) return null;
  return (
    <div className="lc-echo">
      <p className="lc-side-label">Lo que recibe {order.customerFirst}</p>
      {msgs.map((m) => (
        <p key={m.at} className="lc-bubble" data-me={m.me ? "" : undefined}>
          {m.text}
          <span className="lc-time">{m.time}</span>
        </p>
      ))}
    </div>
  );
}

export function Story() {
  const still = cards.map((c, i) => (
    <div key={i}>
      {c}
      <Echo i={i} />
    </div>
  ));
  return (
    <BrakeStory
      label={`Una orden de ${shop.name}, del ingreso al regreso`}
      cards={cards}
      stillCards={still}
      timeline={timeline}
      look={look}
      length={8}
      className="lc-story"
      stageClassName="bg-surface-sunken"
      canvasClassName="lc-canvas"
      cardClassName="lc-card"
      stillsClassName="lc-stills"
      stills={stills}
      backdrop={<Words />}
      overlay={
        <>
          <Board />
          <div className="lc-skip">
            <a href="#demo" className="lc-skip-cta max-md:hidden">
              Quiero ser taller piloto
            </a>
            <a href="#precios" className="lc-skip-link">
              Saltar a precios ↓
            </a>
          </div>
          <Phone />
          <Progress />
        </>
      }
      labels={
        <>
          <Tag part="pad_outer_worn" cls="lc-tag-pad">
            Pastilla al <span className="whitespace-nowrap">10 %</span>
          </Tag>
          <Tag part="pad_outer" cls="lc-tag-pad">
            Pastilla al <span className="whitespace-nowrap">10 %</span>
          </Tag>
          <Tag part="rotor" offset="0.02,-0.15,0.01" cls="lc-tag-rotor">
            Disco rectificado
          </Tag>
        </>
      }
    />
  );
}

function Tag({
  part,
  offset,
  cls,
  children,
}: {
  part: string;
  offset?: string;
  cls: string;
  children: React.ReactNode;
}) {
  return (
    <span
      data-anchor={part}
      data-offset={offset}
      className={`lc-tag ${cls}`}
      aria-hidden="true"
    >
      {/* The text sits beside the model, never on it; a leader line points at the part. */}
      <span className="lc-tag-line" />
      <span className="lc-tag-dot" />
      <span className="lc-tag-text">{children}</span>
    </span>
  );
}
