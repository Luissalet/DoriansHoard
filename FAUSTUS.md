# Dorian desde Faustus

El conector de Dorian usa MCP por stdio. Consulta el estado de la conexión con `connection_status`. `read_context` y `get_changes` permiten seguir el contexto revisado. `read_reflection` consulta el retrato y las fichas con el permiso correspondiente.

Con `reflection.read`, `analyze_speech_rhythm` analiza una transcripción temporizada sin guardar datos. En **Recuerdos y expresión** la persona elige los fragmentos de un hablante y revisa la ficha de ritmo atribuida antes de incorporarla al reflejo.
Para ajustar el ritmo de un avatar, usa solo `profiles[i].cadence` del hablante elegido. Es el objeto sin texto ni identificador que guarda **Descargar cadencia (JSON)**.

`submit_update` deja una aportación atribuida en la bandeja de Conexiones IA. Desde ahí se puede guardar en el archivo como fuente de asistente. `read_evidence` recupera esa fuente con el permiso de lectura de evidencias. La aportación y la fuente conservan su autoría. El alta de una fuente no publica contexto revisado.

Las herramientas MCP consultan información y presentan aportaciones. La revisión de afirmaciones y los cambios de acceso se hacen desde la interfaz de la persona propietaria. Véase [el contrato MCP](docs/MCP.md).

**Llevar al reflejo** convierte una cita de una afirmación confirmada en una ficha pendiente de revisión con la misma fuente, atribución y autor. La ficha enlaza con la afirmación que la respalda. Una vez revisada, se consulta con `read_reflection`.

Desde una ficha revisada se puede abrir una conversación con dicha ficha como evidencia preferida. La solicitud de vista previa acepta su identificador en `preferred_card_id` y muestra las evidencias que entran en el contexto.

Usa las direcciones declaradas en `x-family.open` para volver desde una cita al elemento de Dorian. El manifiesto recoge las rutas de fuentes, afirmaciones, revisiones, sujetos, retrato, fichas, conversaciones y laboratorio. La migración figura como metadato de la memoria central. En la demostración manual, el ensayo abierto desde su dirección o desde el historial queda a la vista mientras se guarda la respuesta de otro ensayo.

La pantalla Conexiones IA busca en la memoria central del ámbito personal y archiva los resultados elegidos como fuentes atribuidas. Una fuente incorporada queda disponible mediante `read_evidence` con los mismos permisos que las demás fuentes. Una aportación de otra aplicación puede conservar su dirección en `source_reference` al llamar a `submit_update`.

**Importar original** desde Fuentes lee el texto guardado de un enlace de Links, una página de Kafka, un acta guardada de Talos o la descripción, las notas y los hechos de una ficha de People mediante el Hub. Se puede importar desde una dirección o desde el resultado de búsqueda, que conserva su localizador. La fuente atribuida queda disponible en `read_evidence`. En el detalle de una fuente, **Usar selección como cita** rellena la cita literal al proponer una afirmación.

En Fuentes se puede buscar en el archivo local por título, autor o texto y abrir el original guardado desde los resultados. El detalle se abre al guardar una fuente nueva y permite regresar a la consulta local.

El detalle de la fuente lista las afirmaciones que la citan con su estado y su dirección. Desde una afirmación se vuelve a la fuente original.

En Fuentes, **Crear ficha en el reflejo** lleva una cita literal a una ficha pendiente de revisión mediante el alta habitual de fichas. Conserva la atribución, el autor y el enlace a la fuente. Una vez revisada, se consulta con `read_reflection`.

Una ficha confirmada se puede archivar en Kafka desde el Reflejo. El documento guarda el texto y su dirección de regreso a la ficha. Desde Dorian se puede abrir la copia por su dirección de documento.

En **Recuerdos y expresión** se pueden buscar fichas por título, texto, autor o tema y filtrar por tipo. Una dirección de familia lleva a la ficha aunque la búsqueda activa no coincida.

**Guardar respuesta como fuente** archiva una respuesta del Reflejo y su nota de incertidumbre como fuente de asistente, disponible en `read_evidence`. Su dirección `hoard://dorian/turn/<id>` abre el turno exacto.

Las citas de recuerdos en un turno enlazan con la ficha que aporta la evidencia. La ficha ofrece un enlace de regreso al turno cuando se abre desde esa cita.

**Comparar respuestas** reúne las citas literales de una ficha revisada con la referencia y revisión de su fuente. También identifica los turnos que citan esa misma fuente y distingue los que citan la ficha seleccionada.

**Anotar mi juicio** guarda una valoración del propietario con la elección, el motivo, las dos respuestas ordenadas y los ejemplos. `read_owner_style_review(card_id, request_id)` devuelve la anotación atribuida al propietario. Sus referencias se recuperan mediante `read_comparison_input`.

