# PAC-MAN UMBRAL

Terror en primera persona. Eres Pac-Man, atrapado en un laberinto que no debería existir: devora todos los nodos para abrir la salida, pero los fantasmas ya saben dónde estás.

Casi todo es procedural: texturas, modelos, música, respiraciones y la mayor parte de los sonidos se generan en el navegador (three.js + Web Audio). Se suman tres recursos grabados o generados por el autor que viven en `assets/` y se incrustan en la compilación: el grito del susto de muerte, el ambiente del menú (ambos de ElevenLabs) y las cuatro caras de los fantasmas. La compilación es un único `index.html`.

> Aviso: contiene luces parpadeantes, sonidos fuertes, sustos repentinos y efectos de imagen intensos. Al abrir el juego se ofrece una advertencia y la opción "Sustos reducidos"; en Ajustes hay cuatro niveles:

- **Completos**: todo.
- **Sin caras**: lo mismo, pero ninguna cara llena la pantalla, tampoco al morir.
- **Reducidos**: pocas caras, más breves y tenues, y sin los sustos de apagón ni de linterna estroboscópica.
- **Mínimos**: solo figuras y ruidos lejanos o dudosos, menos a menudo, y una muerte más corta, sin cara y sin grito.

## Cómo jugar

| Acción | Control |
| --- | --- |
| Moverse (relativo a donde miras) | `W` `A` `S` `D` o flechas |
| Mirar | Ratón (clic para capturarlo) |
| Interactuar (esconderse, palanca, cinta, salir) | `E` o `Intro` |
| Girar con teclado | `Q` (en modo "solo teclado" también `E`, `←` `→`, y `R` `V` para inclinar) |
| Mirar por encima del hombro (sin desviar el paso) | `Z` |
| Correr | `Shift` (gasta aliento; los fantasmas oyen los pasos rápidos) |
| Ecolocalización (mapa y entidades) | `Espacio` o clic derecho, mantener; frena el paso. Dentro de un armario, `Espacio` contiene el aliento |
| Linterna "Resplandor" | `F` (gasta batería y congela al Estático, pero con ella te ven desde lejos) |
| Cámara 1ª / 3ª persona | `C` |
| Morder (aturde al fantasma de enfrente, gasta aliento) | `X` o clic izquierdo |
| Silenciar | `M` |
| Pausa | `Esc` o `P` |

El primer clic o toque dentro del juego pide pantalla completa (se puede desactivar en Ajustes). Si el navegador no concede el control del ratón, el juego cambia solo al modo teclado. Está pensado para ordenador (teclado y ratón). En pantallas táctiles aparecen un joystick a la izquierda, giro con el dedo a la derecha y botones.

El campo de visión de Ajustes es horizontal (por defecto 90 grados).

Rendimiento: la calidad baja renderiza al 70 % de la resolución, sin MSAA, sin sombras y con materiales sencillos. Además, la resolución dinámica (Ajustes) baja sola la nitidez de render cuando el equipo no sostiene unos 38 fps y la sube de nuevo cuando sobra margen; si en el mínimo sigue lento, baja un escalón de calidad y lo avisa. Los materiales se compilan al cargar el nivel, no a mitad de partida: la carga tarda algo más, a cambio de que no haya tirones la primera vez que sale un fantasma asustado, la fruta o un escondite.

### Reglas

