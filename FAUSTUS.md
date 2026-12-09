# Dorian desde Faustus

El conector de Dorian usa MCP por stdio. Consulta el estado de la conexión con `connection_status`. `read_context` y `get_changes` permiten seguir el contexto revisado. `read_reflection` consulta el retrato y las fichas con el permiso correspondiente.

`submit_update` deja una aportación atribuida en la bandeja de Conexiones IA. Desde ahí se puede guardar en el archivo como fuente de asistente. `read_evidence` recupera esa fuente con el permiso de lectura de evidencias. La aportación y la fuente conservan su autoría. El alta de una fuente no publica contexto revisado.

Las herramientas MCP consultan información y presentan aportaciones. La revisión de afirmaciones y los cambios de acceso se hacen desde la interfaz de la persona propietaria. Véase [el contrato MCP](docs/MCP.md).

Usa las direcciones declaradas en `x-family.open` para volver desde una cita al elemento de Dorian. El manifiesto recoge las rutas de fuentes, afirmaciones, revisiones, sujetos, retrato, fichas, conversaciones y laboratorio. La migración figura como metadato de la memoria central.
