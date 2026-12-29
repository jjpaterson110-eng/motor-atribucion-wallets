# Motor de atribución de wallets

En blockchain nadie tiene "una cuenta". Una misma persona o empresa reparte su plata en varias wallets, y nada en la cadena dice cuáles son del mismo dueño. Este proyecto intenta responder esa pregunta: **a partir de pistas parciales, ¿qué otras wallets controla este actor?**

Es lo mismo que venden empresas como Chainalysis o Arkham ("atribución de entidades"). A un banco o exchange le sirve para cumplimiento (KYT/AML), para seguir el dinero en un caso de fraude o para saber cuánto mueve de verdad una contraparte.

## De dónde salió

Lo construí después de un caso real en Solana. Tenía 2 wallets de un operador conocido y, en un panel de seguimiento, alcanzaba a ver solo el final de las direcciones de otras. Saqué los tokens que compraban las 2 conocidas, listé los compradores de uno de esos tokens y medí, para cada candidata, cuántos tokens compartía con las conocidas y con cuántos segundos de diferencia compraba.

Aparecieron las otras 3 wallets: compartían entre el 85 % y el 87 % de sus tokens y compraban con 4 a 6 segundos de diferencia. Sus terminaciones coincidían con las del panel.

En el camino aprendí dos cosas que ahora el motor resuelve solo:

- Las wallets que parecían "unir" al grupo eran de servicio (relés de la plataforma, exchanges, repartidores). Si no se sacan, cualquier cliente del mismo servicio parece relacionado.
- Leer una dirección en una captura borrosa falla (una B se confunde con un 8). Por eso la dirección leída es solo una pista más, nunca basta por sí sola.

El caso real no se publica. La demo reproduce la misma situación con datos inventados.

## Qué hace

Le das cualquier combinación de estas pistas:

- un token que el actor compró,
- una ventana de tiempo aproximada ("entre 14:02 y 14:06"),
- un monto aproximado (`2.5±20%`),
- el inicio o el final de una dirección, tal como se vio en una pantalla,
- wallets que ya sabes que son suyas.

Te devuelve las candidatas ordenadas, con un puntaje de 0 a 100 y el porqué de cada punto. Lo que más pesa es la coordinación (qué compra y con cuántos segundos de diferencia), porque es lo más difícil de que pase por casualidad.

## La demo

```text
$ npm run demo

Candidatas: 25 | confianza alta: 3 | media: 1 | descartadas: 21

  #  wallet     puntaje  nivel  coincid  separac
  1  4kQn…7vRe     99.1  alta      86 %      4 s
  2  y74w…Kx1o     98.6  alta      85 %      4 s
  3  Vhoc…8mQz     98.5  alta      86 %      4 s
  4  krQ6…5Zxc     63.6  media     78 %  1,9 min
```

Las 3 wallets escondidas salen arriba, incluso dos que el "panel" mostraba con un carácter mal leído. Un exchange y un relé que le mandaban plata al operador se descartan como servicios. Una wallet que termina igual que una pista también se descarta, porque casi no comparte tokens. Y una que copia las compras pero llega 2 minutos tarde queda en confianza media, no alta.

## Cómo correrlo

```bash
npm run demo   # sin clave ni internet
npm test       # 44 pruebas
```

Con datos reales necesitas una clave de Helius en `HELIUS_API_KEY` (ver `.env.example`). `node atribuir.mjs --ayuda` muestra todas las opciones.

## Límites

- Solo lee datos públicos. No firma ni mueve fondos.
- El resultado es una hipótesis para que una persona la verifique, no una prueba de quién es el dueño.
- Alguien que compre con retrasos al azar o tokens distintos en cada wallet lo engaña. Los bots rápidos pueden parecer coordinados.
- Si se cruza una wallet con una persona con nombre propio, eso ya es tratamiento de datos personales (Ley 1581 de 2012) y necesita una base legal.

---

Juan José Giraldo Aristizabal · Finanzas, EAFIT · [LinkedIn](https://www.linkedin.com/in/juan-jos%C3%A9-giraldo-aristizabal-8a795b229)
Construido con Node.js y con ayuda de agentes de IA (Claude Code). El método y los criterios salen de mi investigación.