**Contrastar con un juicio externo** compara las elecciones y los motivos del mismo par y ficha, alineando A y B con el orden del propietario. `read_style_contrast(card_id, request_id, external_request_id?)` devuelve los recibos externos disponibles y el contraste con el seleccionado o el más reciente.

**Recuperar este par** vuelve a seleccionar las respuestas por su referencia exacta y recupera la pregunta en el formulario. La selección de proyecto se conserva y el envío se inicia desde el formulario.

**Archivar juicio en Kafka** usa `doc_add_text` con los enlaces al recibo, la fuente y el par de respuestas. Desde el recibo de una comparación de estilo completada, archiva también el juicio externo, con su archivo original de Atlas y la pregunta del envío. Tras guardar el informe, `read_owner_style_review` o las coincidencias de `read_style_contrast` incluyen su dirección en `archive_uri`.

En el selector de respuestas, **Buscar respuestas** filtra por pregunta o texto y conserva A y B si ya se han elegido.

El MCP permite recibir una comparación con `attach_style_comparison` y recuperar su recibo con `family_delivery_get` mediante el permiso existente de aportaciones. El juicio y el enlace de Atlas aparecen solo en la ficha indicada. El recibo conserva la revisión y el localizador del archivo.

Desde la ficha se puede enviar a Hyde `compare_style_pair` con dos respuestas guardadas y sus ejemplos literales. Dorian guarda la entrega y consulta al receptor con la misma clave al recuperar el resultado. Los receptores (Hyde, Pygmalion) leen las referencias del envío y guardan su resultado en el proyecto de Atlas por `POST /family/comparisons/call` (`selfhoard/comparison_route.py`, solo loopback, atado a un envío de Dorian, auditado como `family.<tool>`): sin concesión ni alta en Atlas. Prueba: `tests/test_comparison_route.py`.

En un resultado de estilo, **Ver juicio aquí** recupera la elección y el motivo si el recibo solo contiene la referencia. El MCP ofrece la misma lectura con `read_style_judgment(card_id, request_id)` mediante el permiso existente de lectura de evidencias. **Adjuntar juicio a la ficha** reutiliza la recepción de comparaciones con el origen y proyecto del envío. Conserva la revisión exacta de Atlas y la elección del resultado. Si ya hay un adjunto de ese archivo y revisión en la ficha, se recupera su recibo. `read_attached_style_pair(card_id, request_id)` lee el par ordenado del archivo original y devuelve el texto de las revisiones locales disponibles. `list_comparison_deliveries` incluye en `related_receipts` las direcciones de los recibos de envío o recepción del mismo archivo, revisión y localizador de la ficha.

El selector de proyectos consulta `atlas_projects` en el ámbito activo y conserva la dirección y revisión del proyecto elegido. Si el catálogo carece de revisión, se puede recuperar la que figura en una entrega anterior de la ficha o introducirla en el formulario.

Un receptor puede llamar a `read_comparison_input` con la clave del envío y una referencia exacta para recuperar su contenido en Dorian. La herramienta usa el permiso existente de lectura de evidencias. **Ver variantes enviadas** usa esa lectura para los elementos locales y la apertura de la familia para las variantes externas, con el localizador del envío si lo hay.

El panel de la ficha distingue el juicio recibido, la comparación de estilo y la evaluación, y lleva al recibo tras cada envío o consulta. Los enlaces a un recibo o a un caso de evaluación conservan el destino cuando se recarga la página.

**Reflejo → Comparaciones** reúne los recibos de las fichas. `list_comparison_deliveries` devuelve por MCP el listado resumido y el destino del resultado cuando está disponible, con los pendientes y fallidos primero. Cada entrada devuelve una referencia `hoard://dorian/comparison/…` que abre la ficha y enfoca el recibo exacto. Desde el listado se puede consultar el estado de cada envío y abrir el resultado. La misma dirección del recibo se puede copiar desde la ficha.

Al entrar en el recibo desde el listado, **Volver a Comparaciones** recupera la consulta, el filtro de estado y la fila de partida.

Desde un recuerdo confirmado citado en la conversación, **Comparar esta respuesta** abre la ficha con ese turno como variante A. El envío posterior usa el mismo contrato `compare_style_pair`.

Desde el recibo de un envío, **Reutilizar configuración** lleva sus referencias y argumentos al formulario para reutilizarlos como borrador.

**Evaluar procedimientos en Pygmalion** envía `evaluate_procedure_pair` con dos procedimientos, los casos y el criterio de éxito. La ficha conserva la referencia confirmada de Galton y permite abrir las entradas y salidas de cada caso. `read_procedure_evaluation(card_id, request_id)` devuelve por MCP los criterios, los casos en el orden de envío y sus resultados. El resumen distingue los casos sin resultado de los fallos. **Buscar casos** filtra por clave y se puede combinar con **Solo incidencias**. Para preparar referencias de fichero, el formulario consulta `atlas_files_search` en el proyecto elegido y usa `atlas_file_resolve` al seleccionar. Un agente puede consultar ambas herramientas en Atlas a través del Hub.

