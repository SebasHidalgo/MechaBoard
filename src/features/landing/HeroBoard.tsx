import { Checks, Clock } from "@phosphor-icons/react/dist/ssr";
import { PlateBadge } from "@/components/domain/plate-badge";
import { Badge } from "@/components/ui/badge";
import { Wordmark } from "@/components/ui/wordmark";
import { brand } from "@/lib/brand";
import { board, shop } from "@/lib/sample";

const [hilux, tucson, vitara, frontier] = board;

type Car = (typeof board)[number];

function Card({ car, children }: { car: Car; children?: React.ReactNode }) {
  return (
    <div className="hb-card">
      <div className="hb-top">
        <PlateBadge plate={car.plate} size="sm" />
        <span className="hb-since numeric">{car.since}</span>
      </div>
      <p className="hb-car">{car.vehicle}</p>
      <p className="hb-who">{car.customer}</p>
      {children}
    </div>
  );
}

// Act three: the shop's board on sample data; the customer's car sits in «Listo», and the hero moves it there.
export function HeroBoard() {
  return (
    <figure className="hb" aria-labelledby="hb-caption">
      <figcaption id="hb-caption" className="hb-caption">
        La respuesta sale de la pizarra de {brand.name}: el {hilux.vehicle} de{" "}
        {hilux.customer} pasa a Listo. Datos de ejemplo.
      </figcaption>
      <div className="hb-frame">
        <div className="hb-bar">
          <Wordmark className="text-[1.375rem]" />
          <span className="hb-shop">{shop.name}</span>
        </div>
        <div className="hb-cols" aria-hidden="true">
          <div className="hb-col hb-col--far">
            <p className="hb-stage">Diagnóstico</p>
            <Card car={vitara}>
              <Badge tone="late" icon={Clock} size="sm">
                Atrasado
              </Badge>
            </Card>
          </div>
          <div className="hb-col">
            <p className="hb-stage">En reparación</p>
            <div className="hb-slot" />
            <Card car={tucson} />
          </div>
          <div className="hb-col">
            <p className="hb-stage">Listo</p>
            <div className="hb-mover">
              <Card car={hilux}>
                <Badge tone="answer" icon={Checks} size="sm" className="hb-yes">
                  Ya está
                </Badge>
              </Card>
            </div>
            <Card car={frontier} />
          </div>
        </div>
      </div>
    </figure>
  );
}
