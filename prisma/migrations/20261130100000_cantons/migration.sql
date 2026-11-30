-- Costa Rica's provinces and official cantons, the same list as src/lib/costa-rica.ts (tests/db/cantons.test.ts).
CREATE TABLE "provinces" (
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,

    CONSTRAINT "provinces_pkey" PRIMARY KEY ("code")
);

CREATE TABLE "cantons" (
    "code" TEXT NOT NULL,
    "province" TEXT NOT NULL,
    "name" TEXT NOT NULL,

    CONSTRAINT "cantons_pkey" PRIMARY KEY ("code"),
    CONSTRAINT "cantons_code_in_province" CHECK (left("code", 1) = "province")
);

CREATE INDEX "cantons_province_idx" ON "cantons"("province");

ALTER TABLE "cantons" ADD CONSTRAINT "cantons_province_fkey" FOREIGN KEY ("province") REFERENCES "provinces"("code") ON DELETE RESTRICT ON UPDATE CASCADE;

INSERT INTO "provinces" ("code", "name") VALUES
  ('1', 'San José'),
  ('2', 'Alajuela'),
  ('3', 'Cartago'),
  ('4', 'Heredia'),
  ('5', 'Guanacaste'),
  ('6', 'Puntarenas'),
  ('7', 'Limón');

INSERT INTO "cantons" ("code", "province", "name") VALUES
  ('101', '1', 'San José'),
  ('102', '1', 'Escazú'),
  ('103', '1', 'Desamparados'),
  ('104', '1', 'Puriscal'),
  ('105', '1', 'Tarrazú'),
  ('106', '1', 'Aserrí'),
  ('107', '1', 'Mora'),
  ('108', '1', 'Goicoechea'),
  ('109', '1', 'Santa Ana'),
  ('110', '1', 'Alajuelita'),
  ('111', '1', 'Vázquez de Coronado'),
  ('112', '1', 'Acosta'),
  ('113', '1', 'Tibás'),
  ('114', '1', 'Moravia'),
  ('115', '1', 'Montes de Oca'),
  ('116', '1', 'Turrubares'),
  ('117', '1', 'Dota'),
  ('118', '1', 'Curridabat'),
  ('119', '1', 'Pérez Zeledón'),
  ('120', '1', 'León Cortés Castro'),
  ('201', '2', 'Alajuela'),
  ('202', '2', 'San Ramón'),
  ('203', '2', 'Grecia'),
  ('204', '2', 'San Mateo'),
  ('205', '2', 'Atenas'),
  ('206', '2', 'Naranjo'),
  ('207', '2', 'Palmares'),
  ('208', '2', 'Poás'),
  ('209', '2', 'Orotina'),
  ('210', '2', 'San Carlos'),
  ('211', '2', 'Zarcero'),
  ('212', '2', 'Sarchí'),
  ('213', '2', 'Upala'),
  ('214', '2', 'Los Chiles'),
  ('215', '2', 'Guatuso'),
  ('216', '2', 'Río Cuarto'),
  ('301', '3', 'Cartago'),
  ('302', '3', 'Paraíso'),
  ('303', '3', 'La Unión'),
  ('304', '3', 'Jiménez'),
  ('305', '3', 'Turrialba'),
  ('306', '3', 'Alvarado'),
  ('307', '3', 'Oreamuno'),
  ('308', '3', 'El Guarco'),
  ('401', '4', 'Heredia'),
  ('402', '4', 'Barva'),
  ('403', '4', 'Santo Domingo'),
  ('404', '4', 'Santa Bárbara'),
  ('405', '4', 'San Rafael'),
  ('406', '4', 'San Isidro'),
  ('407', '4', 'Belén'),
  ('408', '4', 'Flores'),
  ('409', '4', 'San Pablo'),
  ('410', '4', 'Sarapiquí'),
  ('501', '5', 'Liberia'),
  ('502', '5', 'Nicoya'),
  ('503', '5', 'Santa Cruz'),
  ('504', '5', 'Bagaces'),
  ('505', '5', 'Carrillo'),
  ('506', '5', 'Cañas'),
  ('507', '5', 'Abangares'),
  ('508', '5', 'Tilarán'),
  ('509', '5', 'Nandayure'),
  ('510', '5', 'La Cruz'),
  ('511', '5', 'Hojancha'),
  ('601', '6', 'Puntarenas'),
  ('602', '6', 'Esparza'),
  ('603', '6', 'Buenos Aires'),
  ('604', '6', 'Montes de Oro'),
  ('605', '6', 'Osa'),
  ('606', '6', 'Quepos'),
  ('607', '6', 'Golfito'),
  ('608', '6', 'Coto Brus'),
  ('609', '6', 'Parrita'),
  ('610', '6', 'Corredores'),
  ('611', '6', 'Garabito'),
  ('612', '6', 'Monteverde'),
  ('613', '6', 'Puerto Jiménez'),
  ('701', '7', 'Limón'),
  ('702', '7', 'Pococí'),
  ('703', '7', 'Siquirres'),
  ('704', '7', 'Talamanca'),
  ('705', '7', 'Matina'),
  ('706', '7', 'Guácimo');

-- Existing shops first: one whose canton is not official stops the migration, and none of it applies.
DO $$
DECLARE
  n bigint;
  which text;
BEGIN
  SELECT count(*), string_agg(format('%s (shop %s)', s."canton", s."id"), ', ' ORDER BY s."canton")
    INTO n, which
  FROM "shops" s WHERE NOT EXISTS (SELECT 1 FROM "cantons" c WHERE c."code" = s."canton");
  IF n > 0 THEN
    RAISE EXCEPTION 'shops: % row(s) hold a canton that is not an official code (rule shops_canton_fkey): %. Set each to its code from src/lib/costa-rica.ts in the SQL editor (UPDATE shops SET canton = ''<code>'' WHERE id = ''<shop>''), then mark this migration rolled back and deploy again (docs/deploy.md, section 5).', n, which;
  END IF;
END
$$;

CREATE INDEX "shops_canton_idx" ON "shops"("canton");

ALTER TABLE "shops" ADD CONSTRAINT "shops_canton_fkey" FOREIGN KEY ("canton") REFERENCES "cantons"("code") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "provinces" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "cantons" ENABLE ROW LEVEL SECURITY;
