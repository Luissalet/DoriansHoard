# Ficha de persona

[English](PERSONA-SHEET.md) · [JSON Schema v1](persona-sheet.v1.schema.json)

## Usar la pantalla

Abre **Ficha de persona**, elige la audiencia y selecciona una fuente propia. Marca el texto con el ratón, los controles táctiles o Mayús y las flechas. Pulsa **Añadir tramo marcado** para cada fragmento y revisa la selección antes de guardar el permiso. Puedes guardar una nueva selección para sustituir la anterior.

La ficha muestra los rasgos revisados y su evidencia para la audiencia elegida. Si está desactivada, abre **El reflejo → Retrato** para revisar el consentimiento. **Revocar** retira los tramos de esa audiencia y actualiza la ficha. Puedes cambiar de audiencia mientras se aplica el cambio. La vista afectada espera a que termine antes de mostrar de nuevo sus rasgos, permisos e historial. El historial muestra la acción, la fecha y el identificador de la fuente. El original sigue en el archivo.

Una demo nueva incluye ejemplos sintéticos revisados, de criterio y de estilo verbal. Las fuentes empiezan sin permisos y el consentimiento inicial del retrato se mantiene desactivado.

## Contrato y procedencia

`read_persona_sheet(audience)` entrega una vista de Dorian para `owner` (la persona a solas) o `third_party` (terceros). La ficha incluye `schema_version`, `version`, `fingerprint`, `status` y `provenance`. La procedencia identifica el archivo, Dorian y la revisión del extractor `verified-excerpts-v1`. Ante terceros, `disclose_digital_double=true` indica que la aplicación debe presentarse como doble digital.

Los rasgos `criterion`, `taste` y `decision` son extractos de fichas de criterio confirmadas. El campo opcional `persona_trait` permite elegir entre los tres desde la ruta de fichas existente. Si falta, se usa `criterion`. Los rasgos `verbal_style` proceden de fichas de expresión confirmadas, con tipo, contexto de registro, frecuencia y ejemplos literales. Los giros y el registro se guardan como `turn_of_phrase` y `register`. El contexto es un valor explícito entre `general`, `casual`, `formal`, `technical` e `intimate`.

Cada rasgo lleva identificadores de la ficha y de su fuente, el origen autorizado y un nivel de confianza. Un ejemplo incluye su propio `source_id`. Esta primera versión constata un extracto literal revisado de una fuente, sin estimar que sea habitual ni medir la fidelidad del doble. La ficha omite perfiles de texto libre, material de terceros, informes de asistentes, datos de conversaciones y recuerdos en bloque.

## Autorizar una fuente

El consentimiento del retrato se comprueba en cada lectura. La ficha se activa al consentir y permanece vacía hasta que haya fuentes autorizadas y fichas revisadas. Para lectura por agentes, conceder `persona.owner.read` o `persona.third_party.read` desde la ruta de propietario `POST /api/agents/grants` y habilitar el espacio. El token determina el archivo personal o de demostración.

Las rutas de gestión usan la sesión local de la persona y la protección de escritura de Dorian. En el archivo elegido, `PUT /api/persona/sources/{audience}/{source_id}` recibe `origin`, `owner_authored: true` y una lista de `spans`. Cada tramo declara inicio incluido y fin excluido en puntos de código Unicode del texto tal como está guardado; empieza a contar desde cero. `origin` es `owner_text`, `owner_message` u `owner_microphone`. La persona confirma que cada tramo corresponde a sus propias palabras. En transcripciones mixtas, seleccionar solo tramos de su pista de micrófono; si no se puede identificar el hablante, dejar la fuente sin permiso.

Dorian comprueba que la fuente esté registrada como declaración propia del autor `owner`. Cada rasgo se contrasta con la fuente y los tramos autorizados de esa audiencia. Para un ejemplo verbal se exige coincidencia literal, incluidas mayúsculas, tildes y puntuación. Si un ejemplo o una dependencia carece de respaldo, se omite el rasgo completo. Para terceros, la ficha de origen también debe admitir explícitamente esa audiencia. `GET /api/persona/sheets/{audience}` permite a la persona revisar la vista resultante.

## Revocación y recuerdos

`DELETE /api/persona/sources/{audience}/{source_id}` retira la autorización. La próxima lectura reconstruye la vista sin ese material; los cambios de una audiencia dejan intactas la versión y la huella de la otra, salvo que el cambio afecte también a su evidencia. `GET /api/persona/sources/{audience}` muestra los permisos actuales y hasta cien eventos con solo ID, tipo y hora. Retirar una autorización borra sus tramos y deja el evento de revocación. Dorian conserva el original bajo sus propios controles. La ficha derivada no se guarda en su base, que conserva solo la versión y la huella vigentes de cada audiencia.

