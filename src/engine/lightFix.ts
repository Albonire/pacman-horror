// Atenuacion de luces con radio de nucleo.
//
// La atenuacion fisica 1 / d^2 de three diverge al acercarse a una superficie: con la linterna a menos de
// un metro de un muro, la pared se quema (luz mil veces mas fuerte que a tres metros), el bloom la
// extiende por toda la pantalla y se ve un lavado amarillo plano. Sumar un radio de nucleo a la distancia
// mantiene la curva practicamente igual a media y larga distancia y la acota de cerca.
//
// Debe importarse antes de compilar el primer material (game.ts lo hace al cargarse).

import * as THREE from "three";

/** Distancia (u) que se suma a la distancia real a la luz antes de elevar al exponente de caida. */
export const LIGHT_CORE = 0.7;

let applied = false;

export function applyLightFalloffFix(): void {
  if (applied) return;
  const chunk = THREE.ShaderChunk.lights_pars_begin;
  const needle = "1.0 / max( pow( lightDistance, decayExponent ), 0.01 )";
  if (!chunk.includes(needle)) return; // otra version de three: se deja la atenuacion estandar
  THREE.ShaderChunk.lights_pars_begin = chunk.replace(
    needle,
    `1.0 / max( pow( lightDistance + ${LIGHT_CORE.toFixed(2)}, decayExponent ), 0.01 )`,
  );
  // haz de una linterna real en vez de un cono con borde suave: nucleo caliente, corona debil y derrame tenue.
  // Solo hay un foco en la escena (la linterna), asi que se puede cambiar el chunk para todos.
  const spot = "return smoothstep( coneCosine, penumbraCosine, angleCosine );";
  if (THREE.ShaderChunk.lights_pars_begin.includes(spot)) {
    THREE.ShaderChunk.lights_pars_begin = THREE.ShaderChunk.lights_pars_begin.replace(spot, `
      float r2 = clamp( ( 1.0 - angleCosine ) / ( 1.0 - coneCosine ), 0.0, 1.0 );
      float r = sqrt( r2 );
      return 0.78 * max( 0.0, exp( - r2 * 7.0 ) - 0.0009 ) + 0.22 * ( 1.0 - smoothstep( 0.62, 1.0, r ) ) + 0.05 * exp( - pow( ( r - 0.56 ) / 0.07, 2.0 ) ) * step( coneCosine, angleCosine );`);
  }
  applied = true;
}

applyLightFalloffFix();