- Devora todos los nodos para abrir la salida y llega a ella. Cada nodo se come al cruzar su celda por cualquier sitio, también pegado a una esquina, y no vuelve a salir: cuando el laberinto cambia a tu espalda solo se cierran pasillos que ya limpiaste.
- Los 6 orbes grandes (pellets) asustan a los fantasmas: huyen, puedes comértelos y el combo suma 200, 400, 800 y 1600.
- La fruta aparece al 33 % y al 66 % de los nodos y restaura aliento y batería. Cada nivel tiene la suya: ojo, fresa con dientes, cereza, manzana, melón podrido y llave.
- Vida extra a los 10 000 puntos base.
- **Racha**: comer nodos sin parar sube un multiplicador de x1 a x5 (a los 12, 28, 48 y 75 nodos). Si pasas 2,6 s sin comer, se pierde. Escondido se congela.
- **Por un pelo**: escapar de un fantasma que te perseguía a menos de una celda da puntos, aliento y mantiene la racha.
- **A oscuras**: con la linterna apagada te ven desde mucho más cerca, y los que aún no te han visto ni oído solo saben por qué zona andas. Correr te delata igual. El ojo junto a la linterna indica cuánto destacas.
- **Cintas**: tres grabadoras por nivel, con un piloto rojo. Suenan en alto al recogerlas y atraen a los fantasmas. Se releen en el Archivo del menú.
- **Rango**: cada nivel se puntúa de D a S según muertes, tiempo y juego. El mejor queda guardado en la selección de nivel.
- El mordisco (`X`) aturde unos 1,7 s al fantasma que tienes delante (a menos de ~2 u, con línea de visión): no se mueve ni mata. Cuesta aliento y tarda 4,5 s en recargarse. Si el fantasma está asustado, se lo come.
- Los fantasmas cercanos con línea de visión se abalanzan en línea recta: pegarse a una esquina de la celda no sirve de escondite.
- Hay zonas oscuras (2 a 4 por nivel) sin luminarias: solo te queda la linterna. Las pilas del suelo la recargan (+45 %). Las cajas de fusibles de su borde (`E`) encienden la zona 14 s, pero el chasquido se oye por el sector y alerta a los fantasmas cercanos.
- Los armarios (`E`) sirven de escondite. Dentro ves el mundo a través de los listones de la puerta y no tienes linterna. Cada fantasma acumula sospecha sobre el armario mientras ve su puerta de cerca: más rápido cuanto más cerca, con luz y si te vio (0,7) o te oyó (0,4) entrar. A 1 abre la puerta. Mantén `Espacio` para contener el aliento: la sospecha sube un 65 % más despacio, pero gasta aliento y, si se acaba, jadeas, el jadeo se oye y los fantasmas cercanos vienen a mirar. Los fantasmas que te pierden cerca de un armario lo revisan.
- Al abrirse la salida, las lámparas se apagan y vuelven en una ola que sale de donde estás, aparece una flecha tenue arriba del centro y un pulso grave suena desde su dirección (los dos se apagan a menos de 6 celdas). El estruendo atrae a los fantasmas a donde comiste el último nodo: en Normal, a los que estén a 14 celdas de pasillo o menos; en Pesadilla, a 24; en Muerte súbita, a todos, y en Aprendiz, a ninguno.
- Si te atrapan, reapareces en la celda segura más cercana al lugar de la muerte (a 8 celdas o más de las guaridas y fuera de zonas oscuras) con la linterna al 60 % como mínimo.
- Un fantasma peligroso cerca hace titilar tu linterna y las luces del pasillo, salvo que se acerque en silencio.
- Los mapas están más oscuros: hay menos luz de relleno, más luminarias muertas y más niebla. La linterna se atenúa sola cerca de las paredes para no quemar la imagen.
- Al morir, el fantasma te muestra su cara, el grito dura unos cinco segundos y la pantalla se va oscureciendo mientras se cierran los párpados, hasta quedar en negro. No hay destellos blancos.
- Si te atrapan, reapareces con unos segundos de protección y los fantasmas vuelven a dormir. Los nodos comidos no se reponen.
- Hay un túnel continuo en la fila central que conecta ambos bordes del mapa.

### El miedo

Un director decide cuándo puede pasar algo. Sigue un ciclo de calma, sospecha, golpe y alivio, porque un susto solo funciona si antes hubo calma:

- **Sospecha**: cosas pequeñas y dudosas. Una lámpara que cae, un paso de más cuando te paras, un contacto falso en el sonar, unas letras que se escriben solas en la pared. Mientras dura, las luces bajan y crece un roce grave. Una de cada cuatro no trae nada, para que nunca se sepa.
- **Golpe**: alguien se asoma a una esquina, te sigue mientras no miras, cuelga del techo o pasa bajo unas lámparas que se van apagando. Solo tres de los quince son caras a pantalla completa, con al menos 100 segundos entre una y otra.
- **Una persecución de verdad cuenta como golpe**: el director se aparta mientras dura y después deja descansar.

Nada de lo que hace el director mata, y ningún susto termina en blanco: acaban a oscuras. Elige según lo que estés haciendo (escondido, a oscuras, con el sonar abierto, mirando atrás) y evita lo que hayas visto en los últimos tres minutos.

Cada nivel tiene además su **llamada**, un sonido que se repite desde otro pasillo y se calla cuando te acercas: un teléfono, algo que sale del agua, la música de una máquina que se queda sin pila, golpes de socorro en una tubería, un monitor cardíaco, un estómago que traga.

