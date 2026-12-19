# Dorian's Hoard

Prototipo de investigación local que construye reflejos conversacionales de personas a partir de sus recuerdos, gustos, decisiones y formas de expresarse. La aplicación y sus iniciadores se llaman Self Hoard.

[Read in English](README.md)

![Una elección generada, con incertidumbre y recuerdos de apoyo](docs/media/reflection-demo.png)

*Aplicación real, persona ficticia y respuesta real de un modelo local. Muestra una integración, no la fidelidad a una personalidad.*

## Qué es

El prototipo conserva lo que le importaba a una persona, cómo sopesaba las alternativas, las excepciones a sus gustos y las frases que usaba con cada persona. Su archivo revisado aporta evidencias para preguntas sobre recuerdos, consejos y situaciones nuevas.

Self Hoard hace inspeccionables esos ingredientes. Un recuerdo conserva su fuente; una interpretación sigue siendo una interpretación; una muletilla conserva su contexto y frecuencia; una respuesta generada sigue siendo generada y nunca se incorpora sola a la biografía. Es un prototipo para un solo propietario en Windows y no pretende reproducir la conciencia ni un cerebro humano.

## Qué hace

**De la evidencia a la respuesta**
1. **Conservar las palabras.** Añade fuentes y fichas de recuerdo con extractos literales y atribución. Usa **Llevar al reflejo** en una afirmación confirmada para abrir su ficha vinculada y revisarla. Las afirmaciones del propietario, los recuerdos familiares y las interpretaciones de una IA siguen siendo distinguibles.
2. **Revisar a la persona representada.** Confirma recuerdos, criterios y ejemplos de expresión. Las muletillas, el humor, el ritmo y los gestos descritos pueden indicar relación, idioma, época, frecuencia, cuándo usarlos y cuándo evitarlos.
   En **Recuerdos y expresión → Analizar el ritmo de una transcripción**, carga un JSON con tiempos, elige hablante y guarda hasta ocho fragmentos con su cadencia y pausas estimadas en una ficha atribuida pendiente de revisión.
   **Descargar cadencia (JSON)** exporta las medidas de todas las muestras de ese hablante sin texto ni identificador.
   En **Mi archivo**, **Revisar pendientes** abre la primera afirmación y avanza al confirmar o corregir. **Siguiente pendiente** permite dejar una afirmación para más adelante.
3. **Hacer una pregunta situada.** «¿Le gustaría esto?», «¿Qué opción elegiría?», «¿Cómo lo analizaría?» o «Cuéntame una anécdota». **Conversar sobre esta ficha** abre una conversación nueva y da prioridad a esa ficha en la vista previa.
4. **Inspeccionar la entrada exacta del modelo.** Antes de enviar se previsualizan la evidencia, las instrucciones, el destino y los límites configurados. La inferencia local es la opción por defecto.
5. **Leer una simulación atribuida.** La app exige citas de la evidencia cuando la respuesta devuelta es un recuerdo documentado, una predicción, un análisis simulado o un consejo simulado. Las predicciones y los análisis simulados deben expresar incertidumbre. Retirar una evidencia invalida el contexto y el diálogo que dependen de ella.
   Busca por pregunta o respuesta en el historial para abrir el turno que coincide.

**Áreas**

