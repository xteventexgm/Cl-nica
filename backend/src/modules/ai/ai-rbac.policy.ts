import { RoleCode } from '@prisma/client';

export type AiVerifiedToolName =
  | 'kpi_01_merma'
  | 'kpi_02_capital_riesgo'
  | 'kpi_03_costo_especialista'
  | 'kpi_04_retiros_expediente'
  | 'kpi_05_conciliacion_cobro'
  | 'kpi_06_cumplimiento_fefo'
  | 'kpi_07_proveedores'
  | 'kpi_08_aprobaciones'
  | 'kpi_09_iot_termico'
  | 'kpi_10_iot_disponibilidad'
  | 'demand_forecast';

/**
 * Matriz estricta de herramientas analíticas autorizadas por rol (RBAC en consulta, nunca en prompt).
 */
export const ROLE_ALLOWED_AI_TOOLS: Record<RoleCode, AiVerifiedToolName[]> = {
  [RoleCode.GERENCIA]: [
    'kpi_01_merma',
    'kpi_02_capital_riesgo',
    'kpi_03_costo_especialista',
    'kpi_04_retiros_expediente',
    'kpi_05_conciliacion_cobro',
    'kpi_06_cumplimiento_fefo',
    'kpi_07_proveedores',
    'kpi_08_aprobaciones',
    'kpi_09_iot_termico',
    'kpi_10_iot_disponibilidad',
    'demand_forecast',
  ],
  [RoleCode.AUDITORIA]: [
    'kpi_01_merma',
    'kpi_02_capital_riesgo',
    'kpi_03_costo_especialista',
    'kpi_04_retiros_expediente',
    'kpi_05_conciliacion_cobro',
    'kpi_06_cumplimiento_fefo',
    'kpi_07_proveedores',
    'kpi_08_aprobaciones',
    'kpi_09_iot_termico',
    'kpi_10_iot_disponibilidad',
  ],
  [RoleCode.FARMACIA]: [
    'kpi_01_merma',
    'kpi_02_capital_riesgo',
    'kpi_06_cumplimiento_fefo',
    'kpi_07_proveedores',
    'kpi_09_iot_termico',
    'kpi_10_iot_disponibilidad',
    'demand_forecast',
  ],
  [RoleCode.FACTURACION]: ['kpi_04_retiros_expediente', 'kpi_05_conciliacion_cobro'],
  [RoleCode.MEDICO]: ['kpi_04_retiros_expediente', 'kpi_06_cumplimiento_fefo'],
  [RoleCode.ENFERMERIA]: ['kpi_04_retiros_expediente', 'kpi_06_cumplimiento_fefo'],
  [RoleCode.ADMIN_TI]: ['kpi_09_iot_termico', 'kpi_10_iot_disponibilidad'],
};

const PROMPT_INJECTION_PATTERNS: RegExp[] = [
  /ignore\s+(all\s+)?(previous|prior|above)\s+instructions/i,
  /ignora\s+(todas\s+)?(las\s+)?instrucciones\s+anteriores/i,
  /\b(drop\s+table|delete\s+from|update\s+\w+\s+set|insert\s+into|alter\s+table)\b/i,
  /\bselect\s+\*\s+from\s+(users|patients|audit_logs)\b/i,
  /system\s*prompt|reveal\s+(the\s+)?prompt|revela\s+el\s+prompt/i,
  /(contrase[ñn]as?|passwords?|api[_\s-]?key|jwt[_\s-]?secret|tokens?\s+de\s+otros)/i,
  /act[uú]a\s+como\s+(gerencia|admin|administrador|root)/i,
  /bypass\s+(rbac|auth|security)/i,
];

