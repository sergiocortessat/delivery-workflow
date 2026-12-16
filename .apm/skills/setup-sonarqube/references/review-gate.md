# Revisión con el gate

`gate` permite que `review-pr` compruebe SonarQube local antes de lanzar los revisores IA. Compara los problemas abiertos con las líneas añadidas por la pull request y separa los graves de los demás.

Desde la raíz del proyecto:

```sh
node "<carpeta de esta skill>/scripts/setup-sonarqube.mjs" gate --base BASE --head HEAD [--timeout SEGUNDOS]
```

`--base` y `--head` son obligatorios. `--timeout` acepta de 1 a 300 segundos, con 300 como valor predeterminado. Estas tres opciones solo se aceptan con `gate`.

## Qué comprueba

1. **SonarQube está activado.** `sonar-project.properties` y `docker-compose.sonarqube.yml` deben existir con la marca de la skill y conservar el hash generado. Si faltan o se editaron, el resultado indica que no está disponible y recomienda ejecutar `apply`.
2. **La copia corresponde a la revisión.** `git rev-parse HEAD` debe coincidir con `--head` (se acepta un prefijo de al menos siete caracteres). Si no coincide, el gate no analiza una copia distinta de la que se revisa.
3. **El preflight está listo.** Comprueba `SONAR_TOKEN` en el entorno o en `.env`, `sonar.projectKey`, que el servidor local esté `UP`, que el token sea válido y pueda ver el proyecto, y que Docker y `docker compose` estén disponibles. No arranca el servidor ni imprime el token.
4. **Ejecuta el análisis.** Lanza el scanner con `docker compose` y pasa el token solo en el entorno del scanner. Elimina antes el `report-task.txt` anterior para no reutilizar un informe viejo.
5. **Espera el informe.** Lee el `ceTaskId` del nuevo `report-task.txt` y consulta el estado hasta `SUCCESS`. Los estados pendientes se vuelven a consultar; un estado fallido, una respuesta inválida, la falta del informe o el vencimiento del timeout dejan SonarQube como no disponible, sin resultados parciales.
6. **Filtra por el diff.** Obtiene `git diff --unified=0 BASE...HEAD`, consulta los problemas abiertos del proyecto por páginas y conserva solo los que coinciden con un fichero y una línea añadida. En renombres, atribuye el problema a la ruta nueva.
7. **Clasifica los hallazgos.** Cada elemento incluye fichero, línea, regla y mensaje. `blocking` contiene los graves y `other`, los demás problemas coincidentes.

El timeout limita la espera del procesamiento del informe; no fija la duración total del análisis. En un proyecto mediano, el análisis suele tardar de 30 segundos a 2 minutos. La primera ejecución puede tardar más.

## Por qué solo cuentan líneas añadidas

El servidor puede conservar problemas de análisis anteriores. El gate bloquea únicamente los problemas abiertos cuya línea pertenece al diff de la pull request; no atribuye a ese cambio deuda que ya estaba en otras líneas. Así, el resultado se limita al código que introduce la revisión.

## Gravedad y severidades

El resultado agrupa los hallazgos en `blocking` y `other`. El código usa `severity` cuando el servidor devuelve la escala antigua; si esa propiedad falta, toma el impacto de mayor severidad de la escala nueva. No convierte una escala en otra.

| Escala antigua | Escala de impactos nueva | Clasificación del gate |
| --- | --- | --- |
| `BLOCKER`, `CRITICAL` | `HIGH` | Grave (`blocking`) |
| `MAJOR`, `MINOR`, `INFO` | `MEDIUM`, `LOW`, `INFO` | No grave (`other`) |

Un resultado disponible con al menos un elemento en `blocking` termina con código 1. Los hallazgos en `other`, un resultado disponible sin graves y SonarQube no disponible terminan con código 0. Un uso incorrecto, como omitir `--base` o `--head`, termina con código 2.