| Área | Qué ofrece | Límite |
| --- | --- | --- |
| Archivo personal | Fuentes en SQLite, citas literales, revisión, atribución, invalidación de dependencias, exportación JSON/Markdown y restauración en JSON en un archivo vacío desde **Mis datos** | Recuperación léxica literal. Las exportaciones JSON y Markdown excluyen el retrato, los metadatos de expresión y las conversaciones |
| Reflejo | Retrato, fichas revisadas de recuerdo y de expresión, preguntas guiadas, vista previa exacta de la entrada, conversación con citas, interfaz en español e inglés | Usa modelos existentes y evidencias escritas para la expresión. El ajuste fino de un modelo personal, la extracción de estilo a partir de audio y la clonación de voz quedan fuera del prototipo |
| [Ficha de persona](docs/PERSONA-SHEET.es.md) | Selección de tramos de fuentes propias, permisos por audiencia, rasgos con su evidencia y revocación | Usa extractos literales revisados |
| Conexiones de modelo | Ollama, servidores locales compatibles con OpenAI, adaptadores OpenAI Responses y Anthropic Messages | El modo solo local es el valor predeterminado para un directorio de datos nuevo. Los cambios de política se conservan al reiniciar |
| Interoperabilidad con IA | Herramientas MCP con lecturas acotadas, sondeo de cambios, bandeja de aportaciones atribuidas, caducidad y revocación | Las IA cliente no pueden aprobar evidencias ni concederse acceso |
| Laboratorio de decisiones | Editor bilingüe de ejemplos, revisión explícita, ajuste local de preferencias por pares, pruebas ciegas selladas, comparación de resultados | Valoraciones de rasgos aportadas por una persona; estimaciones sin calibrar; sin fidelidad de personalidad validada |
| Laboratorio visual | Escenarios de actividad, prioridades manuales, predicciones ocultas, comparaciones reveladas | Demostración con política manual, no un gemelo digital aprendido |

**Laboratorio de decisiones.** En **Laboratorio → Tus decisiones**, describe alternativas y valora criterios compartidos de 0 a 5. Revisa tus ejemplos y ajusta en la CPU un modelo estadístico local con al menos tres elecciones confirmadas del mismo ámbito y con criterios comparables. Prepara una situación nueva, sella la predicción y la versión del modelo y registra tu elección y su motivo. Revela el resultado para ver si coinciden las elecciones cuando el modelo predice una opción. Si indicas una preferencia, el resultado incluye la puntuación de Brier frente a una referencia uniforme aunque el modelo se abstenga. Las etiquetas reservadas se excluyen de la recuperación conversacional. Reabre las pruebas guardadas y descarga en JSON las respondidas. La **Demostración manual** sigue disponible junto a este flujo, con filtros Todas/Pendientes/Respondidas e historial paginado. El ensayo elegido queda abierto mientras se guarda otra respuesta. Las predicciones pendientes siguen selladas. Una puntuación de Brier menor es mejor para ese caso. Las estimaciones están sin calibrar.

La pregunta de investigación que hay detrás: ¿puede un reflejo conservar las decisiones, explicaciones y expresión de una persona haciendo inspeccionables su evidencia y su incertidumbre? Sonar familiar no prueba que se elija con acierto, y elegir bien no demuestra que el motivo declarado sea el de la persona. Las [notas de neurociencia](docs/Neurociencia_y_mundos_del_gemelo.md) examinan conectomas y simulación corporizada como inspiración para probar el comportamiento; la app no ejecuta esos simuladores.

## Cómo arrancarlo

Usa Python 3.11+ para preparar el entorno en Windows. Para compilar la interfaz se necesita Node.js con npm. Se recomienda Node.js 22 para la compilación. El iniciador instala las dependencias de Python si falta el entorno y ejecuta npm si falta la interfaz compilada. Para conversar se necesita un servicio de modelos configurado aparte.

```powershell
& '.\Iniciar Self Hoard.cmd'
```

El iniciador prepara Python, compila la interfaz si falta y abre **http://127.0.0.1:8741**. Elige English o Español en la cabecera. Cambia de **Archivo personal** a **Ejemplo sintético** para explorar un archivo separado con datos de ejemplo. Ambos espacios comparten la configuración de modelos. **Detener Self Hoard.cmd** detiene el servidor que inició el lanzador.

Prepara y autoriza el retrato en **El reflejo → Retrato** y revisa las fichas de recuerdos y expresión antes de conversar. En **El reflejo → Recuerdos y expresión**, **Guiarme con una pregunta** propone una pregunta de un repertorio bilingüe según las fichas revisadas y las preguntas recientes. Guarda la respuesta como ficha para revisarla o elige otra pregunta.

En **El reflejo → Modelo**, **Buscar modelos en Ollama** consulta la dirección local predeterminada de Ollama (`http://127.0.0.1:11434`). Para enviar peticiones a un adaptador en la nube, desmarca **Permitir solo modelos locales** e indica una clave del servicio y una tarifa comprobada en los últimos 30 días. Cada proveedor tiene límites diarios de llamadas y de coste estimado. Si cambias el destino en la nube al actualizar un proveedor por la API, introduce una clave para ese destino.