### Los fantasmas

| Fantasma | Comportamiento |
| --- | --- |
| El Acechador | Persigue siguiendo el rastro del jugador desde atrás; se acelera cuando quedan pocos nodos |
| La Emboscadora | Apunta al próximo cruce por delante de ti, y si no te ve, a donde habrías ido desde que te perdió |
| El Resonador | Flanquea usando la posición del Acechador, oye tus pasos rápidos y, si otro ya te tiene encima, te corta la huida |
| El Estático | Se congela mientras lo miras con la linterna encendida; al apartar la vista se lanza |

Al descubrirte, un fantasma se queda mirándote un instante antes de lanzarse: 0,8 s en Aprendiz, 0,6 s en Normal y unos 0,4 s en Pesadilla y Muerte súbita. Cerca de la mitad de las veces lo hace sin un solo ruido.

Cuando varios te ven se reparten el trabajo: uno aprieta de frente y los demás se adelantan a tu siguiente cruce. Los que te pierden de vista recuerdan unos segundos tu última posición y dirección y luego peinan la zona.

Los fantasmas peligrosos alternan periodos ruidosos (pasos arrastrados, estertor, gruñido si están muy cerca) y periodos de silencio en los que no suena nada, no se enciende el pulso de miedo hasta que están a unas 4 celdas y la linterna no titila hasta que están casi encima. Nunca sabes cuál de los dos tienes detrás; el sonar (`Espacio`) sigue mostrándolos.

Los fantasmas empiezan dormidos como estatuas. Despiertan por tiempo, por nodos devorados o si te acercas demasiado con línea de visión. Alternan fases de dispersión y persecución.

### Niveles

1. Oficinas amarillas
2. Las piscinas
3. Salón recreativo
4. El subsuelo
5. El sanatorio
6. El hambre (nivel final)

Cada nivel tiene su laberinto generado (semilla fija), su textura, iluminación, decoración, props con colisión, marcas de pared (sangre, manos, arañazos, pintadas, carteles o neones) y su ritmo de fantasmas. Las marcas se reparten por los tramos lisos de muro sin tapar puertas ni quedar detrás de los muebles.

### Descenso

Pisos generados que no terminan. Entre uno y otro se ofrecen tres pactos: cada uno da una ventaja y cobra un precio, y se acumulan. Superar un piso sin morir devuelve una vida, y cada tercer piso también (máximo seis). "El de hoy" usa los mismos pisos y los mismos pactos para todos durante el día, siempre en Normal.

Referencia con el bot evasivo (20 partidas en Normal, pactos incluidos): 4,3 pisos de media, entre 2 y 7. El bot no se esconde, no muerde y no apaga la linterna.

### Dificultades

| Modo | Vidas | Notas |
| --- | --- | --- |
| Aprendiz | 5 | Fantasmas más lentos, poder más largo, persecuciones cortas |
| Normal | 4 | La experiencia pensada |
| Pesadilla | 3 | Fantasmas más rápidos y certeros, un fantasma extra |
| Muerte súbita | 1 | Pesadilla sin segunda oportunidad |

La puntuación se multiplica según la dificultad. El progreso, los récords y los ajustes se guardan en `localStorage`.

### Calibración con jugador automático

Niveles completados por un bot evasivo (6 partidas con semilla fija por celda). El bot no usa el mordisco, las pilas, los armarios ni los interruptores, así que es un suelo de dificultad, no un jugador medio.

| Modo | Nivel 1 | Nivel 2 | Nivel 3 | Nivel 4 | Nivel 5 | Nivel 6 |
| --- | --- | --- | --- | --- | --- | --- |
| Aprendiz | 6/6 | 5/6 | 6/6 | 5/6 | 5/6 | 6/6 |
| Normal | 5/6 | 3/6 | 3/6 | 2/6 | 0/6 | 0/6 |
| Pesadilla | 6/6 | 2/6 | 0/6 | 0/6 | 0/6 | 0/6 |
| Muerte súbita | 1/6 | 0/6 | 0/6 | 0/6 | 0/6 | 0/6 |

Se reproduce con `BALANCE=1 npx vitest run src/sim/balance.test.ts`.

### Arquitectura

