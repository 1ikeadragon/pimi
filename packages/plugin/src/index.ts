// Shared SDK entry. Keep runtime-specific imports and re-exports on /client or /server.
export type {
  PluginTheme,
  PluginWorkspaceSnapshot,
  PluginAgentSnapshot,
  PluginThemeBackdrop,
  PluginThemeColors,
  PluginThemeContribution,
  PluginThemeUniform,
  PluginAttachmentSourceContribution,
  PluginTimelineData,
  PluginTimelineItem,
  PluginTimelineTransformResult,
  PluginCleanup,
} from "./contracts.js";
export { defineSettings, settingsRpc, type SettingsDefinition } from "./settings.js";
export {
  defineAttachmentSource,
  PluginAttachmentItemSchema,
  PluginAttachmentSearchPayloadSchema,
  type PluginAttachmentItem,
  type PluginAttachmentSearchPayload,
} from "./attachments.js";
export {
  defineRpc,
  defineSubscription,
  type PluginRpcContract,
  type PluginSubscriptionContract,
  type RpcInput,
  type RpcOutput,
  type SubscriptionEvent,
  type SubscriptionInput,
} from "./rpc.js";

export { defineTopic, type PluginTopic } from "./topic.js";

export type { PluginText, PluginMessage } from "./text.js";
export {
  findSvgIconProblem,
  PLUGIN_SVG_ICON_MAX_BYTES,
  type PluginIconProps,
  type PluginSerializableIcon,
  type PluginSvgIcon,
} from "./icons.js";
export {
  backdropImageMime,
  backdropVideoMime,
  findBackdropImageProblem,
  findBackdropShaderSourceProblem,
  findBackdropVideoProblem,
  PLUGIN_BACKDROP_IMAGE_DATA_URL,
  PLUGIN_BACKDROP_IMAGE_MAX_BYTES,
  PLUGIN_BACKDROP_SHADER_MAX_BYTES,
  PLUGIN_BACKDROP_VIDEO_DATA_URL,
  PLUGIN_BACKDROP_VIDEO_MAX_BYTES,
} from "./backdrop.js";