Tras actualizar el código, refresca dependencias y recompila antes de reiniciar:

```powershell
.\.venv\Scripts\python.exe -m pip install -r requirements-lock.txt
Push-Location frontend
npm.cmd ci
npm.cmd run build
Pop-Location
```

## Conectar otras IA y Faustus

Desde **Conexiones IA** puedes guardar una aportación en el archivo como fuente de asistente. La fuente conserva el texto, la referencia original y el nombre de la IA. Puedes abrirla desde la bandeja y trabajar con ella como con las demás fuentes del archivo.

**Buscar fuentes en la familia** consulta la memoria central del ámbito personal por palabras o por dirección de familia. Desde un resultado puedes abrir el original o guardar en el archivo su referencia y el extracto disponible como evidencia atribuida.

En **Fuentes**, busca por título, autor o texto para abrir directamente el original guardado. Al guardar una fuente nueva se abre su detalle, donde **Volver a tus fuentes** recupera el buscador con la consulta anterior. Selecciona un fragmento y pulsa **Usar selección como cita** para llevarlo a la propuesta de afirmación.

En **Afirmaciones de esta fuente** puedes consultar el estado de cada afirmación y abrir su revisión. La propuesta recién guardada enlaza con su revisión y cada afirmación permite volver a la fuente.

Con una cita literal en el formulario de Fuentes, **Crear ficha en el reflejo** abre un recuerdo pendiente de revisión con la atribución y el autor de la fuente. La ficha enlaza con el original.

En una ficha confirmada del Reflejo, **Archivar ficha en Kafka** guarda el texto con un enlace de regreso a la ficha. Desde el Reflejo puedes abrir el documento resultante.

En **Recuerdos y expresión**, puedes buscar por título, texto, autor o tema y combinar la consulta con el filtro por tipo de ficha.

En una conversación del Reflejo, **Guardar respuesta como fuente** archiva el texto generado y su nota de incertidumbre como fuente de asistente. La copia se abre al guardar y enlaza con el turno exacto.

En **Ver los recuerdos que la sostienen**, pulsa una cita para abrir su ficha. **Volver al turno** te devuelve a la respuesta que la citaba.

En una ficha confirmada, **Comparar respuestas** reúne sus ejemplos literales y los turnos que citan la misma fuente. Puedes seleccionar dos respuestas, ver qué fichas comparten procedencia y abrir sus turnos.

Desde ese mismo panel se abren las comparaciones de estilo recibidas para la ficha. Se conserva la elección, el motivo y la referencia del archivo de comparación.

Tras elegir dos respuestas, **Anotar mi juicio** guarda en la ficha tu elección entre A, B o empate, con su motivo y los ejemplos de la fuente. El juicio del propietario se abre desde el listado de comparaciones con las respuestas en su orden original.

**Contrastar con un juicio externo** muestra las dos elecciones y sus motivos para el mismo par de la ficha. Ajusta la elección si la comparación externa recibió las respuestas en orden inverso y enlaza con su recibo.

**Recuperar este par** lleva las respuestas y la pregunta del juicio propio al formulario de comparación. Mantiene el proyecto seleccionado y deja el borrador listo para editar.

**Archivar juicio en Kafka** guarda el juicio propio o externo completado en un informe con su atribución, la pregunta y enlaces al recibo, las respuestas y la fuente. El informe externo incluye el enlace al archivo original de Atlas. **Abrir informe en Kafka** sigue disponible al volver al recibo.

**Buscar respuestas** filtra los selectores por la pregunta o el texto de la respuesta. Las respuestas elegidas se conservan al cambiar la búsqueda.

Tras elegir dos respuestas y el proyecto de Atlas, **Comparar estilo en Hyde** envía los ejemplos de la ficha y las dos respuestas en el orden elegido. El panel conserva el envío y permite consultar o abrir su resultado.

