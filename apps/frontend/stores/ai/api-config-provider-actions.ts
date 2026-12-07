import { updateProviderKeys, type IProvider } from "@/lib/ai/core";
import type { FeatureBindings } from "@/lib/ai/feature-definitions";
import { omitRecordKeys } from "./api-config-provider-helpers";
import { syncProviderModels as syncProviderModelsFromApi } from "./api-config-model-sync";
import type { AgentDeploymentConfig } from "./api-config-agent-deployments";
import type { APIConfigStore } from "./api-config-store-types";

export type APIConfigProviderActions = Pick<
  APIConfigStore,
  | "addProvider"
  | "updateProvider"
  | "removeProvider"
  | "getProviderByPlatform"
  | "getProviderById"
  | "syncProviderModels"
>;

type SetAPIConfigState = (
  partial: Partial<APIConfigStore> | ((state: APIConfigStore) => Partial<APIConfigStore>),
) => void;
type GetAPIConfigState = () => APIConfigStore;

export function createAPIConfigProviderActions(
  set: SetAPIConfigState,
  get: GetAPIConfigState,
  dependencies: {
    generateId: () => string;
    normalizeAgentDeployments: (deployments: AgentDeploymentConfig[]) => AgentDeploymentConfig[];
  },
): APIConfigProviderActions {
  return {
    addProvider: (providerData) => {
      const newProvider: IProvider = { ...providerData, id: dependencies.generateId() };
      set((state) => ({ providers: [...state.providers, newProvider] }));
      updateProviderKeys(newProvider.id, newProvider.apiKey);
      return newProvider;
    },

    updateProvider: (provider) => {
      set((state) => ({
        providers: state.providers.map((item) => item.id === provider.id ? provider : item),
      }));
      updateProviderKeys(provider.id, provider.apiKey);
    },

    removeProvider: (id) => {
      const provider = get().providers.find((item) => item.id === id);
      set((state) => ({
        providers: state.providers.filter((item) => item.id !== id),
        providerAdapterCodes: state.providerAdapterCodes.filter((item) => item.providerId !== id),
        featureBindings: Object.fromEntries(
          Object.entries(state.featureBindings).map(([feature, bindings]) => {
            const filtered = (bindings || []).filter((binding) => {
              const splitAt = binding.indexOf(":");
              const providerKey = splitAt > 0 ? binding.slice(0, splitAt) : binding;
              return providerKey !== id && providerKey !== provider?.platform;
            });
            return [feature, filtered.length > 0 ? filtered : null];
          }),
        ) as FeatureBindings,
        agentDeployments: dependencies.normalizeAgentDeployments(
          state.agentDeployments.map((deployment) => {
            const modelProviderKey = deployment.modelId?.includes(":")
              ? deployment.modelId.slice(0, deployment.modelId.indexOf(":"))
              : undefined;
            const shouldClear =
              deployment.vendorId === id
              || deployment.vendorId === provider?.platform
              || modelProviderKey === id
              || modelProviderKey === provider?.platform;
            return shouldClear
              ? { ...deployment, vendorId: undefined, modelId: undefined }
              : deployment;
          }),
        ),
      }));

    },

    getProviderByPlatform: (platform) => get().providers.find((item) => item.platform === platform),
    getProviderById: (id) => get().providers.find((item) => item.id === id),

    syncProviderModels: async (providerId) => {
      const provider = get().providers.find((item) => item.id === providerId);
      return syncProviderModelsFromApi(provider, {
        commitCatalog: (model, metadata, replaceMetadata) => {
          if (!provider) return false;
          let committed = false;
          set((state) => {
            if (!state.providers.includes(provider)) return state;
            committed = true;
            const providers = state.providers.map((item) => item === provider ? { ...provider, model } : item);
            if (!replaceMetadata) return {
              providers,
              modelEndpointTypes: { ...state.modelEndpointTypes, ...metadata.modelEndpointTypes },
            };
            const ownedModels = new Set([...(provider.model || []), ...model]);
            return {
              providers,
              modelTypes: { ...omitRecordKeys(state.modelTypes, ownedModels), ...metadata.modelTypes },
              modelTags: { ...omitRecordKeys(state.modelTags, ownedModels), ...metadata.modelTags },
              modelEndpointTypes: { ...omitRecordKeys(state.modelEndpointTypes, ownedModels), ...metadata.modelEndpointTypes },
              modelEnableGroups: { ...omitRecordKeys(state.modelEnableGroups, ownedModels), ...metadata.modelEnableGroups },
            };
          });
          return committed;
        },
      });
    },
  };
}