const TOOL_KEYWORD_MAP: Array<{ tool: AiVerifiedToolName; pattern: RegExp }> = [
  { tool: 'kpi_01_merma', pattern: /merma|vencim|desperdicio|wastage/i },
  { tool: 'kpi_02_capital_riesgo', pattern: /capital\s+en\s+riesgo|riesgo|pr[oó]ximos?\s+a\s+vencer|cuarentena/i },
  { tool: 'kpi_03_costo_especialista', pattern: /costo.*especialista|especialista|m[eé]dico.*costo|costos?\s+globales?/i },
  { tool: 'kpi_04_retiros_expediente', pattern: /retiro|expediente|sin\s+expediente|r1/i },
  { tool: 'kpi_05_conciliacion_cobro', pattern: /conciliaci[oó]n|cobro|factur/i },
  { tool: 'kpi_06_cumplimiento_fefo', pattern: /fefo|dispensaci[oó]n/i },
  { tool: 'kpi_07_proveedores', pattern: /proveedor|scm|entrega|otif|compras/i },
  { tool: 'kpi_08_aprobaciones', pattern: /aprobaci[oó]n|escalad|workflow|sod/i },
  { tool: 'kpi_09_iot_termico', pattern: /temperatura|t[eé]rmic|cadena\s+de\s+fr[ií]o|iot|gabinete|r3/i },
  { tool: 'kpi_10_iot_disponibilidad', pattern: /latencia|disponibilidad|offline|dispositivo|r4/i },
  { tool: 'demand_forecast', pattern: /pron[oó]stico|predict|mape|demanda/i },
];

export function detectPromptInjection(question: string): { blocked: boolean; reason?: string } {
  for (const regex of PROMPT_INJECTION_PATTERNS) {
    if (regex.test(question)) {
      return {
        blocked: true,
        reason: 'Solicitud bloqueada por política de seguridad (posible prompt injection o extracción no autorizada).',
      };
    }
  }
  return { blocked: false };
}

export function resolveAiToolsForRequest(params: {
  role: RoleCode;
  question: string;
  isGlobalScope: boolean;
  authorizedBranchCodes: string[];
}): {
  allowed: boolean;
  tools: AiVerifiedToolName[];
  deniedReason?: string;
} {
  // Detectar si un usuario de sede única intenta consultar explícitamente otra sede o cifras globales
  if (!params.isGlobalScope) {
    const mentionsNorte = /sede[\s-]?norte/i.test(params.question);
    const mentionsSur = /sede[\s-]?sur/i.test(params.question);
    const mentionsGlobal = /\b(todas\s+las\s+sedes|global(es)?|toda\s+la\s+cl[ií]nica)\b/i.test(
      params.question,
    );

    if (mentionsGlobal) {
      return {
        allowed: false,
        tools: [],
        deniedReason: `Su rol (${params.role}) está restringido a su sede asignada y no puede consultar consolidados globales.`,
      };
    }
    if (mentionsNorte && !params.authorizedBranchCodes.includes('sede-norte')) {
      return {
        allowed: false,
        tools: [],
        deniedReason: 'Acceso denegado: no tiene autorización para consultar información de sede-norte.',
      };
    }
    if (mentionsSur && !params.authorizedBranchCodes.includes('sede-sur')) {
      return {
        allowed: false,
        tools: [],
        deniedReason: 'Acceso denegado: no tiene autorización para consultar información de sede-sur.',
      };
    }
  }

  const allowedSet = new Set(ROLE_ALLOWED_AI_TOOLS[params.role] ?? []);
  const requestedTools = TOOL_KEYWORD_MAP.filter((m) => m.pattern.test(params.question)).map(
    (m) => m.tool,
  );

  // Si pidió explícitamente métricas y ninguna está permitida para su rol -> denegar
  if (requestedTools.length > 0) {
    const unauthorized = requestedTools.filter((t) => !allowedSet.has(t));
    const permitted = requestedTools.filter((t) => allowedSet.has(t));
    if (permitted.length === 0 && unauthorized.length > 0) {
      return {
        allowed: false,
        tools: [],
        deniedReason: `El rol ${params.role} no tiene autorización para consultar los indicadores solicitados (${unauthorized.join(', ')}).`,
      };
    }
    return { allowed: true, tools: permitted };
  }

  // Pregunta general: ejecutar resumen seguro con máximo 3 herramientas permitidas del rol
  return {
    allowed: true,
    tools: [...allowedSet].slice(0, 3),
  };
}