Ninguna de las dos comparaciones necesita una concesión de agentes ni miembros extra en Atlas. Hyde y Pygmalion leen las respuestas y los archivos de Atlas del envío, y guardan su resultado en su proyecto, a través de la ruta de familia de Dorian en local (`POST /family/comparisons/call`). La ruta solo responde por las referencias y el proyecto de un envío de Dorian, guarda con la pertenencia de Dorian al proyecto de Atlas y apunta cada llamada en la auditoría de agentes del espacio como `family.<herramienta>` con la app que llama.

**Ver juicio aquí** recupera la elección y el motivo de la revisión guardada en Atlas cuando el recibo solo incluye el enlace al archivo. **Adjuntar juicio a la ficha** guarda la elección y el motivo del resultado en la ficha que lo envió. El adjunto conserva la dirección, revisión y localizador de Atlas y se reutiliza al repetir la acción. **Ver respuestas comparadas** muestra las variantes en el orden del juicio recibido, con el texto original de Dorian y enlaces directos a las variantes externas. Los recibos de envío y recepción se enlazan si apuntan al mismo archivo, revisión y localizador en la ficha.

**Buscar proyectos en Atlas** permite elegir por nombre y rellena la dirección. La revisión se toma del catálogo o de un envío anterior de la ficha cuando está disponible. Si falta, se puede escribir junto con la dirección.

En un envío guardado, **Ver variantes enviadas** muestra en orden las dos revisiones remitidas y sus localizadores. Las respuestas locales enlazan con su turno y las variantes externas se abren en su aplicación de origen.

Los resultados y pendientes aparecen antes del formulario, con acciones distintas para abrir un juicio recibido, una comparación de estilo o una evaluación. Al enviar o consultar, el foco va a su recibo. Al recargar un enlace directo se recupera el foco del recibo o del caso de evaluación indicado.

**Reflejo → Comparaciones** reúne los envíos de todas las fichas. Permite buscar por ficha o tipo y filtrar por estado. Los pendientes y fallidos aparecen antes de los completados. Desde el listado puedes consultar un pendiente, reintentar un envío recuperable o abrir el resultado. **Abrir recibo** lleva a esa entrada de la ficha. **Volver a Comparaciones** recupera la consulta, el filtro de estado y el foco en su fila. **Copiar dirección** da una dirección de familia que abre el mismo recibo.

En un recuerdo confirmado citado en la conversación, **Comparar esta respuesta** abre su ficha con el turno actual seleccionado como respuesta A. Puedes elegir B entre las respuestas que citan la misma fuente o usar **Volver al turno** para regresar a la conversación.

**Reutilizar configuración** recupera el proyecto y las variantes del envío en un borrador editable. En una evaluación también recupera todos sus casos y criterios.

En **Evaluar procedimientos en Pygmalion**, indica las referencias de los dos procedimientos, los casos y el criterio de éxito. Tras elegir un proyecto de Atlas, puedes buscar por nombre los archivos registrados para los procedimientos, las entradas y los resultados esperados. Al elegir un archivo se rellenan su dirección y revisión actual, que también se pueden editar a mano. El recibo muestra cuántos casos cumple cada variante y cuáles carecen de resultado. **Solo incidencias** muestra los casos con algún fallo o resultado sin informar. **Buscar casos** filtra por clave y mantiene visible el caso abierto desde un enlace directo. Cada caso enlaza con la entrada, el resultado esperado y las salidas devueltas.

En **Comparaciones** puedes nombrar una evaluación guardada y buscarla por nombre, ficha, tipo o clave de caso. El nombre aparece en el recibo, al elegir una evaluación anterior y en los enlaces a los contrastes archivados. Si la evaluación está completada, el resultado enlaza con los casos encontrados. Al volver al listado se recuperan la búsqueda y la fila. **Contrastes archivados** en cada resultado permite abrir la pareja exacta o su informe en Kafka. **Con contrastes archivados** se combina con la búsqueda y los filtros de estado e incidencias, y sigue activo al volver al listado.

**Vista previa de archivos del caso** consulta la revisión guardada de una entrada, un resultado esperado o una salida registrada en Atlas. La vista indica cuando solo puede mostrar el comienzo del archivo y conserva el acceso al original.