**Vista previa de archivos del caso** pide a Atlas la revisión guardada de una de sus referencias. `read_evaluation_file_preview(card_id, request_id, case_key, file_role)` ofrece la misma lectura por MCP. Los roles son `input`, `expected`, `left_output` y `right_output`.

**Comparar con una evaluación anterior** coteja el resultado de A y B para los casos equivalentes. `read_procedure_progress(card_id, request_id, previous_request_id?)` devuelve los recibos anteriores compatibles y los resultados de cada caso comparable con sus referencias exactas. **Archivar comparación en Kafka** guarda un informe por pareja de recibos con los resultados antes y después y los enlaces a los casos. Tras el alta, la referencia aparece en `baseline.archive_uri` al consultar esa pareja por MCP. La lectura devuelve también `ref` con el localizador `against:<id>`, que abre el contraste con su evaluación anterior ya elegida. Los informes nuevos incluyen ese enlace. **Solo cambios** permite filtrar por tipo de cambio. La lectura del contraste incluye `changes` por variante y `change_counts` por caso, distinguiendo los cambios de cumplimiento de los resultados nuevos o ausentes. **Preparar casos visibles** recupera los casos que muestra el contraste en un borrador E38, con los datos y el orden de la evaluación actual.

Desde el listado o el recibo, **Archivar evaluación en Kafka** usa `doc_add_text` para guardar el informe en castellano con enlaces al recibo y a la evaluación original. Tras el alta, `read_procedure_evaluation` y `list_comparison_deliveries` incluyen la dirección del documento en `archive_uri`.

**Preparar casos seleccionados** recupera los casos elegidos en el recibo y prepara un nuevo borrador E38 con el proyecto, los procedimientos y los criterios guardados.

**Repetir casos con incidencias** prepara un borrador con los casos fallidos o sin resultado. El identificador de borrador distingue el nuevo envío en Dorian. El receptor sigue recibiendo el proyecto, los procedimientos, los casos y los criterios en el formato de E38.

`read_procedure_evaluation` devuelve en cada caso la referencia del recibo con el localizador `case:<clave>`. **Copiar dirección del caso** y los informes nuevos permiten abrir el caso exacto desde la familia.

`list_comparison_deliveries` y `read_procedure_evaluation` incluyen `evaluation_name` para las evaluaciones nombradas desde el listado. `list_comparison_deliveries` devuelve `case_keys` para buscar evaluaciones por caso y el listado permite abrir directamente los casos de un recibo completado. También devuelve `archived_contrasts` con las direcciones exactas de cada pareja y de su informe en Kafka. Los dos destinos se abren desde el listado. Los contrastes archivados incluyen `previous_name` si la evaluación anterior tiene nombre. `read_procedure_progress` incluye ese nombre en `evaluation_name` para cada evaluación anterior que lo tenga. **Con contrastes archivados** filtra los recibos que tienen un informe de contraste y mantiene la selección al volver. La lectura incluye el total de casos y el número de incidencias de cada evaluación completada. **Con incidencias** combina ese recuento con la búsqueda y el filtro de estado del listado.

El detalle de una fuente de familia consulta el grafo de la memoria central a partir de su dirección de origen. La consulta parte de la procedencia guardada en el archivo y solo envía esa dirección.

El detalle de cualquier fuente permite guardar, abrir y quitar vínculos de familia propios. Estos vínculos se incluyen en la exportación JSON y se restauran con la fuente.

En una ficha del Reflejo, **Relacionado en la familia** consulta los relacionados de su fuente y permite gestionar sus mismos vínculos. La ficha y la fuente usan una sola lista de vínculos guardados.

El propietario puede publicar una referencia de familia en la memoria central. El tipo `source-reference` enlaza con la copia del archivo y conserva la dirección de origen. El título de la referencia es genérico y el texto de la fuente permanece en Dorian. La opción de retirada y el borrado de la fuente usan la cola de escritura de la memoria central si el servicio está parado.

La interfaz del archivo permite programar la revisión de una fuente mediante el servicio de plazos de la familia. El plazo enlaza con la fuente por dirección y se actualiza con una clave estable de origen.

Si el original de la fuente es una ficha de People, la interfaz permite crear un recordatorio vinculado a esa ficha. El recordatorio contiene la dirección de la fuente y puede abrirse desde Dorian.

El detalle de una afirmación puede enviar la cita literal y su dirección al servicio de archivo de Kafka. La copia se abre por su dirección de documento.

Para una afirmación que parte de un enlace de Links, la interfaz permite guardar y abrir el subrayado en el original con la dirección de la afirmación como procedencia.