El consumidor revalida permiso y ficha antes de cada uso. Sustituye el contenido anterior en bloque si cambia la huella y lo descarta si hay pausa, caducidad, revocación de la clave o acceso denegado. Ante una interrupción tampoco usa la copia anterior. La pista de auditoría registra las llamadas de agente; el registro de lo dicho por el doble pertenece a la fase de conversación.

`recall_persona_memory(audience, query)` consulta evidencia vigente. Devuelve `evidence` con cita literal e ID, o `unknown` con una lista vacía. Ante `unknown`, la aplicación dice «no lo recuerdo». Una inferencia o una opinión se presenta como tal, sin convertirla en recuerdo. Ambas herramientas usan MCP o el mismo `POST /agent/call` con token.

## Ensayo ciego de estilo

`selfhoard/style_trial.py` prepara las comparaciones por separado del acierto y el Brier del laboratorio de decisiones. Una pareja comparte consigna y registro: respuesta propia autorizada de la persona y respuesta independiente del doble, producida antes de ver la humana. Usar al menos cinco parejas con consignas distintas, dos contextos y cuarenta palabras por respuesta. Con una muestra inferior o consignas repetidas, el esqueleto se abstiene.

Se baraja la posición A/B por pareja. La persona evaluadora recibe el paquete sin identidades y compara muletillas y su oportunidad, giros, ritmo de frases, humor y registro. Se guarda la clave de revelado aparte de la revisión; si se descubre la autoría antes del juicio o faltan dimensiones evaluables, esa dimensión se registra como abstención. El diseño prevé una valoración humana por dimensión (`coincide`, `parcial`, `no coincide`, `abstención`) y revelar después. Esta fase prepara el paquete y la clave en memoria; todavía no calcula puntuaciones ni muestra resultados de fidelidad.

## Proponer rasgos de estilo

En **Recuerdos**, elige **Persona sola** o **Terceros** y pulsa **Proponer rasgos de estilo**. La operación de propietario es `POST /api/persona/proposals/{audience}`. Requiere el consentimiento del retrato y usa las fuentes propias autorizadas una a una para esa audiencia. Cada tramo puede incluir `context` con los valores de la ficha. Los permisos anteriores se interpretan como `general`.

El proponedor reúne marcadores de muletillas, n-gramas de dos a cuatro palabras, conectores y longitudes de frase (hasta 8 palabras, de 9 a 18, o 19 o más). Busca señales explícitas de humor, como «es broma» o «jaja», y señales de registro o tramos con contexto anotado. Una propuesta necesita dos apariciones distintas. Agrupa sin distinguir mayúsculas y cada cita conserva la grafía original. Una pista de humor o registro pide revisión. Se proponen hasta doce grupos por tipo, por número de fuentes, después apariciones, con desempate fijo. El proponedor funciona con recuentos y reglas locales.

Las fichas generadas quedan en la cola de expresiones en estado `proposed`. Cada aparición muestra ID de fuente, tramo de inicio incluido y fin excluido en puntos de código, literal y contexto. Dorian almacena el índice de tramos y una huella del literal. Reconstruye las citas desde el texto autorizado y vuelve a verificarlas al confirmar y publicar. Repetir la búsqueda actualiza propuestas pendientes con el mismo ID. Conserva las decisiones previas de confirmar o rechazar. La persona puede devolver una ficha confirmada a revisión. Para confirmar por HTTP, envía la revisión que devuelve la propuesta en proposal_revision junto a state=confirmed. Si el respaldo ha cambiado, Dorian pide revisar la ficha otra vez. Retirar un permiso deja de aportar evidencia. Borrar la fuente a la que está anclada la fila retira la fila; se puede volver a proponer desde las fuentes restantes.

La confianza mide el respaldo literal. Es **baja** con una sola fuente, **alta** con al menos tres fuentes y dos contextos explícitos distintos, y **moderada** en los demás casos con dos o más fuentes. `general` no cuenta como contexto explícito. Los tramos con anotaciones explícitas contradictorias cuentan como `general`. No cuentan los literales retirados, alterados o fuera de un tramo completo. Las fichas manuales de expresión tienen una fuente y su confianza es baja. Los rasgos no verbales conservan su regla anterior. El JSON Schema v1 añade el valor `low`. La ficha incluye las propuestas confirmadas para su audiencia y muestra hasta ocho ejemplos, dando prioridad a varias fuentes.