**Comparar con una evaluación anterior** muestra qué cambió en los casos que usaron el mismo proyecto, procedimientos, criterios, entradas y resultados esperados. Cada comparación enlaza con los casos exactos de las dos evaluaciones. **Archivar comparación en Kafka** guarda el contraste elegido con ambos recibos y sus casos. Cada pareja de recibos conserva la dirección de su informe. **Copiar dirección del contraste** permite abrir la pareja exacta desde un enlace de familia. Los informes nuevos incluyen esa dirección. **Solo cambios** muestra los casos donde cambió el resultado de A o B y sigue activo al elegir otra evaluación anterior. Puedes filtrar por tipo de cambio y distinguir cuándo un caso empieza o deja de cumplir de cuándo aparece o falta un resultado. **Preparar casos visibles** abre un borrador con los casos que muestran los filtros del contraste.

**Archivar evaluación en Kafka**, disponible en el listado y el recibo, guarda un informe con los casos, criterios y resultados y con enlaces a la evaluación original y al recibo exacto. El recibo recuerda el documento guardado para poder abrirlo más tarde.

Selecciona casos en el recibo y pulsa **Preparar casos seleccionados** para abrir un borrador editable con esos casos en su orden original. La selección se mantiene al buscar y al filtrar por incidencias.

**Repetir casos con incidencias** prepara un borrador editable con los casos fallidos o sin resultado, en su orden original. Conserva los procedimientos, el proyecto y los criterios. Al enviar el borrador se crea otra evaluación.

**Copiar dirección del caso** comparte una dirección de familia que abre el recibo y enfoca ese caso. Los informes nuevos también enlazan con cada caso.

El listado de comparaciones muestra cuántos casos tienen incidencias. **Con incidencias** se combina con la búsqueda y el estado para mostrar evaluaciones con fallos o resultados sin informar.

En **Fuentes**, pulsa **Importar original** desde un resultado de la familia o después de pegar su dirección. Puedes traer el texto de un enlace de Links, una página de Kafka, un acta guardada de Talos o la descripción, las notas y los hechos de una ficha de People. En Kafka se importa la página del resultado o de la dirección, o la primera si no se indica ninguna. La fuente guardada se abre con el enlace al original.

En una fuente con procedencia de familia, **Relacionado en la familia** consulta los vínculos del original por su dirección. El texto privado de las fuentes permanece en el archivo.

En esa sección puedes añadir tus propios vínculos de familia a cualquier fuente, abrirlos o quitarlos. Los vínculos guardados se conservan en la copia JSON del archivo.

En una ficha del Reflejo, **Relacionado en la familia** consulta los relacionados de su fuente. Los vínculos que añadas o quites desde la ficha se actualizan también en la fuente.

**Publicar referencia en la memoria** indexa la dirección de una fuente de familia con un título genérico y un enlace de vuelta a su copia guardada. Puedes retirar la referencia desde el detalle. Al borrar la fuente también se retira su referencia.

**Programar una revisión** en una fuente guardada crea un plazo en Kafka con enlace de vuelta a la fuente. Al volver a programarla se actualiza el mismo plazo.

En una fuente que procede de una ficha de People, **Crear recordatorio en People** añade un recordatorio con el texto, la fecha y un enlace de regreso a la fuente. Puedes abrir el recordatorio desde el detalle.

**Archivar cita en Kafka** en el detalle de una afirmación archiva la cita literal con un enlace de vuelta a la afirmación. Puedes abrir el documento resultante desde allí. Si la cita y su dirección coinciden, se reutiliza la copia.

En una afirmación procedente de Links, **Subrayar en Links** guarda la cita literal en el artículo original con un enlace de vuelta a la afirmación y permite abrir el subrayado guardado.

En **Conexiones IA**, elige los permisos y la caducidad al crear una credencial para el archivo personal o el de demostración. Puedes consultar la caducidad, pausar las conexiones del archivo activo, revisar aportaciones y revocar credenciales. Importa en el cliente la configuración MCP local por stdio que entrega la app y mantén la credencial en privado. El adaptador usa `SELFHOARD_URL` (por defecto, `http://127.0.0.1:8741`) y `SELFHOARD_TOKEN`, o un fichero JSON indicado con `--credential-file`. Consulta primero `connection_status`. Usa `read_context` y `get_changes` para sondear el contexto revisado, `read_evidence` para consultar fuentes permitidas y `read_reflection` para ver el retrato y las fichas con el permiso independiente `reflection.read`. `submit_update` y `list_my_updates` gestionan las aportaciones atribuidas. `list_scenarios`, `start_trial`, `read_trial` y `list_trials` sirven para la demostración manual. Véase [configuración MCP, herramientas y límites de confianza](docs/MCP.md).

