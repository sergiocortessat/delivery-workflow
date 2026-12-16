# El script de comprobaciones

Lee esta referencia cuando el ciclo pida las comprobaciones del script o necesites saber qué ejecuta, cómo leer su JSON o qué significa su código de salida. El script está en `<carpeta de esta skill>/scripts/checks.mjs` y se lanza desde la raíz del repositorio. Lo lanza el orquestador del ciclo; con `fail` antes del `code-tester`, el `code-tester` no se lanza y la ronda falla.

## De dónde salen los comandos

- `AGENTS.md`, sección `## Comandos`:
  - `- Lint:` el linter.
  - `- Formato:` el formateador en modo comprobación: el comando que no reescribe ficheros.
  - `- Tests:` la suite.
  - `- Instalar:` cómo instalar el proyecto. Se pregunta y se escribe, pero el script no la ejecuta.
- `docs/ARCHITECTURE.md`, línea `- Comando:` las fronteras. Si trae varias, vale la primera con un comando.
- `no hay`, `Por decidir` y un `AGENTS.md` sin sección `## Comandos` o sin esas líneas cuentan como «sin comando»: esa comprobación es `missing` y no falla el veredicto.

Orden de ejecución: lint, formato, fronteras, tests. Cada comando se lanza desde la raíz del repositorio.

## Órdenes

- `run`: ejecuta las cuatro comprobaciones.
- `--only lint,format,boundaries,tests`: ejecuta solo las nombradas y solo ellas cuentan para el veredicto. Nombres separados por comas, en cualquier orden.
- `--timeout SEGUNDOS`: tiempo máximo por comando, 600 (10 minutos) por defecto. Agotado, esa comprobación es `fail` con el motivo «tiempo agotado».

## Salida

JSON por stdout, con las claves en inglés y los textos en español:

```json
{
  "verdict": "fail",
  "commands": [
    { "name": "lint", "status": "pass", "duration": 812 },
    { "name": "format", "status": "fail", "duration": 401, "lines": ["error: algo falló"] }
  ]
}
```

- `verdict`: `fail` si alguna comprobación falla; `pass` si hay comandos y ninguno falla; `none` si no hay ninguno (todas `missing`). Con `none`, el JSON lleva además `"message": "sin comandos"`.
- `commands`: una entrada por comprobación elegida, en orden de ejecución.
  - `name`: `lint`, `format`, `boundaries` o `tests`.
  - `status`: `pass`, `fail` o `missing`.
  - `duration`: milisegundos que tardó el comando; 0 en `missing`.
  - `lines`: solo en `fail`. Como mucho las 20 líneas finales de su salida, sin códigos de color y con los secretos redactados: una línea con un secreto se cambia por `[redactado: tipo]`. Con el tiempo agotado es `["tiempo agotado"]`; un comando que no se pudo lanzar lleva su error en las líneas.

## Códigos de salida

- 0: veredicto `pass` o `none`.
- 1: veredicto `fail`.
- 2: error de uso (orden desconocida, `--only` o `--timeout` sin valor válido). Nombra el problema en stderr y no ejecuta nada.

El script no instala nada, no reescribe ficheros, no hace commit y no lee el `.env`.
