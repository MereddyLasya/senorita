import { LocalAIProviderState } from '../types/agent';
import { fetchLocalAIProviderStatus, verifyOllamaModelAvailable } from './OllamaService';

export interface ActiveProviderResolution {
  mode: 'ollama_local' | 'deterministic_local';
  modelName: string;
  status: LocalAIProviderState;
  note: string;
}

export class LocalAIService {
  async inspectProvider(endpoint = 'http://127.0.0.1:11434'): Promise<LocalAIProviderState> {
    return fetchLocalAIProviderStatus(endpoint);
  }

  async resolveExecutionProvider(
    preferredEndpoint: string,
    preferredModel: string,
    preferOllama: boolean
  ): Promise<ActiveProviderResolution> {
    const status = await fetchLocalAIProviderStatus(preferredEndpoint);
    if (preferOllama && status.ollamaRunning) {
      const targetModel = preferredModel || status.recommendedModel || '';
      if (targetModel && (await verifyOllamaModelAvailable(preferredEndpoint, targetModel))) {
        return {
          mode: 'ollama_local',
          modelName: targetModel,
          status,
          note: `Connected to local Ollama model "${targetModel}".`,
        };
      }
    }

    return {
      mode: 'deterministic_local',
      modelName: 'Senorita Local Core',
      status,
      note: status.ollamaRunning
        ? 'Selected Ollama model unavailable; using Deterministic Local Core.'
        : 'Ollama not running on localhost; using Deterministic Local Core + direct open-source tools.',
    };
  }
}

export const localAIService = new LocalAIService();