**Conector de Faustus.** El plugin usa el adaptador MCP por stdio de Dorian con el fichero de credencial configurado en el manifiesto. El script de configuración para el propietario `scripts/connect_faustus.py` crea una credencial personal con `context.read` y `updates.write`. Para consultar el reflejo, usa una credencial creada con `reflection.read`.

**Asistente de Faustus.** La app incluye el lanzador compartido de Hoard Link, con un botón flotante para el panel de Faustus. Faustus ejecuta la conversación, el modelo y las herramientas. La app aporta la vista actual. La URL del panel se puede configurar con `DORIAN_FAUSTUS_URL` o con la variable compartida `HOARD_FAUSTUS_URL`.
- El panel recibe la página y el espacio activos, la sección del reflejo si está abierta y referencias a los objetos activos. Las consultas de contexto usan `X-Hoard-Space`. Una referencia `claim` incluye una vista previa del texto de hasta 80 caracteres, que puede recogerlo entero si es breve, además del estado, el tipo, el sujeto y el ID de la fuente. Las demás referencias son `source`, `persona` (nombre, estado vital y consentimiento) y `conversation` (título y número de turnos). Las citas guardadas carecen de un campo propio en estas referencias.
- Los formularios abiertos ofrecen sus campos sin guardar mediante `dorian:context-request`. Sus identificadores son `persona-form`, `claim-correction`, `claim-new`, `source-new`, `card-new`, `reflection-question`, `decision-episode-draft` y `decision-case-draft`. El contexto del panel excluye las claves de proveedor y las credenciales de conexión.
- Cuando el asistente termina un turno, el archivo se recarga en el sitio y los formularios abiertos y los resultados de búsqueda se quedan como están. El formulario del retrato envía solo los campos cambiados a `PATCH /api/reflection/persona`, que los fusiona en la misma transacción que lee el retrato guardado; el diálogo derivado se olvida solo si algo cambió de verdad.
- `create_app` instala el copiloto antes del comodín estático y `faustus-plugin.json` declara `x-family.copilot`. El relevo (`/api/copilot/proxy`) sigue la misma regla `X-Hoard-Request` que el resto de escrituras, y la política de seguridad de contenido no tiene `'unsafe-inline'`.

**Abrir por URI.** `x-family.open` del manifiesto lleva direcciones como `hoard://dorian/source/<id>` hasta el elemento del archivo. Tienen ruta las afirmaciones, fuentes, revisiones, sujetos, la ficha del propietario, el retrato, las fichas, las conversaciones y los elementos del laboratorio. Al llegar, el elemento recibe el foco y queda resaltado. Si falta, la aplicación ofrece volver a la lista. **Copiar dirección** está disponible en los detalles, y las direcciones de familia en fuentes y textos del reflejo permiten abrir su aplicación de origen.

**Skills.** El manifiesto solicita `personal-context-consult` y `pretask-interview` de la biblioteca de la familia. Gestiona la asignación en la pestaña **Skills** del Hub. Cuando hay skills en la colección local, el adaptador MCP expone `skills_list`, `skill_read`, `skills_library`, `skills_assign` y prompts de skills. `DORIAN_DATA_DIR` indica a este adaptador un directorio de datos alternativo para las skills. Usa `HOARD_SKILLS=0` para desactivar la integración de skills.

## Datos y límites de confianza

Los datos personales usan por defecto el directorio `data/`, excluido de Git. Para ejecutar una instancia aparte en bucle local, usa `python -m selfhoard` con `--port` y `--data-dir`. `DORIAN_ALLOWED_HOSTS` permite aceptar otros nombres de host HTTP en las peticiones de bucle local. No hay telemetría. Las peticiones al modelo envían el contexto aprobado al destino elegido. Los clientes MCP externos tienen sus propios proveedores y retención. Los destinos locales son solo de bucle local, los remotos son fijos, y no hay reintentos automáticos, llamadas a herramientas ni proveedores de reserva.

