// node --test tools/fetch-aip-es.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import { activityItems, compactDms, hoursOnly, limits, obstacleItems, parseCsv, wefDate } from "./fetch-aip-es.mjs";

test("CSV : guillemets, points-virgules et retours à la ligne dans un champ", () => {
  assert.deepEqual(parseCsv('\uFEFFa;b\r\n1;"x; ""y""\nz"\r\n'), [{ a: "1", b: 'x; "y"\nz' }]);
});
test("coordonnées", () => {
  assert.ok(Math.abs(compactDms("384024.1718N") - 38.673381) < 1e-5);
  assert.ok(Math.abs(compactDms("0012443.6229W") + 1.412117) < 1e-5);
  assert.equal(compactDms("386024N"), null);
  assert.equal(compactDms(""), null);
});
test("date d'effet", () => {
  assert.equal(wefDate("06/12/2018"), "2018-12-06");
  assert.equal(wefDate("2026-10-01T00:00:00Z"), "2026-10-01");
  assert.equal(wefDate(""), null);
});
test("obstacles : mètres en pieds, balisage oui / non / non précisé, unité inconnue écartée", () => {
  const o = (light, uom = "m") => ({ ACCION: "NOCHANGE", Tipo_Type: "Antena/Antenna", Latitud_Latitude: "400000N", Longitud_Longitude: "0030000W", Elevacion_Elevation: "1000", Altura_Height: "100", UnidadMedida_UOM: uom, Iluminado_Lighting: light });
  assert.deepEqual(obstacleItems([o("Si/Yes"), o("No"), o(""), o("", "x")]), [[40, -3, 328, 3281, 0, 1], [40, -3, 328, 3281, 0, 0], [40, -3, 328, 3281, 0, 2]]);
  assert.deepEqual(obstacleItems([{ ...o("No"), ACCION: "DELETE" }]), []);
});
test("limites verticales", () => {
  assert.deepEqual(limits("SFC - 300 m AGL  MAA."), { lower: "SFC", upper: "984 ft (300 m) AGL" });
  assert.deepEqual(limits("2000 ft AGL - FL145"), { lower: "2000 ft AGL", upper: "FL 145" });
  assert.deepEqual(limits(""), { lower: null, upper: null });
});
test("remarques : seuls les horaires sortent, jamais un nom, un téléphone ou un courriel", () => {
  assert.equal(hoursOnly("HR: SR-SS; TEL: +34-600 000 000 (Nom Prénom); Email: x@example.com"), "SR-SS");
  assert.equal(hoursOnly("HR: 0700-2100 LT; Datos de contacto // Contact details:;TEL: +34-600 000 000"), "0700-2100 LT");
  assert.equal(hoursOnly("HR: TUE: 1500-1900 LT; SAT: 0900-2200 LT"), "TUE: 1500-1900 LT; SAT: 0900-2200 LT");
  assert.equal(hoursOnly("Jefe de vuelos // Chief of flight: Nom Prénom."), null);
  assert.equal(hoursOnly("HR: llamar a +34-600 000 000"), null);
  const [a] = activityItems([{ ACCION: "NOCHANGE", Tipo_Type: "Vuelo sin motor/Gliding", Identificador_Identifier: "LEFMGLD001", "Designación_Designation": "(AD) X", Coordenadas_Coordinates: "405319N 0041415W", LimitesVerticales_VerticalLimits: "", Explotador_Operator: "NOM PRENOM TEL: +34-600", Observaciones_Remarks: "" }]);
  assert.equal(a.kind, "soaring");
  assert.ok(!JSON.stringify(a).includes("NOM PRENOM"));
});