```
src/sim      simulación pura y determinista (laberinto, jugador, fantasmas, reglas, bot)
src/engine   motor three.js: juego, vistas de nivel/fantasmas/Pac-Man, sustos, postproceso, entrada
src/gfx      generación procedural de texturas, caras y temas visuales
src/audio    síntesis Web Audio: ambiente, respiración, voces, latido, gritos, mezcla
src/config   constantes, dificultades, campaña, descenso y cintas
src/ui       pantallas y HUD en React
```

El director de sustos está partido en tres piezas de `src/engine`: `pacing.ts` dice cuándo, `scripts.ts` qué (cada susto es un guion que comprueba si hay sitio) y `stage.ts` pone la tramoya (figuras, luces, sonido y dónde caben). `director.ts` solo elige.

## Límites conocidos de la verificación

- El render se ha comprobado con capturas en Chromium sin GPU (SwiftShader). No se ha medido el rendimiento en una GPU real; la opción "Calidad gráfica" (alta, media, baja) reduce sombras, bloom y resolución.
- El audio se verificó con renderizado offline y análisis espectral (niveles y posición estéreo), no escuchándolo en altavoces ni en el equipo de quien reportó los cortes de sonido. Ese corte no se pudo reproducir en el entorno de pruebas: se endureció el motor (ver "Sonido que se corta") y se añadió un registro de vuelo para identificar la causa si persiste.
- La calibración de dificultad usa un bot, no jugadores humanos: los números de la tabla son una referencia relativa, no una promesa de lo que sentirá cada persona.

## Desarrollo

```bash
npm install
npm run dev        # servidor de desarrollo
npm run build      # genera dist/index.html (archivo único)
npm run typecheck  # tsc --noEmit
npm test           # pruebas de lógica con vitest
npm run smoke      # prueba E2E sobre dist/ (requiere `npm run build` y Playwright con Chromium, que no es dependencia)
node scripts/smoke.mjs juego   # solo una parte: juego, audio o descenso
AUDIT=1 npx vitest run src/sim/ghostaudit.test.ts   # tabla de la IA de cada fantasma
```

### Sonido que se corta

El motor de audio se vigila a sí mismo cada segundo: reanuda el contexto si el navegador lo detiene, reconstruye el grafo sobre el mismo contexto si la salida queda muda o con NaN, y restaura cualquier ganancia que se salga de su valor (`Synth.heal`). Si el reloj de audio se para, el contexto nuevo se crea en el siguiente clic o tecla, nunca desde un temporizador, porque los navegadores móviles lo dejarían bloqueado. Para reducir la carga del hilo de audio, las capas continuas actualizan sus parámetros a 10 Hz y solo si cambian más de un 2 %, y los sonidos frecuentes o pesados (pasos, waka, latido, respiración, jadeos, susurros, despertares, sustos, ruidos de ambiente y la parte sintética del grito de muerte) se pre-renderizan una vez con `OfflineAudioContext` y se reproducen con dos o tres nodos. Sintetizada en vivo, una sola frase susurrada son unos 85 nodos, y suena justo cuando te persiguen.

El registro cuenta los saltos del reloj de audio respecto al reloj real (`hc=`: más del 15 % en intervalos de ~1 s). Es una señal de que el hilo de audio del sistema se retrasa. El motor no cambia el buffer por su cuenta: en un equipo real (Linux, PipeWire) un buffer de 0,2 s subió la latencia de salida de ~0,07 s a ~0,53 s sin eliminar los saltos. Desde el panel F9 se puede elegir a mano "Buffer corto" (por defecto), "Buffer medio" (0,1 s) o "Buffer largo" (0,2 s); la elección se recuerda en `localStorage` (`umbral.audio.latency.v2`).

Si el sonido vuelve a fallar, pulsa **F9** en el juego: abre el registro de vuelo del audio (una línea por segundo con el estado del contexto, latencias, ganancias, nodos y llamadas a parámetros por segundo, tareas largas del hilo principal y los eventos de pausa, visibilidad, pantalla completa, cambios de dispositivo y reconstrucciones). El registro se guarda en el navegador y sobrevive a la recarga: tras recargar, F9 muestra también el de la sesión anterior, con un botón "Copiar" para pegarlo en un informe.

Con `?debug` en la URL el motor se expone como `window.__umbral`: `__umbral.audio.diag()` (estado del contexto de audio, reloj y reconstrucciones), `__umbral.perfStats()` (percentiles de tiempo de frame y escala de resolución) y `__umbral.director.debugTrigger("peek")` (lanza un susto concreto si hay sitio; la lista está en `debugKinds`).