DPAPI protege las claves de los proveedores en la nube en Windows. **El archivo está sin cifrar y cualquiera que use la misma cuenta de Windows puede acceder a la aplicación local.** Las comprobaciones de origen se aplican a las peticiones HTTP. Un proceso con acceso a esa cuenta puede leer los ficheros locales o usar la sesión de la persona propietaria. Revocar bloquea lecturas futuras. Las copias ya descargadas o conservadas siguen en manos de sus destinatarios. El prototipo está pensado para uso local de una sola persona propietaria.

**Comparación con la memoria central (desactivada por defecto).** El ajuste `knowledge.backend` (`PATCH /api/settings`, solo desde la sesión local de la persona propietaria; ninguna herramienta de agente puede cambiarlo) vale `local` por defecto, y entonces nada sale de la aplicación. Con `shadow` (`mopple` se acepta y, de momento, hace lo mismo) las lecturas de agente `read_context` (búsquedas por palabras, primera página), `read_evidence` y `read_reflection` (búsquedas por palabras, primera página, solo mientras el consentimiento del retrato está activo) siguen respondiendo exactamente desde el archivo local, tras todas las comprobaciones locales. Después, una cola acotada en segundo plano hace la misma pregunta a la memoria central de la familia, a través del hub de este equipo y dentro del ámbito de este archivo, y compara ids de elementos. Lo que sale: el texto de la consulta de esas búsquedas o el id de la fuente pedida. No sale nada en una lectura rechazada por cualquier comprobación, en una lectura del espacio de demostración ni en ninguna petición cuya audiencia no sea la vista completa del archivo (cuenta como `skipped_audience`). Los listados sin consulta y las páginas siguientes no se comparan. El registro local `data/mopple-shadow.jsonl` (acotado a unas 2.000 líneas) guarda solo ids opacos, recuentos, solapamiento, tiempos, códigos de error, un resumen de 12 caracteres de la consulta (`query_sha`) y su longitud; nunca el texto de la consulta, de las fuentes ni los títulos. `GET /api/status` muestra el bloque `knowledge`. Una memoria central lenta, caída o ausente nunca retrasa ni cambia una respuesta.

## Estructura del proyecto

| Ruta | Contenido |
|---|---|
| `selfhoard/` | backend: `store.py`, `reflection.py` (ciclo de vida de la evidencia), `providers.py` (frontera con el modelo), `agents.py` y `mcp_server.py` (frontera con los agentes), `decisions.py` (evaluación), `lab.py`, `demo.py`, API FastAPI en `api.py` |
| `frontend/` | interfaz en React 19 y TypeScript con fuentes servidas en local |
| `docs/` | `ARCHITECTURE.md`, `REFLECTION.md`, `MCP.md`, `VALIDATION.md`, `IMPLEMENTATION_PLAN.md`, notas |
| `scripts/` | scripts auxiliares, incluida la comprobación opcional con un modelo real |
| `tests/` | pruebas de Python |
| `faustus-plugin.json` | manifiesto del plugin |
| `data/` | datos personales (no versionados) |

## Pruebas

```powershell
.\.venv\Scripts\python.exe -m pytest -q
.\.venv\Scripts\python.exe -m pip check
```

Las pruebas de navegador usan Microsoft Edge sin ventana. Arranca un servidor de pruebas con `.\.venv\Scripts\python.exe -m selfhoard --port 8742 --data-dir '<carpeta temporal>'` y ejecuta `npm.cmd run test:e2e` en `frontend`. Con ese servidor aislado y Ollama en marcha, ejecuta la comprobación opcional desde la raíz con `.\.venv\Scripts\python.exe scripts/smoke_reflection_local.py --model '<nombre>' --output '<fichero de salida>'`. Estas pruebas usan datos sintéticos para verificar el software y sus integraciones. Véase [docs/VALIDATION.md](docs/VALIDATION.md).

## Licencia

El repositorio carece de licencia para el código original. Las dependencias conservan sus respectivas licencias.
