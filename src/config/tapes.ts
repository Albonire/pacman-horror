// Cintas de audio repartidas por los niveles (3 por ala). Contadas en orden, explican que es el laberinto,
// quienes fueron los cuatro fantasmas y que papel juega de verdad el que las recoge.

import { CAMPAIGN, type ThemeId } from "./campaign";

export interface Tape { id: string; theme: ThemeId; index: number; who: string; title: string; text: string }

const RAW: Record<ThemeId, [who: string, title: string, text: string][]> = {
  offices: [
    ["BRUNO", "PRIMER DÍA", "Nos contrataron para revisar una máquina que nadie recuerda haber encargado. Somos cuatro. La sala donde está la máquina no sale en el plano del edificio."],
    ["PETRA", "LOS PUNTOS", "Hay bolitas de luz en el suelo, una en cada baldosa, en fila. Claudio tocó una y estaba tibia. Al volver del descanso faltaba la mitad."],
    ["ÍÑIGO", "EL ZUMBIDO", "He medido el zumbido: 60 hercios exactos. No viene de los tubos. Si apago los tubos, sigue. Si me tapo los oídos, sigue."],
  ],
  pool: [
    ["PETRA", "LAS ESCALERAS", "Bajamos una planta y encontramos una piscina. Bruno dice que es imposible, que encima está el aparcamiento. El agua no moja."],
    ["CLAUDIO", "WAKA", "Alguien mastica en la oscuridad. Rápido, abre, cierra, abre, cierra. No para nunca. Cuando nos quedamos quietos se acerca."],
    ["BRUNO", "FALTA UNO", "Contamos las luces del suelo cada hora. Cuando se acaban en una planta, la puerta del fondo se abre sola. Hemos decidido que no deben acabarse."],
  ],
  arcade: [
    ["ÍÑIGO", "HI-SCORE", "Todas las máquinas tienen la misma tabla de récords. Diez nombres. Los nueve primeros están tachados. El décimo cambia según quién mire."],
    ["CLAUDIO", "LO HE VISTO", "Es redondo y amarillo, del tamaño de un niño. Tiene una boca que le parte la cara en dos. Me miró y no me hizo nada. Siguió comiendo."],
    ["PETRA", "LA IDEA", "No le gustan las sábanas. No sé por qué. Bruno se echó una por encima para taparse del frío y la cosa salió corriendo. Hemos cogido cuatro del almacén."],
  ],
  boiler: [
    ["BRUNO", "TURNOS", "Nos turnamos por los pasillos. Uno lo sigue por detrás, otra le corta el paso. No queremos hacerle daño. Solo queremos que no llegue a la puerta."],
    ["ÍÑIGO", "LOS ORBES", "Se comió una de las luces grandes y entonces fue al revés: corrió él hacia nosotros. Lo que vuelve al centro cuando te alcanza no es el cuerpo. Solo los ojos."],
    ["CLAUDIO", "QUIETO", "He descubierto que si me quedo inmóvil mientras me alumbra, pasa de largo. El problema es cuando deja de mirarme. Me entran unas ganas horribles de correr."],
  ],
  ward: [
    ["PETRA", "LA TELA", "Ya no me la puedo quitar. No hay costura entre la sábana y yo. A Bruno le pasa lo mismo. No lo hemos hablado."],
    ["ÍÑIGO", "PACIENTES", "Hay camillas con nuestros nombres y fechas de hace cuarenta años. La mía dice: ingresa por miedo a la oscuridad. Alta: nunca."],
    ["BRUNO", "OTRA VEZ", "Ha muerto. Lo hemos atrapado entre los cuatro. Y al rato ha vuelto a aparecer al principio del pasillo, mirando hacia aquí, con una vida menos. Le quedan más."],
  ],
  stomach: [
    ["CLAUDIO", "LAS PAREDES", "Las paredes laten. Creo que el laberinto es la parte de dentro. Todo lo que él se come acaba aquí abajo, y aquí abajo estamos nosotros."],
    ["PETRA", "NO ABRAS", "Si estás oyendo esto es que ya has recogido las otras. Mírate las manos. No tienes. Llevas la luz en la boca. Por favor, no te comas la última."],
    ["LOS CUATRO", "ÚLTIMA CINTA", "No te perseguimos a ti. Guardamos la puerta. Fuera hay gente, y tú siempre, siempre tienes hambre."],
  ],
};

export const TAPES: Tape[] = CAMPAIGN.flatMap((lv) =>
  RAW[lv.theme].map(([who, title, text], index) => ({ id: tapeId(lv.theme, index), theme: lv.theme, index, who, title, text })),
);

export function tapeId(theme: ThemeId, index: number): string { return `${theme}-${index}`; }
export function findTape(theme: ThemeId, index: number): Tape | undefined { return TAPES.find((t) => t.theme === theme && t.index === index); }
/** Que cintas de un ala ya estan archivadas. */
export function ownedTapes(theme: ThemeId, owned: readonly string[]): boolean[] {
  return RAW[theme].map((_, i) => owned.includes(tapeId(theme, i)));
}
