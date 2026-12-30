// Avisos en pantalla. Los que explican algo que ya se ve o se oye salen solo las primeras veces (`times`, y se recuerdan entre
// partidas): despues el laberinto habla por si mismo. Que te cuenten el susto lo mata.

export interface Notice {
  text: string;
  secs: number;
  tone: "info" | "warn" | "good";
  /** Cuantas veces se ensena en total. Sin limite si no se pone. */
  times?: number;
}

const n = (tone: Notice["tone"], secs: number, text: string, times?: number): Notice => ({ text, secs, tone, times });

export const NOTICES = {
  exit: n("good", 4, "SALIDA ABIERTA. Corre."),
  extraLife: n("good", 2.4, "¡Vida extra!"),
  power: n("good", 2.5, "¡PODER! Devóralos", 3),
  powerEnd: n("warn", 1.6, "El poder se agota", 3),
  fruit: n("info", 2.2, "Ha aparecido: ", 3),
  energy: n("good", 1.8, "Energía recuperada", 2),
  exhausted: n("warn", 1.8, "Sin aliento", 3),
  batteryLow: n("warn", 1.6, "Batería baja", 3),
  batteryDead: n("warn", 2.4, "Sin batería: la luz se apaga", 3),
  battery: n("good", 1.8, "Pila: la linterna se recarga", 2),
  static: n("info", 5, "El Estático no se mueve mientras lo miras con luz. Si apartas la vista, se lanza.", 2),
  switch: n("info", 2.4, "La luz vuelve unos segundos", 2),
  switchHeard: n("warn", 2.4, "La luz vuelve... y algo te oyó", 4),
  tapeHeard: n("warn", 2.4, "La cinta suena... y algo la ha oído", 3),
  gasp: n("warn", 1.6, "Te falta el aire", 2),
  hideSeen: n("warn", 2.6, "¡Te vieron esconderte! Sal o prepárate", 5),
  hidelocker: n("info", 2.6, "En el armario: mantén el pulso con [Espacio]", 2),
  hidevent: n("info", 2.6, "Conducto bajo: discreto · mantén el pulso con [Espacio]", 2),
  hidetable: n("info", 2.6, "Bajo la mesa: vista amplia · mantén el pulso con [Espacio]", 2),
  bite: n("good", 1.6, "Los dientes lo aturden", 2),
  biteMiss: n("warn", 1.2, "Muerdes el aire", 2),
  steam: n("warn", 2, "¡Fuga de vapor a presión!", 2),
  steamHurt: n("warn", 1.8, "El vapor hirviendo te ahoga y empaña la vista", 2),
  zoneFlicker: n("warn", 2.2, "Sobrecarga en el sector: las luces tiemblan...", 2),
  zoneBlackout: n("warn", 3.4, "Apagón general de zona: busca el interruptor [E]", 3),
  mazeShift: n("info", 2.8, "El laberinto se ha retorcido a tus espaldas...", 2),
} satisfies Record<string, Notice>;

export type NoticeId = keyof typeof NOTICES;

/** Segundos que han de pasar para que un aviso con limite se repita: dos seguidos no ensenan mas que uno. */
export const NOTICE_GAP = 40;

/** Con el dedo no hay teclas: se nombra el boton que se ve en pantalla. */
export const forTouch = (text: string): string => text.replace("[Espacio]", "el botón LATIDO").replace(" [E]", " y toca USAR");
