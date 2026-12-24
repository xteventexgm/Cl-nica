import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

export interface AiSynthesisRequest {
  question: string;
  userRole: string;
  branchScope: string;
  verifiedData: Record<string, unknown>;
}

export interface AiSynthesisResult {
  answer: string;
  provider: string;
  model: string;
  tokensUsed: number;
  estimatedCostUsd: number;
  degraded: boolean;
}

export interface AiProviderPort {
  synthesize(request: AiSynthesisRequest): Promise<AiSynthesisResult>;
}

export const AI_PROVIDER_PORT = Symbol('AI_PROVIDER_PORT');

@Injectable()
export class SwappableAiProvider implements AiProviderPort {
  private readonly logger = new Logger(SwappableAiProvider.name);

  constructor(private readonly config: ConfigService) {}

  async synthesize(request: AiSynthesisRequest): Promise<AiSynthesisResult> {
    const provider = this.config.get<string>('AI_PROVIDER', 'mock');
    const model = this.config.get<string>('AI_MODEL', 'deterministic-verified-v1');
    const apiKey = this.config.get<string>('AI_API_KEY', '');
    const timeoutMs = this.config.get<number>('AI_TIMEOUT_MS', 8000);

    // Si es proveedor mock o no hay API key configurada, usar síntesis determinística verificada
    if (provider === 'mock' || (!apiKey && provider !== 'ollama')) {
      return this.buildDeterministicResponse(request, 'mock-verified', model, false);
    }

    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);

      const systemPrompt =
        'Eres el Asistente Gerencial de Clínica Santa Lucía. Responde en español conciso usando EXCLUSIVAMENTE los datos JSON verificados provistos. No inventes cifras ni supongas datos de otras sedes.';
      const userContent = `Rol: ${request.userRole}\nAlcance de sede: ${request.branchScope}\nPregunta: ${request.question}\nDatos verificados (SQL): ${JSON.stringify(request.verifiedData)}`;

      let responseText: string | null = null;

      if (provider === 'openai') {
        const res = await fetch('https://api.openai.com/v1/chat/completions', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${apiKey}`,
          },
          body: JSON.stringify({
            model,
            temperature: 0,
            messages: [
              { role: 'system', content: systemPrompt },
              { role: 'user', content: userContent },
            ],
          }),
          signal: controller.signal,
        });
        clearTimeout(timer);
        if (!res.ok) throw new Error(`OpenAI HTTP ${res.status}`);
        const json = (await res.json()) as {
          choices?: Array<{ message?: { content?: string } }>;
          usage?: { total_tokens?: number };
        };
        responseText = json.choices?.[0]?.message?.content || null;
        if (responseText) {
          const tokens = json.usage?.total_tokens ?? 0;
          return {
            answer: responseText,
            provider,
            model,
            tokensUsed: tokens,
            estimatedCostUsd: Number(((tokens / 1000) * 0.002).toFixed(6)),
            degraded: false,
          };
        }
      } else if (provider === 'gemini') {
        const res = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              contents: [{ parts: [{ text: `${systemPrompt}\n\n${userContent}` }] }],
              generationConfig: { temperature: 0 },
            }),
            signal: controller.signal,
          },
        );
        clearTimeout(timer);
        if (!res.ok) throw new Error(`Gemini HTTP ${res.status}`);
        const json = (await res.json()) as {
          candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
        };
        responseText = json.candidates?.[0]?.content?.parts?.[0]?.text || null;
        if (responseText) {
          return {
            answer: responseText,
            provider,
            model,
            tokensUsed: 0,
            estimatedCostUsd: 0,
            degraded: false,
          };
        }
      }

      clearTimeout(timer);
      throw new Error(`Unsupported or empty response from AI provider ${provider}`);
    } catch (err) {
      // Degradación controlada (§9.9): si cae el proveedor IA externo, responder con resumen verificado determinístico
      this.logger.warn(
        `AI provider ${provider} failed, falling back to verified summary: ${(err as Error).message}`,
      );
      return this.buildDeterministicResponse(request, `${provider}-fallback`, 'deterministic-v1', true);
    }
  }

  private buildDeterministicResponse(
    request: AiSynthesisRequest,
    provider: string,
    model: string,
    degraded: boolean,
  ): AiSynthesisResult {
    const sections = Object.entries(request.verifiedData).map(([tool, rows]) => {
      const serialized = Array.isArray(rows)
        ? rows.length === 0
          ? 'sin registros en el alcance autorizado'
          : JSON.stringify(rows)
        : JSON.stringify(rows);
      return `- ${tool}: ${serialized}`;
    });

    const header = degraded
      ? '[Modo degradado: proveedor LLM externo no disponible; resumen basado en consultas SQL verificadas]'
      : 'Resumen basado exclusivamente en consultas SQL verificadas para su rol y sede:';

    return {
      answer: `${header}\nAlcance (${request.userRole} · ${request.branchScope}):\n${sections.join('\n')}`,
      provider,
      model,
      tokensUsed: 0,
      estimatedCostUsd: 0,
      degraded,
    };
  }
}
