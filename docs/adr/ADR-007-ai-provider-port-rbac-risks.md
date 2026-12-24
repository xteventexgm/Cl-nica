# ADR-007: Capa desacoplada `AiProviderPort`, RBAC en consulta y gobernanza de riesgos IA

**Date**: 2026-12-24
**Status**: accepted
**Deciders**: Equipo 2A, Equipo 3A

## Context

El enunciado (§6, §9 y §10) exige un Asistente Gerencial con IA detrás de un proveedor intercambiable, capaz de explicar indicadores sin revelar información no autorizada por rol/sede, cuyas cifras provengan exclusivamente de consultas verificables, documentando riesgos de privacidad, alucinación, sesgo, prompt injection, costo y dependencia de proveedor.

## Decision

Se implementa la interfaz **`AiProviderPort`** con adaptadores intercambiables (`MockVerifiedAdapter`, `GeminiAdapter`, `OpenAiAdapter`, `OllamaAdapter`). El control de acceso **nunca** se delega al prompt: el backend resuelve primero la matriz `ROLE_ALLOWED_AI_TOOLS` y las `branchIds` autorizadas del JWT, bloquea patrones de *prompt injection* / extracción de secretos, ejecuta únicamente consultas SQL parametrizadas de solo lectura mediante el rol PostgreSQL `sig_ai_readonly` sobre las vistas oficiales de los 10 KPIs, entrega los datos verificados al adaptador para redacción y registra cada interacción completa en `ai_query_logs`. Si el proveedor LLM externo falla o supera timeout, responde con un resumen determinístico verificado (degradación controlada).

## Alternatives Considered

### Alternative 1: Text-to-SQL directo generado por el LLM
- **Pros**: Consultas abiertas sobre cualquier tabla.
- **Cons**: Alto riesgo de *SQL injection*, evasión de aislamiento por sede, fugas de PII de pacientes y alucinaciones numéricas.
- **Why not**: Viola el requisito §9.8 (*consulta IA que no pueda revelar información no autorizada*).

### Alternative 2: Acoplar SDK de un único proveedor (p. ej. solo OpenAI)
- **Pros**: Integración más corta.
- **Cons**: Dependencia total (*vendor lock-in*) y fallos en demo si vence la cuota/API key.
- **Why not**: Incumple requisito §6 (*modelo/proveedor intercambiable*).

## Consequences

### Positive
- Cero fugas entre roles/sedes comprobable en pruebas automatizadas.
- Toda cifra citada en la respuesta incluye trazabilidad a su vista SQL oficial (`citations`).
- Mitigación explícita de los 6 riesgos obligatorios: privacidad (sin PII en consultas IA), alucinación (datos pre-calculados), sesgo (métricas determinísticas auditables), prompt injection (filtro + herramientas cerradas sin SQL libre), costo (logging de tokens/USD + caché) y dependencia de proveedor (`AiProviderPort` + fallback determinístico).

### Negative
- El catálogo de preguntas respondidas depende de las herramientas analíticas declaradas (extensible en minutos).

### Risks
- Intentos sofisticados de *prompt injection*: incluso si el usuario intenta manipular el prompt, el adaptador jamás recibe datos fuera de su rol/sede ni puede ejecutar mutaciones en BD (`default_transaction_read_only = on`).
